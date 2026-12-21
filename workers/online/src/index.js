import { DurableObject } from "cloudflare:workers";
import {
  createGameState,
  applyMove,
  resignGame,
  offerDraw,
  acceptDraw,
  declineDraw,
  publicState
} from "./game.js";

const RECONNECT_GRACE_MS = 45_000;
const MATCH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function sanitizeUsername(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 18 || !/^[a-zA-Z0-9 _.-]+$/.test(name)) return null;
  return name;
}

function originAllowed(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    const pagesHost = host === "engine-arena.pages.dev" || host.endsWith(".engine-arena.pages.dev");
    const localHost = host === "localhost" || host === "127.0.0.1";
    return (parsed.protocol === "https:" && pagesHost) || (parsed.protocol === "http:" && localHost);
  } catch {
    return false;
  }
}

function makeToken() {
  return crypto.randomUUID() + crypto.randomUUID();
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("");
}

function safeSend(socket, data) {
  try {
    if (socket.readyState === 1) socket.send(JSON.stringify(data));
  } catch {
    // A socket can close between the readyState check and send.
  }
}

function attachment(socket) {
  try { return socket.deserializeAttachment() || null; } catch { return null; }
}

function socketForPlayer(ctx, playerId) {
  return ctx.getWebSockets().find(socket => {
    const data = attachment(socket);
    return socket.readyState === 1 && data && data.playerId === playerId;
  }) || null;
}

