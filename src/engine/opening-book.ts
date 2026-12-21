import type { Chess } from 'chess.js';

const replies: Record<string, string[]> = {
  e4: ['e5', 'c5', 'e6', 'c6', 'd5', 'Nf6'],
  d4: ['d5', 'Nf6', 'e6', 'f5', 'c5'],
  c4: ['e5', 'c5', 'e6', 'Nf6'],
  Nf3: ['d5', 'Nf6', 'c5', 'e6'],
  g3: ['d5', 'e5', 'Nf6'],
  b3: ['e5', 'd5', 'Nf6'],
};
const continuations: Record<string, string[]> = {
  'e4 e5 Nf3': ['Nc6', 'Nf6', 'd6'],
  'e4 c5 Nf3': ['Nc6', 'd6', 'e6'],
  'e4 e6 d4': ['d5'],
  'e4 c6 d4': ['d5'],
  'd4 d5 c4': ['e6', 'c6'],
  'd4 Nf6 c4': ['e6', 'g6', 'c5'],
  'c4 e5 Nc3': ['Nf6', 'Nc6'],
  'Nf3 d5 g3': ['Nf6', 'c5'],
};

function toUci(game: Chess, san: string): string | null {
  const move = game.moves({ verbose: true }).find(candidate => candidate.san === san);
  return move ? move.from + move.to + (move.promotion || '') : null;
}


/** True when a move belongs to one of the curated opening-book branches. */
export function isOpeningBookMove(game: Chess, moveSan: string, moveHistory: string[] = game.history()): boolean {
  const history = moveHistory;
  let candidates: string[] | undefined;
  if (history.length === 0 && game.turn() === 'w') candidates = ['e4', 'd4', 'Nf3', 'c4', 'g3', 'b3'];
  else if (history.length === 1 && game.turn() === 'b') candidates = replies[history[0]];
  else if (history.length === 3 && game.turn() === 'b') candidates = continuations[history.join(' ')];
  return !!candidates?.includes(moveSan);
}

/** A small randomized opening book. Only legal, curated opening moves are returned. */
export function pickOpeningMove(game: Chess, moveHistory: string[] = game.history()): string | null {
  const history = moveHistory;
  let candidates: string[] | undefined;
  if (history.length === 0 && game.turn() === 'w') {
    candidates = ['e4', 'd4', 'Nf3', 'c4', 'g3', 'b3'];
  } else if (history.length === 1 && game.turn() === 'b') {
    candidates = replies[history[0]];
  } else if (history.length === 3 && game.turn() === 'b') {
    candidates = continuations[history.join(' ')];
  }
  if (!candidates) return null;
  const legal = candidates.map(san => toUci(game, san)).filter((move): move is string => !!move);
  if (!legal.length) return null;
  return legal[Math.floor(Math.random() * legal.length)];
}
