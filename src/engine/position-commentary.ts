import { Chess, type Square } from 'chess.js';

export type DeepEngineRead = { depth: number; scoreCp: number | null; mate: number | null; pv: string[] };

const pieceName: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function pvAsSan(fen: string, pv: string[]) {
  const game = new Chess(fen);
  const san: string[] = [];
  for (const uci of pv.slice(0, 5)) {
    try {
      const move = game.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] || 'q' });
      if (!move) break;
      san.push(move.san);
    } catch { break; }
  }
  return san;
}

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
  const last = after.history({ verbose: true }).at(-1);
  const mover = side === 'White' ? 'w' : 'b';
  const opponent = mover === 'w' ? 'b' : 'w';
  const name = last ? pieceName[last.piece] : 'piece';
  const to = last?.to ?? '';
  const parts: string[] = [];
  const supporters = last ? after.attackers(to, mover).length : 0;
  const attackers = last ? after.attackers(to, opponent).length : 0;

  const enemyKnightSquares = after.board().flatMap((row, r) => row.flatMap((piece, file) =>
    piece?.type === 'n' && piece.color === opponent ? [(`abcdefgh`[file] + (8 - r)) as Square] : []
  ));
  let enemyKnightLegalJumps = 0;
  let enemyKnightPawnBlocks = 0;
  const knightOffsets = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  for (const square of enemyKnightSquares) {
    enemyKnightLegalJumps += after.moves({ square, verbose: true }).length;
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    for (const [df, dr] of knightOffsets) {
      const targetFile = file + df, targetRank = rank + dr;
      if (targetFile < 0 || targetFile > 7 || targetRank < 1 || targetRank > 8) continue;
      const target = (`abcdefgh`[targetFile] + targetRank) as Square;
      const occupant = after.get(target);
      if (occupant?.color === opponent && occupant.type === 'p') enemyKnightPawnBlocks++;
    }
  }
  if (enemyKnightSquares.length >= 2 && enemyKnightLegalJumps <= 5 && enemyKnightPawnBlocks >= 2) {
    parts.push(`The opponent's two knights are cramped: together they have only ${enemyKnightLegalJumps} legal jumps, and their own pawns occupy ${enemyKnightPawnBlocks} potential knight-landing squares. That makes it harder for them to challenge the pawn advance or switch quickly to the kingside/queenside.`);
  } else if (enemyKnightSquares.length > 0 && enemyKnightLegalJumps <= 2) {
    parts.push(`The opponent's knight activity is restricted right now: only ${enemyKnightLegalJumps} legal knight jump(s) are available. Improving this piece may be one of their defensive priorities.`);
  }

  if (last?.piece === 'p') {
    if (passedPawn(after, to as Square, mover)) {
      parts.push(`The pawn on ${to.toUpperCase()} is now a passed-pawn candidate: there is no opposing pawn on its file or neighbouring files that can stop it by a direct pawn challenge. That makes it a long-term promotion threat, not just a space-gaining push.`);
    } else {
      parts.push(`The pawn move to ${to.toUpperCase()} changes the structure. It can support squares in front of it and may restrict the opponent's pieces; the important question is whether it creates a protected advance or a target that can be blockaded.`);
    }
    if (supporters > 0) parts.push(`It is currently defended by ${supporters} of my piece(s), so a simple capture is not automatically safe for the opponent.`);
    if (attackers > supporters) parts.push(`There are ${attackers} opposing attacker(s) against ${supporters} defender(s) on that square, so this pawn needs tactical attention before advancing again.`);
  } else if (last) {
    parts.push(`The ${name} has moved to ${to.toUpperCase()}. Its value is not just the destination: the move changes which squares it controls and how quickly it can join the next operation.`);
    if (attackers > supporters) parts.push(`The piece is attacked more times than it is defended (${attackers} to ${supporters}); the opponent may be threatening to win it unless there is a tactical resource.`);
    else if (supporters > 0) parts.push(`The piece has ${supporters} defender(s) on its new square, which helps it hold that post rather than being chased away immediately.`);
  }

  const whiteMaterial = after.board().flat().reduce((sum, p) => sum + (p?.color === 'w' ? value[p.type] : 0), 0);
  const blackMaterial = after.board().flat().reduce((sum, p) => sum + (p?.color === 'b' ? value[p.type] : 0), 0);
  const materialEdge = mover === 'w' ? whiteMaterial - blackMaterial : blackMaterial - whiteMaterial;
  if (Math.abs(materialEdge) >= 2) parts.push(materialEdge > 0 ? `I am ahead by about ${materialEdge} points of material, so exchanges generally favour me unless they expose my king or allow a dangerous passer.` : `I am down about ${Math.abs(materialEdge)} points of material, so I need activity, a tactical resource, or a strong passed pawn rather than drifting into quiet exchanges.`);

  const pv = pvAsSan(afterFen, read.pv);
  if (pv.length) {
    parts.push(`Stockfish's top continuation is ${pv.join(' ')}.`);
    const explainPvMove = (san: string, fen: string, label: string) => {
      const position = new Chess(fen);
      try {
        const uci = read.pv[pv.indexOf(san)];
        const move = position.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] || 'q' });
        if (!move) return;
        const who = move.color === 'w' ? 'White' : 'Black';
        const destination = move.to.toUpperCase();
        let idea = '';
        if (move.san.includes('#')) idea = 'it ends the game immediately';
        else if (move.san.includes('+')) idea = 'it forces the king to respond before the opponent can carry out another plan';
        else if (move.captured) idea = `it removes the ${pieceName[move.captured] || 'piece'} on ${destination}`;
        else if (move.flags.includes('k') || move.flags.includes('q')) idea = 'it brings the king to safety and connects the rooks';
        else if (move.piece === 'p' && ['d', 'e'].includes(move.to[0])) idea = 'it directly contests the centre and changes which central squares can be occupied';
        else if (move.piece === 'n') idea = `it develops the knight to ${destination}, increasing pressure on central squares`;
        else if (move.piece === 'b') idea = `it activates the bishop toward the long diagonals and can increase pressure on the centre`;
        else if (move.piece === 'r') idea = `it brings the rook onto the ${move.to[0]}-file, where open or semi-open lines may become useful`;
        else idea = `it improves the ${pieceName[move.piece] || 'piece'} and prepares the next phase of the position`;
        parts.push(`${label}: ${who}'s ${move.san} matters because ${idea}.`);
      } catch { /* The PV may be truncated; keep the verified SAN line above. */ }
    };
    if (pv[0]) explainPvMove(pv[0], afterFen, 'The immediate point');
    if (pv[1]) {
      const firstUci = read.pv[0];
      const afterFirst = new Chess(afterFen);
      try {
        afterFirst.move({ from: firstUci.slice(0, 2) as Square, to: firstUci.slice(2, 4) as Square, promotion: firstUci[4] || 'q' });
        explainPvMove(pv[1], afterFirst.fen(), 'The follow-up');
      } catch { /* Keep the main line if the PV cannot be replayed. */ }
    }
  }

  const scoreForMover = read.scoreCp === null ? null : (mover === 'w' ? read.scoreCp : -read.scoreCp);
  let mood = 'Focused', emoji = '🧠';
  if (scoreForMover !== null && scoreForMover > 450 && side === 'Black') { mood = 'Savage'; emoji = '😈'; }
  else if (scoreForMover !== null && scoreForMover > 450) { mood = 'Confident'; emoji = '😎'; }
  else if (scoreForMover !== null && scoreForMover < -450) { mood = 'Under pressure'; emoji = '😰'; }
  else if (scoreForMover !== null && scoreForMover > 180) { mood = 'Optimistic'; emoji = '🙂'; }
  else if (scoreForMover !== null && scoreForMover < -180) { mood = 'Cautious'; emoji = '😟'; }

  const evalText = read.mate !== null
    ? `Stockfish sees a forced mate in ${Math.abs(read.mate)} for ${read.mate > 0 ? 'White' : 'Black'}.`
    : read.scoreCp !== null ? `At depth ${read.depth}, Stockfish evaluates the position at ${read.scoreCp >= 0 ? '+' : ''}${(read.scoreCp / 100).toFixed(2)} from White's perspective.` : `Stockfish reached depth ${read.depth}.`;
  parts.push(evalText);
  if (scoreForMover !== null && scoreForMover > 450) parts.push('I have a substantial advantage, but I still need to convert it accurately. The engine line is the guide; there is no reason to rush.');
  if (scoreForMover !== null && scoreForMover < -450) parts.push('I am under real pressure. I should look for the most resilient defence and avoid making the position worse with an unnecessary pawn move.');

  return { mood, emoji, message: parts.join(' ') };
}
