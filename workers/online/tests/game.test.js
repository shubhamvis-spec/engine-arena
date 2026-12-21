import test from "node:test";
import assert from "node:assert/strict";
import {
  createGameState,
  applyMove,
  resignGame,
  offerDraw,
  acceptDraw,
  declineDraw,
  publicState
} from "../src/game.js";

function newState() {
  return createGameState("test-match", {
    id: "white-player",
    username: "White",
    tokenHash: "white-secret-hash"
  }, {
    id: "black-player",
    username: "Black",
    tokenHash: "black-secret-hash"
  });
}

function move(state, playerId, from, to, expectedPly, promotion) {
  return applyMove(state, playerId, { from, to, expectedPly, promotion });
}

test("accepts legal moves and alternates turns", () => {
  let state = newState();
  state = move(state, "white-player", "e2", "e4", 0);
  assert.equal(state.turn, "b");
  assert.equal(state.moves[0].san, "e4");
  state = move(state, "black-player", "e7", "e5", 1);
  assert.equal(state.turn, "w");
  assert.equal(state.moves.length, 2);
});

test("rejects illegal moves, out-of-turn moves and stale move numbers", () => {
  const state = newState();
  assert.throws(() => move(state, "white-player", "e2", "e5", 0), /legal move/i);
  assert.throws(() => move(state, "black-player", "e7", "e5", 0), /your turn/i);
  assert.throws(() => move(state, "white-player", "e2", "e4", 2), /board changed/i);
});

test("detects checkmate and records the winner", () => {
  let state = newState();
  state = move(state, "white-player", "f2", "f3", 0);
  state = move(state, "black-player", "e7", "e5", 1);
  state = move(state, "white-player", "g2", "g4", 2);
  state = move(state, "black-player", "d8", "h4", 3);
  assert.equal(state.status, "finished");
  assert.deepEqual(state.result, { type: "checkmate", winner: "b" });
});

test("supports resignation and agreed draws", () => {
  const state = newState();
  assert.deepEqual(resignGame(state, "white-player").result, { type: "resignation", winner: "b" });
  const offered = offerDraw(state, "white-player");
  assert.equal(offered.drawOfferBy, "w");
  assert.equal(declineDraw(offered, "black-player").drawOfferBy, null);
  assert.deepEqual(acceptDraw(offered, "black-player").result, { type: "draw_agreed", winner: null });
});

test("public state never exposes private player IDs or token hashes", () => {
  const view = publicState(newState());
  const text = JSON.stringify(view);
  assert.equal(text.includes("white-secret-hash"), false);
  assert.equal(text.includes("white-player"), false);
  assert.equal(view.players.white.username, "White");
});

test("detects stalemate after a legal move", () => {
  const state = newState();
  state.initialFen = "7k/5K2/8/6Q1/8/8/8/8 w - - 0 1";
  state.fen = state.initialFen;
  state.turn = "w";
  const next = move(state, "white-player", "g5", "g6", 0);
  assert.equal(next.status, "finished");
  assert.deepEqual(next.result, { type: "stalemate", winner: null });
});

test("detects a threefold-repetition draw", () => {
  let state = newState();
  const cycle = [
    ["white-player", "g1", "f3"],
    ["black-player", "g8", "f6"],
    ["white-player", "f3", "g1"],
    ["black-player", "f6", "g8"],
    ["white-player", "g1", "f3"],
    ["black-player", "g8", "f6"],
    ["white-player", "f3", "g1"],
    ["black-player", "f6", "g8"]
  ];
  cycle.forEach((item, index) => {
    state = move(state, item[0], item[1], item[2], index);
  });
  assert.equal(state.status, "finished");
  assert.deepEqual(state.result, { type: "draw", winner: null });
});

test("supports server-validated pawn promotion", () => {
  const state = newState();
  state.initialFen = "7k/P7/8/8/8/8/8/7K w - - 0 1";
  state.fen = state.initialFen;
  state.turn = "w";
  const next = move(state, "white-player", "a7", "a8", 0, "q");
  assert.equal(next.moves[0].promotion, "q");
  assert.match(next.fen, /Q/);
});
