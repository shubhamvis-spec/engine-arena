import assert from "node:assert/strict";
import WebSocket from "ws";

const args = process.argv.slice(2);
const baseArg = args.indexOf("--base-url");
const baseUrl = (baseArg >= 0 ? args[baseArg + 1] : process.env.ARENA_ONLINE_URL || "https://engine-arena-online.shubhamvis2500.workers.dev").replace(/\/$/, "");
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

const clients = [];
try {
  const health = await fetch(baseUrl + "/health");
  assert.equal(health.status, 200, "health endpoint should return HTTP 200");
  const healthBody = await health.json();
  assert.equal(healthBody.service, "engine-arena-online");

  const queueA = client(baseUrl.replace(/^https:/, "wss:") + "/ws/queue?username=Smoke%20One");
  const queueB = client(baseUrl.replace(/^https:/, "wss:") + "/ws/queue?username=Smoke%20Two");
  clients.push(queueA, queueB);
  await Promise.all([queueA.open(), queueB.open()]);
  const [matchA, matchB] = await Promise.all([
    queueA.waitFor(message => message.type === "matched"),
    queueB.waitFor(message => message.type === "matched")
  ]);
  assert.equal(matchA.matchId, matchB.matchId, "both guests should enter the same match");

  const gameA = client(baseUrl.replace(/^https:/, "wss:") + "/ws/match/" + matchA.matchId + "?token=" + encodeURIComponent(matchA.token));
  const gameB = client(baseUrl.replace(/^https:/, "wss:") + "/ws/match/" + matchB.matchId + "?token=" + encodeURIComponent(matchB.token));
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

  whiteClient.socket.send(JSON.stringify({ type: "resign" }));
  const [endA, endB] = await Promise.all([
    gameA.waitFor(message => message.type === "state" && message.state.status === "finished"),
    gameB.waitFor(message => message.type === "state" && message.state.status === "finished")
  ]);
  assert.equal(endA.state.result.type, "resignation");
  assert.equal(endB.state.result.type, "resignation");
  process.stdout.write("Online multiplayer smoke test passed: queue, shared match, illegal-move rejection, synchronized legal moves and resignation.\n");
} finally {
  for (const item of clients) {
    try { item.socket.close(); } catch {}
  }
}
