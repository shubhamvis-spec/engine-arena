# Engine Arena Online Worker

This is the real-time multiplayer service for Engine Arena. It is deployed separately from the static Cloudflare Pages frontend.

## Architecture

- ArenaRoom is a SQLite-backed Durable Object class.
- queue:standard is the matchmaking queue object.
- match:<uuid> creates one isolated Durable Object per live match.
- Queue and match connections use the Durable Object WebSocket Hibernation API.
- The server uses chess.js to validate moves, turns, promotions, checkmate, stalemate and automatic draws.
- Each player receives a random reconnect token. Only its SHA-256 hash is stored in the Durable Object.
- Disconnected players have 45 seconds to reconnect. Finished match rooms are retained for seven days, then cleaned up.

## Endpoints

- GET /health — health check.
- GET /ws/queue?username=... — join the guest matchmaking queue.
- GET /ws/match/:matchId?token=... — connect or reconnect to a match.

Queue messages support cancel and ping. Match messages support move, resign, offer_draw, accept_draw, decline_draw and ping.

## Local checks

Run npm test for server-side rules tests. tests/live-smoke.js runs after the Cloudflare Worker deploy and opens two WebSocket clients to verify queue pairing, move rejection, synchronized moves and resignation.

## Deployment

wrangler.jsonc is the production Worker configuration. wrangler.preview.jsonc is the isolated preview Worker configuration. The Pages app connects to wss://engine-arena-online.shubhamvis2500.workers.dev.