export class ArenaRoom extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/init" && request.method === "POST") return this.initializeMatch(request);
    if (url.pathname === "/ws/queue") return this.joinQueue(request, url);
    if (url.pathname.startsWith("/ws/match/")) return this.joinMatch(request, url);
    return new Response("Not found", { status: 404 });
  }

  async joinQueue(request, url) {
    if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }
    const username = sanitizeUsername(url.searchParams.get("username"));
    if (!username) return json({ type: "error", message: "Choose a username with 2–18 letters, numbers, spaces, dots, dashes or underscores." }, 400);

    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const ipHash = await hashToken(ip);
    const allowed = await this.ctx.storage.transaction(async transaction => {
      const key = "rate:" + ipHash;
      const now = Date.now();
      let rate = await transaction.get(key);
      if (!rate || now - rate.startedAt >= 60_000) rate = { startedAt: now, count: 0 };
      if (rate.count >= 10) return false;
      rate.count += 1;
      await transaction.put(key, rate);
      return true;
    });
    if (!allowed) return json({ type: "error", message: "Too many matchmaking attempts. Wait a minute and try again." }, 429);

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const player = { playerId: crypto.randomUUID(), username, queuedAt: Date.now() };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: "queue", playerId: player.playerId, username });

    const opponent = await this.ctx.storage.transaction(async transaction => {
      const waiting = await transaction.get("waiting") || [];
      const live = this.ctx.getWebSockets();
      const active = waiting.filter(entry => live.some(socket => {
        const data = attachment(socket);
        return socket.readyState === 1 && data && data.playerId === entry.playerId;
      }));
      const first = active.shift() || null;
      if (!first) active.push(player);
      await transaction.put("waiting", active);
      return first;
    });

    if (!opponent) {
      safeSend(server, { type: "queued", message: "You're in the queue. Waiting for an opponent…" });
    } else {
      const opponentSocket = socketForPlayer(this.ctx, opponent.playerId);
      if (!opponentSocket) {
        await this.ctx.storage.transaction(async transaction => {
          const waiting = await transaction.get("waiting") || [];
          waiting.push(player);
          await transaction.put("waiting", waiting);
        });
        safeSend(server, { type: "queued", message: "Waiting for another opponent…" });
      } else {
        const matchId = crypto.randomUUID();
        const whiteToken = makeToken();
        const blackToken = makeToken();
        const white = {
          id: opponent.playerId,
          username: opponent.username,
          tokenHash: await hashToken(whiteToken)
        };
        const black = {
          id: player.playerId,
          username: player.username,
          tokenHash: await hashToken(blackToken)
        };
        const initialState = createGameState(matchId, white, black);
        const matchStub = this.env.ARENA_ROOMS.getByName("match:" + matchId);
        const init = await matchStub.fetch(new Request("https://arena.internal/internal/init", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ state: initialState })
        }));

        if (!init.ok) {
          safeSend(opponentSocket, { type: "error", message: "We couldn't create that match. Please try again." });
          safeSend(server, { type: "error", message: "We couldn't create that match. Please try again." });
          try { opponentSocket.close(1011, "Match setup failed"); } catch {}
          try { server.close(1011, "Match setup failed"); } catch {}
        } else {
          safeSend(opponentSocket, {
            type: "matched",
            matchId,
            token: whiteToken,
            color: "w",
            opponent: username
          });
          safeSend(server, {
            type: "matched",
            matchId,
            token: blackToken,
            color: "b",
            opponent: opponent.username
          });
          try { opponentSocket.close(1000, "Match found"); } catch {}
          try { server.close(1000, "Match found"); } catch {}
        }
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const data = attachment(socket);
    if (!data) return;
    if (data.role === "queue") return this.queueWebSocketMessage(socket, message);
    if (data.role === "match") return this.matchWebSocketMessage(socket, message);
  }

  async webSocketClose(socket, code, reason, wasClean) {
    const data = attachment(socket);
    if (!data) return;
    if (data.role === "queue") return this.queueWebSocketClose(socket);
    if (data.role === "match") return this.matchWebSocketClose(socket);
  }

  async webSocketError(socket) {
    return this.webSocketClose(socket, 1006, "WebSocket error", false);
  }

  async queueWebSocketMessage(socket, message) {
    const data = attachment(socket);
    if (!data || data.role !== "queue") return;
    let payload;
    try {
      const text = typeof message === "string" ? message : new TextDecoder().decode(message);
      if (text.length > 2048) throw new Error("Message too large");
      payload = JSON.parse(text);
    } catch {
      safeSend(socket, { type: "error", message: "Invalid queue message." });
      return;
    }
    if (payload.type === "cancel") {
      await this.removeWaiting(data.playerId);
      safeSend(socket, { type: "cancelled", message: "You left the queue." });
      try { socket.close(1000, "Queue cancelled"); } catch {}
    } else if (payload.type === "ping") {
      safeSend(socket, { type: "pong" });
    }
  }

  async queueWebSocketClose(socket) {
    const data = attachment(socket);
    if (data && data.role === "queue") await this.removeWaiting(data.playerId);
  }

  async removeWaiting(playerId) {
    await this.ctx.storage.transaction(async transaction => {
      const waiting = await transaction.get("waiting") || [];
      await transaction.put("waiting", waiting.filter(entry => entry.playerId !== playerId));
    });
  }

  async initializeMatch(request) {
    try {
      const body = await request.json();
      if (!body.state || !body.state.matchId || !body.state.players?.w?.tokenHash || !body.state.players?.b?.tokenHash) {
        return json({ error: "Invalid match setup." }, 400);
      }
      const created = await this.ctx.storage.transaction(async transaction => {
        const existing = await transaction.get("match");
        if (existing) return false;
        await transaction.put("match", body.state);
        return true;
      });
      if (!created) return json({ error: "Match already initialized." }, 409);
      await this.ctx.storage.setAlarm(body.state.createdAt + RECONNECT_GRACE_MS);
      return json({ ok: true }, 201);
    } catch {
      return json({ error: "Could not initialize match." }, 400);
    }
  }

  async joinMatch(request, url) {
    if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }
    const token = url.searchParams.get("token") || "";
    if (token.length < 60 || token.length > 100) return new Response("Invalid match token", { status: 401 });
    const state = await this.ctx.storage.get("match");
    if (!state) return new Response("Match not found", { status: 404 });
    const tokenHash = await hashToken(token);
    const side = state.players.w.tokenHash === tokenHash ? "w" :
      state.players.b.tokenHash === tokenHash ? "b" : null;
    if (!side) return new Response("Invalid match token", { status: 401 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const playerId = state.players[side].id;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: "match", playerId, side });

    for (const existing of this.ctx.getWebSockets()) {
      if (existing === server) continue;
      const data = attachment(existing);
      if (data && data.role === "match" && data.playerId === playerId) {
        try { existing.close(4001, "Reconnected on another connection"); } catch {}
      }
    }

    const current = await this.ctx.storage.transaction(async transaction => {
      const saved = await transaction.get("match");
      if (!saved) throw new Error("Match no longer exists.");
      saved.players[side].connected = true;
      saved.players[side].disconnectedAt = null;
      await transaction.put("match", saved);
      return saved;
    });
    if (current.status === "finished") {
      await this.ctx.storage.setAlarm((current.finishedAt || current.updatedAt) + MATCH_RETENTION_MS);
    } else if (current.players.w.connected && current.players.b.connected) {
      await this.ctx.storage.deleteAlarm();
    } else {
      const disconnected = ["w", "b"].map(key => current.players[key].disconnectedAt).filter(Boolean);
      if (disconnected.length) await this.ctx.storage.setAlarm(Math.min(...disconnected) + RECONNECT_GRACE_MS);
    }

    safeSend(server, { type: "state", state: publicState(current) });
    this.broadcast({ type: "state", state: publicState(current), event: "connection" });
    return new Response(null, { status: 101, webSocket: client });
  }

  async matchWebSocketMessage(socket, message) {
    const data = attachment(socket);
    if (!data || data.role !== "match") return;
    let payload;
    try {
      const text = typeof message === "string" ? message : new TextDecoder().decode(message);
      if (text.length > 2048) throw new Error("Message too large");
      payload = JSON.parse(text);
    } catch {
      safeSend(socket, { type: "error", code: "invalid_message", message: "Invalid game message." });
      return;
    }
    if (payload.type === "ping") {
      safeSend(socket, { type: "pong" });
      return;
    }

    let next;
    try {
      next = await this.ctx.storage.transaction(async transaction => {
        const state = await transaction.get("match");
        if (!state) throw new Error("This match is no longer available.");
        let updated;
        if (payload.type === "move") updated = applyMove(state, data.playerId, { ...payload.move, expectedPly: payload.expectedPly });
        else if (payload.type === "resign") updated = resignGame(state, data.playerId);
        else if (payload.type === "offer_draw") updated = offerDraw(state, data.playerId);
        else if (payload.type === "accept_draw") updated = acceptDraw(state, data.playerId);
        else if (payload.type === "decline_draw") updated = declineDraw(state, data.playerId);
        else throw new Error("Unsupported game action.");
        await transaction.put("match", updated);
        return updated;
      });
    } catch (error) {
      safeSend(socket, {
        type: "error",
        code: "move_rejected",
        message: error instanceof Error ? error.message : "That action was rejected."
      });
      return;
    }

    if (next.status === "finished") await this.ctx.storage.setAlarm(Date.now() + MATCH_RETENTION_MS);
    this.broadcast({ type: "state", state: publicState(next), event: payload.type });
  }

  async matchWebSocketClose(socket) {
    const data = attachment(socket);
    if (!data || data.role !== "match") return;
    const replacement = this.ctx.getWebSockets().some(other => {
      if (other === socket || other.readyState !== 1) return false;
      const otherData = attachment(other);
      return otherData && otherData.role === "match" && otherData.playerId === data.playerId;
    });
    if (replacement) return;

    const state = await this.ctx.storage.transaction(async transaction => {
      const saved = await transaction.get("match");
      if (!saved || saved.status !== "active") return null;
      const player = saved.players[data.side];
      if (!player || player.disconnectedAt) return null;
      player.connected = false;
      player.disconnectedAt = Date.now();
      saved.updatedAt = Date.now();
      await transaction.put("match", saved);
      return saved;
    });
    if (!state) return;
    await this.ctx.storage.setAlarm(Date.now() + RECONNECT_GRACE_MS);
    this.broadcast({ type: "state", state: publicState(state), event: "disconnect" });
  }

  async alarm() {
    const outcome = await this.ctx.storage.transaction(async transaction => {
      const state = await transaction.get("match");
      if (!state) return { state: null, alarmAt: null, cleanup: false };
      const now = Date.now();
      if (state.status === "finished") {
        const cleanupAt = (state.finishedAt || state.updatedAt) + MATCH_RETENTION_MS;
        return { state: null, alarmAt: cleanupAt > now ? cleanupAt : null, cleanup: cleanupAt <= now };
      }
      if (state.status !== "active") return { state: null, alarmAt: null, cleanup: false };
      const expired = ["w", "b"].filter(side => {
        const time = state.players[side].disconnectedAt;
        return time && now - time >= RECONNECT_GRACE_MS;
      });
      if (expired.length) {
        state.status = "finished";
        state.finishedAt = now;
        state.drawOfferBy = null;
        state.result = expired.length === 2
          ? { type: "abandoned", winner: null }
          : { type: "disconnect_forfeit", winner: expired[0] === "w" ? "b" : "w" };
        state.updatedAt = now;
        await transaction.put("match", state);
        return { state, alarmAt: now + MATCH_RETENTION_MS, cleanup: false };
      }
      const pending = ["w", "b"].map(side => state.players[side].disconnectedAt)
        .filter(Boolean).map(time => time + RECONNECT_GRACE_MS);
      return { state: null, alarmAt: pending.length ? Math.min(...pending) : null, cleanup: false };
    });
    if (outcome.cleanup) {
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.close(1000, "Match history expired"); } catch {}
      }
      await this.ctx.storage.deleteAll();
    } else {
      if (outcome.alarmAt) await this.ctx.storage.setAlarm(outcome.alarmAt);
      if (outcome.state) this.broadcast({ type: "state", state: publicState(outcome.state), event: "disconnect_timeout" });
    }
  }

  broadcast(message) {
    for (const socket of this.ctx.getWebSockets()) safeSend(socket, message);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return json({ ok: true, service: "engine-arena-online", protocol: "websocket", rules: "server-authoritative" });
    }
    if (url.pathname !== "/ws/queue" && !/^\/ws\/match\/[0-9a-f-]{36}$/i.test(url.pathname)) {
      return json({ ok: true, service: "engine-arena-online", endpoints: ["/health", "/ws/queue", "/ws/match/:matchId"] });
    }
    if (!originAllowed(request)) return new Response("Origin not allowed", { status: 403 });
    if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    if (url.pathname === "/ws/queue") {
      const queue = env.ARENA_ROOMS.getByName("queue:standard");
      return queue.fetch(request);
    }
    const matchId = url.pathname.split("/").pop();
    const room = env.ARENA_ROOMS.getByName("match:" + matchId);
    return room.fetch(request);
  }
};
