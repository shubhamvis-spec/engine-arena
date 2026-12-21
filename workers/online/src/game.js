import { Chess } from "chess.js";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function sideForPlayer(state, playerId) {
  if (state.players.w.id === playerId) return "w";
  if (state.players.b.id === playerId) return "b";
  return null;
}

export function createGameState(matchId, white, black) {
  return {
    matchId,
    players: {
      w: { ...white, connected: false, disconnectedAt: Date.now() },
      b: { ...black, connected: false, disconnectedAt: Date.now() }
    },
    initialFen: START_FEN,
    fen: START_FEN,
    turn: "w",
    moves: [],
    status: "active",
    result: null,
    finishedAt: null,
    drawOfferBy: null,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export function applyMove(state, playerId, payload) {
  if (!state || state.status !== "active") throw new Error("This game has already ended.");
  const side = sideForPlayer(state, playerId);
  if (!side) throw new Error("This player is not part of this match.");
  if (state.turn !== side) throw new Error("It is not your turn.");
  if (Number(payload.expectedPly) !== state.moves.length) throw new Error("The board changed. Please try the move again.");

  const from = String(payload.from || "");
  const to = String(payload.to || "");
  const promotion = payload.promotion ? String(payload.promotion).toLowerCase() : undefined;
  if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) throw new Error("Invalid square.");
  if (promotion && !["q", "r", "b", "n"].includes(promotion)) throw new Error("Invalid promotion piece.");

  const chess = new Chess(state.initialFen || START_FEN);
  try {
    for (const previous of state.moves) {
      chess.move({
        from: previous.from,
        to: previous.to,
        promotion: previous.promotion || undefined
      });
    }
  } catch {
    throw new Error("The saved move history is invalid.");
  }
  if (chess.fen() !== state.fen) throw new Error("The saved board position is inconsistent.");
  let played;
  try {
    played = chess.move({ from, to, promotion });
  } catch {
    throw new Error("That is not a legal move.");
  }
  if (!played) throw new Error("That is not a legal move.");

  const move = {
    ply: state.moves.length + 1,
    color: side,
    from: played.from,
    to: played.to,
    promotion: played.promotion || null,
    san: played.san,
    uci: played.from + played.to + (played.promotion || ""),
    fen: chess.fen()
  };

  const next = {
    ...state,
    fen: chess.fen(),
    turn: chess.turn(),
    moves: [...state.moves, move],
    drawOfferBy: null,
    updatedAt: Date.now()
  };

  if (chess.isCheckmate()) {
    next.status = "finished";
    next.finishedAt = Date.now();
    next.result = { type: "checkmate", winner: side };
  } else if (chess.isStalemate()) {
    next.status = "finished";
    next.finishedAt = Date.now();
    next.result = { type: "stalemate", winner: null };
  } else if (chess.isDraw()) {
    next.status = "finished";
    next.finishedAt = Date.now();
    next.result = { type: "draw", winner: null };
  }
  return next;
}

export function resignGame(state, playerId) {
  if (!state || state.status !== "active") throw new Error("This game has already ended.");
  const side = sideForPlayer(state, playerId);
  if (!side) throw new Error("This player is not part of this match.");
  return {
    ...state,
    status: "finished",
    finishedAt: Date.now(),
    result: { type: "resignation", winner: side === "w" ? "b" : "w" },
    drawOfferBy: null,
    updatedAt: Date.now()
  };
}

export function offerDraw(state, playerId) {
  if (!state || state.status !== "active") throw new Error("This game has already ended.");
  const side = sideForPlayer(state, playerId);
  if (!side) throw new Error("This player is not part of this match.");
  if (state.drawOfferBy) throw new Error("A draw offer is already pending.");
  return { ...state, drawOfferBy: side, updatedAt: Date.now() };
}

export function acceptDraw(state, playerId) {
  if (!state || state.status !== "active") throw new Error("This game has already ended.");
  const side = sideForPlayer(state, playerId);
  if (!side) throw new Error("This player is not part of this match.");
  if (!state.drawOfferBy || state.drawOfferBy === side) throw new Error("There is no draw offer from your opponent.");
  return {
    ...state,
    status: "finished",
    finishedAt: Date.now(),
    result: { type: "draw_agreed", winner: null },
    drawOfferBy: null,
    updatedAt: Date.now()
  };
}

export function declineDraw(state, playerId) {
  if (!state || state.status !== "active") throw new Error("This game has already ended.");
  const side = sideForPlayer(state, playerId);
  if (!side) throw new Error("This player is not part of this match.");
  if (!state.drawOfferBy || state.drawOfferBy === side) throw new Error("There is no draw offer from your opponent.");
  return { ...state, drawOfferBy: null, updatedAt: Date.now() };
}

export function publicState(state) {
  return {
    matchId: state.matchId,
    fen: state.fen,
    turn: state.turn,
    moves: state.moves,
    status: state.status,
    result: state.result,
    drawOfferBy: state.drawOfferBy,
    players: {
      white: { username: state.players.w.username, connected: state.players.w.connected },
      black: { username: state.players.b.username, connected: state.players.b.connected }
    },
    updatedAt: state.updatedAt
  };
}
