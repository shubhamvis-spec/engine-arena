import { Chess, type Square } from 'chess.js';

export type DeepEngineRead = { depth: number; scoreCp: number | null; mate: number | null; pv: string[] };

const pieceName: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function passedPawn(game: Chess, square: Square, color: 'w' | 'b') {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  return !game.board().flat().some((p, index) => {
    if (!p || p.type !== 'p' || p.color === color) return false;
    const enemyFile = index % 8;
    const enemyRank = 8 - Math.floor(index / 8);
    return Math.abs(enemyFile - file) <= 1 && (color === 'w' ? enemyRank > rank : enemyRank < rank);
  });
}

export function explainPosition(beforeFen: string, afterFen: string, moveSan: string, side: 'White' | 'Black', read: DeepEngineRead) {
  const before = new Chess(beforeFen);
  const after = new Chess(afterFen);
  const afterPositionKey = afterFen.split(' ').slice(0, 4).join(' ');
  const last = before.moves({ verbose: true }).find(candidate => {
    const probe = new Chess(beforeFen);
    probe.move(candidate);
    return probe.fen().split(' ').slice(0, 4).join(' ') === afterPositionKey;
  });
  const mover = side === 'White' ? 'w' : 'b';
  const opponent = mover === 'w' ? 'b' : 'w';
  const parts: string[] = [];
  const to = last?.to as Square | undefined;
  const name = last ? pieceName[last.piece] : 'piece';

  if (last && to) {
    const defenders = after.attackers(to, mover).length;
    const attackers = after.attackers(to, opponent).length;

    if (last.captured) {
      parts.push(`The ${name} on ${to.toUpperCase()} has taken the ${pieceName[last.captured]}. ${attackers > defenders ? 'But the capturing piece is now more heavily attacked than defended, so its safety needs attention.' : 'The capture is currently supported by the position.'}`);
    } else if (last.piece === 'p') {
      const isPassed = passedPawn(after, to, mover);
      const central = ['d', 'e'].includes(to[0]);
      if (isPassed) {
        parts.push(`The pawn on ${to.toUpperCase()} has no opposing pawn on its neighbouring files to stop it directly. That gives it a genuine route to become a promotion threat.`);
      } else if (central) {
        parts.push(`This central pawn move changes the pawn structure and contests key central squares. It can gain space, but the squares it leaves behind may become targets.`);
      } else {
        parts.push(`The pawn on ${to.toUpperCase()} gains space on the flank. Its long-term value depends on whether another pawn or piece can support its advance.`);
      }
      if (defenders > 0 && attackers === 0) parts.push(`It is defended by ${defenders} piece(s) and is not currently attacked.`);
      else if (attackers > defenders) parts.push(`It has ${attackers} attacker(s) but only ${defenders} defender(s), so advancing it again could be risky.`);
    } else {
      const legalMoves = after.moves({ square: to, verbose: true }).length;
      const controlled = after.moves({ square: to, verbose: true }).filter(m => m.captured || m.to).length;
      if (last.piece === 'n') {
        parts.push(`The knight has landed on ${to.toUpperCase()} and now has ${legalMoves} legal moves. The key question is whether it can stay there without being chased away.`);
      } else if (last.piece === 'b' || last.piece === 'r' || last.piece === 'q') {
        parts.push(`The ${name} is now on ${to.toUpperCase()} with ${controlled} legal destinations. This tells us how active the piece is from its new square, rather than judging the move by appearance alone.`);
      } else if (last.piece === 'k' && (last.flags.includes('k') || last.flags.includes('q'))) {
        parts.push('Castling has moved the king away from the centre and brought a rook closer to the game. King safety is improved, although the pawn cover still matters.');
      } else {
        parts.push(`The ${name} moved to ${to.toUpperCase()}. Its immediate tactical safety matters more than the square name: it has ${defenders} defender(s) and ${attackers} opposing attacker(s).`);
      }
      if (attackers > defenders) parts.push(`Warning: this piece is attacked ${attackers} time(s) but defended ${defenders} time(s).`);
      else if (last.piece !== 'n' && defenders > 0 && attackers > 0) parts.push(`The piece is contested, but it currently has enough defenders to match the pressure.`);
    }

    if (after.isCheck()) parts.push('The move also gives check, so the opponent must deal with the king threat first.');
    if (after.isCheckmate()) parts.push('Checkmate — the game is over.');
  } else {
    parts.push(`After ${moveSan}, the position has changed; the important factors are king safety, material and piece activity.`);
  }

  const whiteMaterial = after.board().flat().reduce((sum, p) => sum + (p?.color === 'w' ? value[p.type] : 0), 0);
  const blackMaterial = after.board().flat().reduce((sum, p) => sum + (p?.color === 'b' ? value[p.type] : 0), 0);
  const materialEdge = mover === 'w' ? whiteMaterial - blackMaterial : blackMaterial - whiteMaterial;
  if (Math.abs(materialEdge) >= 2) {
    parts.push(materialEdge > 0
      ? `Material count: I am ahead by about ${materialEdge} points.`
      : `Material count: I am behind by about ${Math.abs(materialEdge)} points, so piece activity and tactical chances matter.`);
  }

  // Keep commentary compact: one concrete positional observation, then the engine's assessment.
  const scoreForMover = read.scoreCp === null ? null : (mover === 'w' ? read.scoreCp : -read.scoreCp);
  let mood = 'Focused', emoji = '🧠';
  if (scoreForMover !== null && scoreForMover > 450 && side === 'Black') { mood = 'Savage'; emoji = '😈'; }
  else if (scoreForMover !== null && scoreForMover > 450) { mood = 'Confident'; emoji = '😎'; }
  else if (scoreForMover !== null && scoreForMover < -450) { mood = 'Under pressure'; emoji = '😰'; }
  else if (scoreForMover !== null && scoreForMover > 180) { mood = 'Optimistic'; emoji = '🙂'; }
  else if (scoreForMover !== null && scoreForMover < -180) { mood = 'Cautious'; emoji = '😟'; }

  const evalText = read.mate !== null
    ? `Engine assessment: forced mate in ${Math.abs(read.mate)} for ${read.mate > 0 ? 'White' : 'Black'}.`
    : read.scoreCp !== null
      ? `Engine assessment: ${read.scoreCp >= 0 ? '+' : ''}${(read.scoreCp / 100).toFixed(2)} for White (depth ${read.depth}).`
      : `Engine analysis depth: ${read.depth}.`;

  // Limit each move to two short sentences plus the evaluation, avoiding repeated generic filler.
  const observation = parts.slice(0, 2).join(' ');
  return { mood, emoji, message: [observation, evalText].filter(Boolean).join(' ') };
}
