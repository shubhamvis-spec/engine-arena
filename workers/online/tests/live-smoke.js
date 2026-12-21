import assert from "node:assert/strict";
import WebSocket from "ws";

const args = process.argv.slice(2);
const baseArg = args.indexOf("--base-url");
const baseUrl = (baseArg >= 0 ? args[baseArg + 1] : process.env.ARENA_ONLINE_URL || "https://engine-arena-online.shubhamvis2500.workers.dev").replace(/\/$/, "");
const wsBase = baseUrl.replace(/^https:/, "wss:");
const origin = "https://engine-arena.pages.dev";

function client(url) {
  const socket = new WebSocket(url, { headers: { Origin: origin } });
  const messages = [];
  const waiters = [];
  socket.on("message", raw => {
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return; }
    const index = waiters.findIndex(waiter => waiter.predicate(data));
    if (index >= 0) {
      const waiter = waiters.splice(index, 1)[0];
      clearTimeout(waiter.timer);
      waiter.resolve(data);
    } else messages.push(data);
  });
  return {
    socket,
    waitFor(predicate, timeout = 12000) {
      const existing = messages.findIndex(predicate);
      if (existing >= 0) return Promise.resolve(messages.splice(existing, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, reject, timer: null };
        waiter.timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error("Timed out waiting for a multiplayer event."));
        }, timeout);
        waiters.push(waiter);
      });
    },
    open() {
      if (socket.readyState === WebSocket.OPEN) return Promise.resolve();
      return new Promise((resolve, reject) => {
        socket.once("open", resolve);
        socket.once("error", reject);
      });
    }
  };
}

async function waitForHealth() {
  const deadline = Date.now() + 20000;
  let lastStatus = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl + "/health");
      lastStatus = String(response.status);
      if (response.ok) {
        const body = await response.json();
        assert.equal(body.service, "engine-arena-online");
        return;
      }
    } catch (error) {
      lastStatus = error instanceof Error ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 750));
  }
  throw new Error("Worker health endpoint did not become ready. Last result: " + lastStatus);
}

const clients = [];
try {
  await waitForHealth();

  const queueA = client(wsBase + "/ws/queue?username=Smoke%20One");
  const queueB = client(wsBase + "/ws/queue?username=Smoke%20Two");
  clients.push(queueA, queueB);
  await Promise.all([queueA.open(), queueB.open()]);
  const [matchA, matchB] = await Promise.all([
    queueA.waitFor(message => message.type === "matched"),
    queueB.waitFor(message => message.type === "matched")
  ]);
  assert.equal(matchA.matchId, matchB.matchId, "both guests should enter the same match");

  const gameA = client(wsBase + "/ws/match/" + matchA.matchId + "?token=" + encodeURIComponent(matchA.token));
  const gameB = client(wsBase + "/ws/match/" + matchB.matchId + "?token=" + encodeURIComponent(matchB.token));
  clients.push(gameA, gameB);
  await Promise.all([gameA.open(), gameB.open()]);
  await Promise.all([
    gameA.waitFor(message => message.type === "state" && message.state.moves.length === 0),
    gameB.waitFor(message => message.type === "state" && message.state.moves.length === 0)
  ]);

  const whiteClient = matchA.color === "w" ? gameA : gameB;
  const blackClient = matchA.color === "b" ? gameA : gameB;
  blackClient.socket.send(JSON.stringify({ type: "move", expectedPly: 0, move: { from: "e7", to: "e5" } }));
  const rejected = await blackClient.waitFor(message => message.type === "error");
  assert.equal(rejected.code, "move_rejected", "server should reject an out-of-turn move");

  whiteClient.socket.send(JSON.stringify({ type: "move", expectedPly: 0, move: { from: "e2", to: "e4" } }));
  await Promise.all([
    gameA.waitFor(message => message.type === "state" && message.state.moves.length === 1),
    gameB.waitFor(message => message.type === "state" && message.state.moves.length === 1)
  ]);
  blackClient.socket.send(JSON.stringify({ type: "move", expectedPly: 1, move: { from: "e7", to: "e5" } }));
  await Promise.all([
    gameA.waitFor(message => message.type === "state" && message.state.moves.length === 2),
    gameB.waitFor(message => message.type === "state" && message.state.moves.length === 2)
  ]);

  blackClient.socket.close();
  await whiteClient.waitFor(message =>
    message.type === "state" &&
    message.state.moves.length === 2 &&
    message.state.players.black.connected === false
  );
  const blackMatch = matchA.color === "b" ? matchA : matchB;
  const blackReconnect = client(wsBase + "/ws/match/" + blackMatch.matchId + "?token=" + encodeURIComponent(blackMatch.token));
  clients.push(blackReconnect);
  await blackReconnect.open();
  await Promise.all([
    blackReconnect.waitFor(message => message.type === "state" && message.state.moves.length === 2 && message.state.players.black.connected === true),
    whiteClient.waitFor(message => message.type === "state" && message.state.moves.length === 2 && message.state.players.black.connected === true)
  ]);

  whiteClient.socket.send(JSON.stringify({ type: "offer_draw" }));
  await Promise.all([
    whiteClient.waitFor(message => message.type === "state" && message.state.drawOfferBy === "w"),
    blackReconnect.waitFor(message => message.type === "state" && message.state.drawOfferBy === "w")
  ]);
  blackReconnect.socket.send(JSON.stringify({ type: "decline_draw" }));
  await Promise.all([
    whiteClient.waitFor(message => message.type === "state" && message.state.drawOfferBy === null),
    blackReconnect.waitFor(message => message.type === "state" && message.state.drawOfferBy === null)
  ]);

  whiteClient.socket.send(JSON.stringify({ type: "resign" }));
  const [endWhite, endBlack] = await Promise.all([
    whiteClient.waitFor(message => message.type === "state" && message.state.status === "finished"),
    blackReconnect.waitFor(message => message.type === "state" && message.state.status === "finished")
  ]);
  assert.equal(endWhite.state.result.type, "resignation");
  assert.equal(endBlack.state.result.type, "resignation");
  process.stdout.write("Online multiplayer smoke test passed: matchmaking, legal-move enforcement, synchronized moves, disconnect/reconnect, draw offer and resignation.\n");
} finally {
  for (const item of clients) {
    try { item.socket.close(); } catch {}
  }
}
