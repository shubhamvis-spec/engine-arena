import { Chess } from 'chess.js';

type SearchRequest = { type: 'search'; id: number; fen: string; depth?: number };
const values: Record<string, number> = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };

function evaluate(position: Chess): number {
  if (position.isCheckmate()) return position.turn() === 'w' ? -100000 : 100000;
  if (position.isDraw()) return 0;
  let score = 0;
  for (const row of position.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const value = values[piece.type] || 0;
      score += piece.color === 'w' ? value : -value;
    }
  }
  return score;
}

function search(position: Chess, depth: number): string | null {
  let nodes = 0;
  let bestMove: string | null = null;
  const maximizing = position.turn() === 'w';
  let bestScore = maximizing ? -Infinity : Infinity;

  function visit(current: Chess, remaining: number, alpha: number, beta: number): number {
    nodes += 1;
    if (remaining <= 0 || current.isGameOver() || nodes > 14000) return evaluate(current);
    const legal = current.moves({ verbose: true });
    if (legal.length === 0) return evaluate(current);
    const maximize = current.turn() === 'w';
    let best = maximize ? -Infinity : Infinity;
    for (const move of legal) {
      const next = new Chess(current.fen());
      next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
      const score = visit(next, remaining - 1, alpha, beta);
      if (maximize) {
        best = Math.max(best, score);
        alpha = Math.max(alpha, best);
      } else {
        best = Math.min(best, score);
        beta = Math.min(beta, best);
      }
      if (beta <= alpha || nodes > 14000) break;
    }
    return best;
  }

  const legal = position.moves({ verbose: true });
  for (const move of legal) {
    const next = new Chess(position.fen());
    next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    const score = visit(next, depth - 1, -Infinity, Infinity);
    if ((maximizing && score > bestScore) || (!maximizing && score < bestScore)) {
      bestScore = score;
      bestMove = move.from + move.to + (move.promotion || '');
    }
    if (nodes > 14000) break;
  }
  return bestMove;
}

self.onmessage = (event: MessageEvent<SearchRequest>) => {
  const request = event.data;
  if (!request || request.type !== 'search') return;
  try {
    const position = new Chess(request.fen);
    const bestmove = search(position, Math.max(1, Math.min(4, request.depth || 3)));
    self.postMessage({
      type: 'bestmove',
      id: request.id,
      bestmove,
    });
  } catch (error) {
    self.postMessage({
      type: 'bestmove',
      id: request.id,
      error: error instanceof Error ? error.message : 'Search failed',
    });
  }
};
