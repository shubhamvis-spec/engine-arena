import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BookOpen, Cpu, Download, GraduationCap, Home, Lightbulb, Target, Play, Search, Swords, Trophy, Volume2, VolumeX, Puzzle, UserRound } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import EngineArena from './components/EngineArena';
import PuzzleHub from './components/PuzzleHub';
import ProfileHub from './components/ProfileHub';
import OpeningTrainer from './components/OpeningTrainer';
import ChessPhaseTrainer from './components/ChessPhaseTrainer';
import { explainPosition, type DeepEngineRead } from './engine/position-commentary';
import { isOpeningBookMove, pickOpeningMove } from './engine/opening-book';
import './puzzle-profile.css';

type Tab = 'Home' | 'Engines' | 'Play' | 'Coach' | 'Analysis' | 'Engine Arena' | 'Puzzles' | 'Profile';
type EngineStatus = 'loading' | 'ready' | 'error';
type SavedGame = { id: number; date: string; engine: string; pgn: string; result: string; moveCount: number };
type ReviewJob = { fen: string; played: string; moveNumber: number };
type MoveGrade = 'Book Move' | 'Brilliant' | 'Best' | 'Great' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';
type MoveStrength = { index: number; from: Square; to: Square; color: 'w' | 'b'; san: string; grade: MoveGrade; symbol: string; loss: number };
type StrengthJob = { bookMove?: boolean; index: number; beforeFen: string; afterFen: string; from: Square; to: Square; color: 'w' | 'b'; san: string; moveNumber: number };
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const engineNames = [
  { name: 'Stockfish', maker: 'Stockfish team', style: 'Compact NNUE + search', status: 'Integrated', description: 'Stockfish 19 Lite NNUE engine running locally in your browser with WebAssembly.' },
  { name: 'Arena Classic', maker: 'Engine Arena', style: 'Alpha-beta search', status: 'Integrated', description: 'A lightweight local chess engine for head-to-head comparison and casual matches.' },
  { name: 'Leela Chess Zero', maker: 'LCZero team', style: 'Neural network + PUCT', status: 'Integrated', description: 'Browser-based Leela neural engine using the compact Tiny Gyal LCZero-trained network.' },
  { name: 'Lozza NNUE', maker: 'Colin Jenkins', style: 'JavaScript + NNUE', status: 'Integrated', description: 'A lightweight UCI chess engine that runs in a browser worker without WebAssembly.' },
  { name: 'Berserk', maker: 'Jay Honnold', style: 'Classical + NNUE', status: 'Integrated', description: 'Berserk 14 running as a single-thread WebAssembly UCI engine in a browser worker.' },
  { name: 'PlentyChess', maker: 'PlentyChess team', style: 'Classical + NNUE', status: 'Integrated', description: 'PlentyChess 8.0.0 with its threat-input NNUE, running locally in WebAssembly.' },
  { name: 'Stormphrax', maker: 'Ciekce', style: 'Classical + NNUE', status: 'Integrated', description: 'Stormphrax 8.0.0 running locally in a browser WebAssembly worker.' },
  { name: 'Berserk', maker: 'Andrew Grant', style: 'Classical + NNUE', status: 'Planned', description: 'A competitive UCI chess engine.' },
  { name: 'Ethereal', maker: 'Andrew Grant', style: 'Classical + NNUE', status: 'Planned', description: 'An open-source engine known for tactical play.' },
  { name: 'Rubichess', maker: 'Andrew Grant', style: 'Classical', status: 'Planned', description: 'An open-source UCI chess engine.' },
  { name: 'Arasan', maker: 'Jon Dart', style: 'Classical + NNUE', status: 'Planned', description: 'A long-running open-source chess engine.' },
  { name: 'ShashChess', maker: 'ShashChess team', style: 'Stockfish derivative', status: 'Planned', description: 'A Stockfish-based engine project.' },
  { name: 'Clover', maker: 'Clover team', style: 'Classical + NNUE', status: 'Planned', description: 'An open-source UCI chess engine.' },
  { name: 'PlentyChess', maker: 'PlentyChess team', style: 'Classical + NNUE', status: 'Planned', description: 'A modern open-source chess engine.' },
  { name: 'Xiphos', maker: 'Xiphos team', style: 'Classical', status: 'Planned', description: 'An open-source chess engine.' },
  { name: 'Komodo', maker: 'Komodo team', style: 'Commercial / varied builds', status: 'Planned', description: 'A well-known chess engine family. Distribution depends on edition.' },
  { name: 'Torch', maker: 'Chess.com', style: 'Proprietary', status: 'Planned', description: 'A proprietary engine; this app does not bundle or redistribute it.' },
];
const pieceGlyph: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

function App() {
  const [tab, setTab] = useState<Tab>('Home');
  const [query, setQuery] = useState('');
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [engineMessage, setEngineMessage] = useState('Loading Stockfish 19 Lite WASM…');
  const [skill, setSkill] = useState(20);
  const [playEngine, setPlayEngine] = useState<'stockfish' | 'lozza'>('stockfish');
  const [lozzaReady, setLozzaReady] = useState(false);
  const [lozzaMessage, setLozzaMessage] = useState('Lozza is loading…');
  const [evaluationCp, setEvaluationCp] = useState(0);
  const [evaluationMate, setEvaluationMate] = useState<number | null>(null);
  const [fen, setFen] = useState(START_FEN);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [moves, setMoves] = useState<string[]>([]);
  const movesRef = useRef<string[]>([]);
  const [pgnCopied, setPgnCopied] = useState(false);
  const [playCommentary, setPlayCommentary] = useState<Array<{ id: number; side: 'White' | 'Black'; move: string; mood: string; emoji: string; message: string }>>([]);
  const playCommentaryIdRef = useRef(0);
  const playEvaluationRef = useRef(0);
  const [analysisFen, setAnalysisFen] = useState(START_FEN);
  const [reviewPgn, setReviewPgn] = useState('');
  const [reviewPly, setReviewPly] = useState(0);
  const [reviewAnalysisText, setReviewAnalysisText] = useState('Choose a move on the board, then analyse that position.');
  const [reviewAnalysisBusy, setReviewAnalysisBusy] = useState(false);
  const [analysisResult, setAnalysisResult] = useState('No analysis yet.');
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [coachQuestion, setCoachQuestion] = useState('');
  const [coachMessages, setCoachMessages] = useState<Array<{ role: 'you' | 'coach'; text: string }>>([{ role: 'coach', text: 'I’m Stockfish Coach. I can calculate a strong move, explain recent moves, and assess the position using the local engine.' }]);
  const [coachHint, setCoachHint] = useState<{ move: string; message: string } | null>(null);
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachVoice, setCoachVoice] = useState(true);
  const [notice, setNotice] = useState('Stockfish runs on this device. The first load downloads its small WASM engine.');
  const [gameHistory, setGameHistory] = useState<SavedGame[]>(() => { try { return JSON.parse(localStorage.getItem('engine-arena-play-history-v1') || '[]'); } catch { return []; } });
  const [reviewResults, setReviewResults] = useState<Array<{ moveNumber: number; played: string; best: string; note: string }>>([]);
  const [reviewingGameId, setReviewingGameId] = useState<number | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [showMoveStrength, setShowMoveStrength] = useState(false);
  const [moveStrengths, setMoveStrengths] = useState<MoveStrength[]>([]);
  const [strengthBusy, setStrengthBusy] = useState(false);
  const [strengthProgress, setStrengthProgress] = useState({ done: 0, total: 0 });
  const showMoveStrengthRef = useRef(false);
  showMoveStrengthRef.current = showMoveStrength;
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const commentaryWorkerRef = useRef<Worker | null>(null);
  const commentaryReadyRef = useRef(false);
  const pendingCommentaryRef = useRef<{ id: number; beforeFen: string; afterFen: string; move: string; side: 'White' | 'Black' } | null>(null);
  const commentaryQueueRef = useRef<Array<{ id: number; beforeFen: string; afterFen: string; move: string; side: 'White' | 'Black' }>>([]);
  const commentaryReadRef = useRef<DeepEngineRead>({ depth: 0, scoreCp: null, mate: null, pv: [] });
  const hintReadRef = useRef<DeepEngineRead>({ depth: 0, scoreCp: null, mate: null, pv: [] });
  const lozzaWorkerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<({ kind: 'play'; fen: string; engine?: 'stockfish' | 'lozza' } | { kind: 'analysis' | 'hint' | 'review-position'; fen: string } | { kind: 'review'; fen: string; played: string; moveNumber: number }) | null>(null);
  const reviewQueueRef = useRef<ReviewJob[]>([]);
  const gameSavedRef = useRef(false);
  const strengthWorkerRef = useRef<Worker | null>(null);
  const strengthReadyRef = useRef(false);
  const strengthQueueRef = useRef<StrengthJob[]>([]);
  const bookMoveIndicesRef = useRef<Set<number>>(new Set());
  const strengthCurrentRef = useRef<StrengthJob | null>(null);
  const strengthPhaseRef = useRef<'before' | 'after'>('before');
  const strengthBeforeCpRef = useRef<number | null>(null);
  const strengthLatestCpRef = useRef<number | null>(null);
  const coachQuestionPendingRef = useRef(false);
  const lastEngineFenRef = useRef('');
  const analysisResultRef = useRef('No analysis yet.');
  const updateAnalysisResult = (value: string) => {
    analysisResultRef.current = value;
    setAnalysisResult(value);
  };

  const game = useMemo(() => {
    const current = new Chess();
    try { current.load(fen); } catch { return new Chess(); }
    return current;
  }, [fen]);
  const reviewBoardGame = useMemo(() => {
    const start = new Chess();
    if (!reviewPgn) return start;
    try {
      const fullGame = new Chess();
      fullGame.loadPgn(reviewPgn);
      const history = fullGame.history();
      const cursor = new Chess();
      history.slice(0, reviewPly).forEach(san => cursor.move(san));
      return cursor;
    } catch {
      return start;
    }
  }, [reviewPgn, reviewPly]);
  const reviewHistoryLength = useMemo(() => {
    if (!reviewPgn) return 0;
    try { const parsed = new Chess(); parsed.loadPgn(reviewPgn); return parsed.history().length; } catch { return 0; }
  }, [reviewPgn]);
  const board = game.board();
  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Set<string>();
    return new Set(game.moves({ square: selectedSquare, verbose: true }).map(move => move.to));
  }, [game, selectedSquare]);
  function startStrengthJob() {
    if (!strengthReadyRef.current || strengthCurrentRef.current || !strengthQueueRef.current.length) {
      if (!strengthCurrentRef.current && strengthQueueRef.current.length === 0) setStrengthBusy(false);
      return;
    }
    const job = strengthQueueRef.current.shift()!;
    strengthCurrentRef.current = job;
    strengthPhaseRef.current = 'before';
    strengthBeforeCpRef.current = null;
    strengthLatestCpRef.current = null;
    strengthWorkerRef.current?.postMessage('position fen ' + job.beforeFen);
    strengthWorkerRef.current?.postMessage('go movetime 550');
  }

  function enqueueMoveStrength(job: StrengthJob) {
    if (job.bookMove) {
      const bookGrade: MoveStrength = { index: job.index, from: job.from, to: job.to, color: job.color, san: job.san, grade: 'Book Move', symbol: '📖', loss: 0 };
      setMoveStrengths(previous => [...previous.filter(item => item.index !== job.index), bookGrade].sort((a,b) => a.index-b.index));
      return;
    }
    if (!showMoveStrengthRef.current) return;
    if (strengthQueueRef.current.some(item => item.index === job.index) || moveStrengths.some(item => item.index === job.index)) return;
    strengthQueueRef.current.push(job);
    setStrengthProgress(previous => ({ done: previous.done, total: previous.total + 1 }));
    setStrengthBusy(true);
    startStrengthJob();
  }

  function classifyMoveStrength(job: StrengthJob, loss: number, afterCp: number): MoveStrength {
    const after = new Chess(job.afterFen);
    const piece = after.get(job.to);
    const opponent = job.color === 'w' ? 'b' : 'w';
    const canCaptureSacrifice = !!piece && after.isAttacked(job.to, opponent) && after.moves({ verbose: true }).some(move => move.to === job.to && !!move.captured);
    let grade: MoveGrade; let symbol: string;
    const moverEvalAfter = job.color === 'w' ? afterCp : -afterCp;
    if (loss <= 5 && canCaptureSacrifice && moverEvalAfter >= 50) { grade = 'Brilliant'; symbol = '‼'; }
    else if (loss <= 5) { grade = 'Best'; symbol = '★'; }
    else if (loss <= 12) { grade = 'Great'; symbol = '!'; }
    else if (loss <= 25) { grade = 'Excellent'; symbol = '👍'; }
    else if (loss <= 50) { grade = 'Good'; symbol = '✓'; }
    else if (loss <= 90) { grade = 'Inaccuracy'; symbol = '?!'; }
    else if (loss <= 160) { grade = 'Mistake'; symbol = '?'; }
    else { grade = 'Blunder'; symbol = '??'; }
    return { index: job.index, from: job.from, to: job.to, color: job.color, san: job.san, grade, symbol, loss };
  }

  function toggleMoveStrength() {
    if (showMoveStrength) {
      setShowMoveStrength(false); strengthQueueRef.current = []; strengthCurrentRef.current = null;
      strengthWorkerRef.current?.postMessage('stop'); setStrengthBusy(false); return;
    }
    if (engineStatus !== 'ready') { setNotice('Stockfish is still loading. Try again shortly.'); return; }
    setShowMoveStrength(true); setMoveStrengths([]); setStrengthProgress({ done: 0, total: 0 });
    try {
      const replay = new Chess(); const jobs: StrengthJob[] = []; const bookGrades: MoveStrength[] = [];
      movesRef.current.forEach((san, index) => {
        const beforeFen = replay.fen(); const isBookMove = isOpeningBookMove(replay, san, replay.history()); const move = replay.move(san);
        if (move) { const job = { index, beforeFen, afterFen: replay.fen(), from: move.from, to: move.to, color: move.color, san: move.san, moveNumber: move.moveNumber }; if (isBookMove || bookMoveIndicesRef.current.has(index)) bookGrades.push({ index, from: move.from, to: move.to, color: move.color, san: move.san, grade: 'Book Move', symbol: '📖', loss: 0 }); else jobs.push(job); }
      });
      setMoveStrengths(bookGrades); strengthQueueRef.current = jobs; setStrengthProgress({ done: 0, total: jobs.length + bookGrades.length });
      setStrengthBusy(jobs.length > 0);
      if (!jobs.length) setNotice('Play some moves first. Move ratings will appear here as you play.'); else startStrengthJob();
    } catch { setNotice('Could not replay this game for move analysis.'); }
  }

  const filteredEngines = engineNames.filter(engine =>
    (engine.name + engine.maker + engine.style).toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const worker = new Worker(new URL('./engine/stockfish-19-lite-single.js', document.baseURI));
    strengthWorkerRef.current = worker;
    worker.onerror = () => { strengthReadyRef.current = false; setStrengthBusy(false); setNotice('Move analysis engine failed to load. Refresh the app once and try again.'); };
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') { worker.postMessage('setoption name Hash value 96'); worker.postMessage('isready'); }
      else if (line === 'readyok') { strengthReadyRef.current = true; startStrengthJob(); }
      else if (line.startsWith('info ')) {
        const cp = line.match(/\bscore cp (-?\d+)/)?.[1];
        if (cp) { const activeJob = strengthCurrentRef.current; const scoreFen = strengthPhaseRef.current === 'before' ? activeJob?.beforeFen : activeJob?.afterFen; strengthLatestCpRef.current = Number(cp) * (scoreFen?.split(' ')[1] === 'b' ? -1 : 1); }
      } else if (line.startsWith('bestmove ')) {
        const job = strengthCurrentRef.current; if (!job) return;
        if (strengthPhaseRef.current === 'before') {
          strengthBeforeCpRef.current = strengthLatestCpRef.current;
          strengthPhaseRef.current = 'after'; strengthLatestCpRef.current = null;
          worker.postMessage('position fen ' + job.afterFen); worker.postMessage('go movetime 550');
        } else {
          const beforeCp = strengthBeforeCpRef.current; const afterCp = strengthLatestCpRef.current;
          if (beforeCp !== null && afterCp !== null) {
            const loss = Math.max(0, job.color === 'w' ? beforeCp - afterCp : afterCp - beforeCp);
            const grade = classifyMoveStrength(job, loss, afterCp);
            setMoveStrengths(previous => [...previous.filter(item => item.index !== job.index), grade].sort((a,b) => a.index-b.index));
          }
          setStrengthProgress(previous => ({ ...previous, done: Math.min(previous.total, previous.done + 1) }));
          strengthCurrentRef.current = null; strengthLatestCpRef.current = null; startStrengthJob();
        }
      }
    };
    worker.postMessage('uci');
    return () => { worker.postMessage('quit'); worker.terminate(); strengthWorkerRef.current = null; };
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL('./engine/stockfish-19-lite-single.js', document.baseURI));
    commentaryWorkerRef.current = worker;
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') { worker.postMessage('setoption name Hash value 64'); worker.postMessage('isready'); }
      else if (line === 'readyok') { commentaryReadyRef.current = true; startCommentarySearch(); }
      else if (line.startsWith('info ')) {
        const depth = Number(line.match(/\bdepth (\d+)/)?.[1] || 0);
        const cp = line.match(/\bscore cp (-?\d+)/)?.[1];
        const mate = line.match(/\bscore mate (-?\d+)/)?.[1];
        const pv = line.match(/\bpv (.+)$/)?.[1]?.split(/\s+/) || [];
        const turn = pendingCommentaryRef.current?.afterFen.split(' ')[1];
        commentaryReadRef.current = {
          depth,
          scoreCp: cp ? Number(cp) * (turn === 'b' ? -1 : 1) : commentaryReadRef.current.scoreCp,
          mate: mate ? Number(mate) * (turn === 'b' ? -1 : 1) : commentaryReadRef.current.mate,
          pv: pv.length ? pv : commentaryReadRef.current.pv,
        };
      } else if (line.startsWith('bestmove ')) {
        const pending = pendingCommentaryRef.current;
        if (!pending) return;
        pendingCommentaryRef.current = null;
        const insight = explainPosition(pending.beforeFen, pending.afterFen, pending.move, pending.side, commentaryReadRef.current);
        setPlayCommentary(previous => previous.map(entry => entry.id === pending.id ? { ...entry, ...insight } : entry));
        startCommentarySearch();
      }
    };
    worker.postMessage('uci');
    return () => { worker.postMessage('quit'); worker.terminate(); commentaryWorkerRef.current = null; };
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL('./engine/stockfish-19-lite-single.js', document.baseURI));
    workerRef.current = worker;
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') {
        worker.postMessage('setoption name Hash value 128');
        worker.postMessage('setoption name UCI_LimitStrength value false');
        worker.postMessage('setoption name Skill Level value 20');
        worker.postMessage('isready');
      } else if (line === 'readyok') {
        setEngineStatus('ready');
        setEngineMessage('Stockfish 19 Lite is ready on this device.');
      } else if (line.startsWith('info ')) {
        const depth = line.match(/\bdepth (\d+)/)?.[1];
        const cp = line.match(/\bscore cp (-?\d+)/)?.[1];
        const mate = line.match(/\bscore mate (-?\d+)/)?.[1];
        const pending = pendingRef.current;
        if (pending) {
          const perspective = pending.fen.split(' ')[1] === 'b' ? -1 : 1;
          if (cp) { playEvaluationRef.current = Number(cp) * perspective; setEvaluationCp(Number(cp) * perspective); }
          if (mate) setEvaluationMate(Number(mate) * perspective);
          else setEvaluationMate(null);
          if (pending.kind === 'hint') hintReadRef.current = { depth: Number(depth || 0), scoreCp: cp ? Number(cp) * perspective : hintReadRef.current.scoreCp, mate: mate ? Number(mate) * perspective : hintReadRef.current.mate, pv: [] };
        }
        if (depth && pendingRef.current?.kind === 'analysis') {
          updateAnalysisResult('Depth ' + depth + ' · ' + (mate ? 'Mate in ' + mate : cp ? (Number(cp) / 100).toFixed(2) + ' pawns' : 'evaluating…'));
        } else if (depth && pendingRef.current?.kind === 'review-position') {
          setReviewAnalysisText('Depth ' + depth + ' · ' + (mate ? 'Mate in ' + mate : cp ? (Number(cp) / 100).toFixed(2) + ' pawns' : 'evaluating…'));
        }
      } else if (line.startsWith('bestmove ')) {
        const moveText = line.split(/\s+/)[1];
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending?.kind === 'review') {
          let best = 'Unavailable';
          let bestNote = '';
          if (moveText && moveText !== '(none)') {
            try {
              const position = new Chess(pending.fen);
              const move = position.move({ from: moveText.slice(0, 2) as Square, to: moveText.slice(2, 4) as Square, promotion: moveText[4] || 'q' });
              best = move.san;
              bestNote = explainPosition(pending.fen, position.fen(), move.san, 'White', { depth: 0, scoreCp: null, mate: null, pv: [] }).message;
            } catch { /* Keep the unavailable label. */ }
          }
          const isDifferent = best !== 'Unavailable' && best !== pending.played;
          const note = isDifferent ? 'Stockfish prefers ' + best + ' over ' + pending.played + '. ' + bestNote : best === 'Unavailable' ? 'No engine move was returned for this position.' : 'Your move matched Stockfish’s top choice. ' + bestNote;
          setReviewResults(previous => [...previous, { moveNumber: pending.moveNumber, played: pending.played, best, note }]);
          startReviewNext();
        } else if (pending?.kind === 'analysis') {
          setAnalysisBusy(false);
          updateAnalysisResult(moveText && moveText !== '(none)' ? 'Best move: ' + moveText + ' · ' + analysisResultRef.current : 'No legal move in this position.');
        } else if (pending?.kind === 'review-position') {
          setReviewAnalysisBusy(false);
          setReviewAnalysisText(moveText && moveText !== '(none)' ? 'Best move: ' + moveText : 'No legal move in this position.');
        } else if (pending?.kind === 'hint') {
          setCoachBusy(false);
          if (moveText && moveText !== '(none)') {
            const position = new Chess(pending.fen);
            try {
              const played = position.move({ from: moveText.slice(0, 2) as Square, to: moveText.slice(2, 4) as Square, promotion: moveText[4] || 'q' });
              const insight = explainPosition(pending.fen, position.fen(), played.san, position.turn() === 'b' ? 'White' : 'Black', hintReadRef.current);
              setCoachHint({ move: played.san, message: insight.message });
              if (coachQuestionPendingRef.current) {
                const reply = 'Stockfish’s top choice is ' + played.san + '. ' + insight.message;
                setCoachMessages(previous => [...previous, { role: 'coach', text: reply }]);
                if (coachVoice && 'speechSynthesis' in window) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply)); }
                coachQuestionPendingRef.current = false;
              }
            } catch {
              setCoachHint({ move: 'Unavailable', message: 'I could not apply the engine result to this position. Try again.' });
              coachQuestionPendingRef.current = false;
            }
          } else {
            setCoachHint({ move: 'No legal move', message: 'This position has no legal move available.' });
            coachQuestionPendingRef.current = false;
          }
        } else if (pending?.kind === 'play' && pending.engine === 'stockfish' && moveText && moveText !== '(none)') {
          const next = new Chess(pending.fen);
          try {
            const played = next.move({
              from: moveText.slice(0, 2) as Square,
              to: moveText.slice(2, 4) as Square,
              promotion: moveText[4] || 'q',
            });
            queueDeepCommentary(pending.fen, next.fen(), played.san, 'Black');
            enqueueMoveStrength({ index: movesRef.current.length, beforeFen: pending.fen, afterFen: next.fen(), from: played.from, to: played.to, color: played.color, san: played.san, moveNumber: played.moveNumber });
            const history = next.history();
            const lastMoveSan = history[history.length - 1];
            if (lastMoveSan) {
              const updatedMoves = [...movesRef.current, lastMoveSan];
              movesRef.current = updatedMoves;
              setMoves(updatedMoves);
              setPgnCopied(false);
            }
            setFen(next.fen());
            if (next.isGameOver()) saveCurrentGame(next);
            setNotice(next.isCheckmate() ? 'Checkmate. You can start a new game.' : next.isDraw() ? 'The game is drawn.' : 'Stockfish played ' + moveText + '. Your move.');
          } catch {
            setNotice('Stockfish returned a move that could not be applied. Start a new game and retry.');
          }
        }
      }
    };
    worker.onerror = () => {
      setEngineStatus('error');
      setEngineMessage('The engine could not start. Refresh the app and try again.');
    };
    worker.postMessage('uci');
    return () => {
      worker.postMessage('quit');
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const worker = new Worker('./engine/lozza-worker.js');
    lozzaWorkerRef.current = worker;
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') worker.postMessage('isready');
      else if (line === 'readyok') {
        setLozzaReady(true);
        setLozzaMessage('Lozza NNUE is ready in your browser.');
      } else if (line.startsWith('bestmove ')) {
        const moveText = line.split(/\s+/)[1];
        const pending = pendingRef.current;
        if (pending?.kind !== 'play' || pending.engine !== 'lozza') return;
        pendingRef.current = null;
        if (moveText && moveText !== '(none)') {
          const next = new Chess(pending.fen);
          try {
            const played = next.move({ from: moveText.slice(0, 2) as Square, to: moveText.slice(2, 4) as Square, promotion: moveText[4] || 'q' });
            queueDeepCommentary(pending.fen, next.fen(), played.san, 'Black');
            const history = next.history();
            const lastMoveSan = history[history.length - 1];
            if (lastMoveSan) {
              const updatedMoves = [...movesRef.current, lastMoveSan];
              movesRef.current = updatedMoves;
              setMoves(updatedMoves);
              setPgnCopied(false);
            }
            setFen(next.fen());
            if (next.isGameOver()) saveCurrentGame(next);
            setNotice(next.isCheckmate() ? 'Checkmate. You can start a new game.' : next.isDraw() ? 'The game is drawn.' : 'Lozza played ' + moveText + '. Your move.');
          } catch {
            setNotice('Lozza returned a move that could not be applied. Start a new game and retry.');
          }
        }
      }
    };
    worker.onerror = () => {
      setLozzaReady(false);
      setLozzaMessage('Lozza could not load. Check your connection and refresh.');
    };
    worker.postMessage('uci');
    return () => {
      worker.postMessage('quit');
      worker.terminate();
      lozzaWorkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const selectedReady = playEngine === 'stockfish' ? engineStatus === 'ready' : lozzaReady;
    if (!selectedReady || game.turn() !== 'b' || game.isGameOver() || tab !== 'Play') return;
    if (lastEngineFenRef.current === fen) return;
    lastEngineFenRef.current = fen;
    if (game.history().length <= 3) {
      const openingMove = pickOpeningMove(game, movesRef.current);
      if (openingMove) {
        const next = new Chess(fen);
        try {
          const played = next.move({ from: openingMove.slice(0, 2) as Square, to: openingMove.slice(2, 4) as Square, promotion: openingMove[4] || 'q' });
          const bookIndex = movesRef.current.length;
          bookMoveIndicesRef.current.add(bookIndex);
          enqueueMoveStrength({ bookMove: true, index: bookIndex, beforeFen: fen, afterFen: next.fen(), from: played.from, to: played.to, color: played.color, san: played.san, moveNumber: played.moveNumber });
          const updatedMoves = [...movesRef.current, played.san];
          movesRef.current = updatedMoves; setMoves(updatedMoves); setPgnCopied(false);
          setFen(next.fen()); setNotice('Opening variety: ' + played.san + '. Your move.');
          return;
        } catch { /* Fall through to the selected engine search. */ }
      }
    }
    pendingRef.current = { kind: 'play', fen, engine: playEngine };    if (playEngine === 'stockfish') {
      workerRef.current?.postMessage('setoption name Skill Level value ' + skill);
      workerRef.current?.postMessage('position fen ' + fen);
      workerRef.current?.postMessage('go movetime 5000');
      setNotice('Stockfish is thinking (up to 5 seconds)…');
    } else {
      lozzaWorkerRef.current?.postMessage('position fen ' + fen);
      lozzaWorkerRef.current?.postMessage('go movetime 1800');
      setNotice('Lozza NNUE is thinking (up to 1.8 seconds)…');
    }
  }, [fen, engineStatus, tab, skill, game, playEngine, lozzaReady]);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const installedHandler = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installedHandler);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  function startCommentarySearch() {
    const worker = commentaryWorkerRef.current;
    if (!worker || !commentaryReadyRef.current || pendingCommentaryRef.current) return;
    const pending = commentaryQueueRef.current.shift();
    if (!pending) return;
    pendingCommentaryRef.current = pending;
    commentaryReadRef.current = { depth: 0, scoreCp: null, mate: null, pv: [] };
    worker.postMessage('stop');
    worker.postMessage('position fen ' + pending.afterFen);
    worker.postMessage('go movetime 1400');
  }

  function queueDeepCommentary(beforeFen: string, afterFen: string, move: string, side: 'White' | 'Black') {
    const id = ++playCommentaryIdRef.current;
    setPlayCommentary(previous => [...previous.slice(-15), { id, side, move, mood: 'Analysing', emoji: '🔎', message: 'Stockfish is analysing the resulting position, candidate continuations and evaluation…' }]);
    commentaryQueueRef.current.push({ id, beforeFen, afterFen, move, side });
    startCommentarySearch();
  }

  function saveCurrentGame(finalPosition: Chess = game) {
    if (!movesRef.current.length || gameSavedRef.current) return;
    const record = new Chess();
    try { for (const san of movesRef.current) record.move(san); } catch { return; }
    record.header('Event', 'Play vs Engine Arena');
    record.header('White', 'Player');
    record.header('Black', playEngine === 'stockfish' ? 'Stockfish 19' : 'Lozza NNUE');
    const result = finalPosition.isCheckmate() ? (finalPosition.turn() === 'w' ? '0-1' : '1-0') : finalPosition.isDraw() ? '1/2-1/2' : '*';
    record.header('Result', result);
    const saved: SavedGame = { id: Date.now(), date: new Date().toISOString(), engine: playEngine === 'stockfish' ? 'Stockfish 19' : 'Lozza NNUE', pgn: record.pgn(), result, moveCount: movesRef.current.length };
    setGameHistory(previous => { const next = [saved, ...previous].slice(0, 50); localStorage.setItem('engine-arena-play-history-v1', JSON.stringify(next)); return next; });
    gameSavedRef.current = true;
  }

  function startReviewNext() {
    const job = reviewQueueRef.current.shift();
    if (!job) { setReviewBusy(false); return; }
    pendingRef.current = { kind: 'review', ...job };
    workerRef.current?.postMessage('position fen ' + job.fen);
    workerRef.current?.postMessage('go movetime 1800');
  }

  function reviewGame(saved: SavedGame) {
    setReviewPgn(saved.pgn);
    setReviewPly(0);
    setReviewAnalysisText('Choose a move on the board, then analyse that position.');
    if (engineStatus !== 'ready') { setNotice('Stockfish is still loading. Try the review again shortly.'); return; }
    if (pendingRef.current) { setNotice('The engine is busy. Wait for the current search to finish.'); return; }
    try {
      const parsed = new Chess();
      parsed.loadPgn(saved.pgn);
      const jobs = parsed.history({ verbose: true }).filter(move => move.color === 'w').map(move => ({ fen: move.before, played: move.san, moveNumber: move.moveNumber }));
      if (!jobs.length) { setNotice('This game has no player moves to review yet.'); return; }
      workerRef.current?.postMessage('stop');
      reviewQueueRef.current = jobs;
      setReviewResults([]);
      setReviewingGameId(saved.id);
      setReviewBusy(true);
      startReviewNext();
    } catch { setNotice('Could not load this saved game for review.'); }
  }

  function analyseReviewPosition() {
    if (engineStatus !== 'ready') { setReviewAnalysisText('Stockfish is still loading.'); return; }
    if (pendingRef.current) { setReviewAnalysisText('Stockfish is busy. Wait for the current search to finish.'); return; }
    setReviewAnalysisBusy(true);
    setReviewAnalysisText('Stockfish is analysing this position…');
    pendingRef.current = { kind: 'review-position', fen: reviewBoardGame.fen() };
    workerRef.current?.postMessage('position fen ' + reviewBoardGame.fen());
    workerRef.current?.postMessage('go movetime 1800');
  }

  function startNewGame() {
    saveCurrentGame(game);
    gameSavedRef.current = false;
    workerRef.current?.postMessage('stop');
    lozzaWorkerRef.current?.postMessage('stop');
    pendingRef.current = null;
    pendingCommentaryRef.current = null;
    commentaryQueueRef.current = [];
    commentaryWorkerRef.current?.postMessage('stop');
    strengthWorkerRef.current?.postMessage('stop');
    strengthQueueRef.current = [];
    strengthCurrentRef.current = null;
    bookMoveIndicesRef.current.clear();
    setMoveStrengths([]);
    setStrengthProgress({ done: 0, total: 0 });
    setStrengthBusy(false);
    lastEngineFenRef.current = '';
    setFen(START_FEN);
    movesRef.current = [];
    setMoves([]);
    setPgnCopied(false);
    setPlayCommentary([]);
    playEvaluationRef.current = 0;
    setSelectedSquare(null);
    setNotice('New game started. You play White; Stockfish plays Black.');
  }

  function clickSquare(square: Square) {
    if (game.turn() !== 'w' || game.isGameOver()) return;
    const piece = game.get(square);
    if (selectedSquare) {
      try {
        const next = new Chess(fen);
        const move = next.move({ from: selectedSquare, to: square, promotion: 'q' });
        if (move) {
          queueDeepCommentary(fen, next.fen(), move.san, 'White');
          enqueueMoveStrength({ bookMove: isOpeningBookMove(game, move.san, movesRef.current), index: movesRef.current.length, beforeFen: fen, afterFen: next.fen(), from: move.from, to: move.to, color: move.color, san: move.san, moveNumber: move.moveNumber });
          workerRef.current?.postMessage('stop');
          lozzaWorkerRef.current?.postMessage('stop');
          pendingRef.current = null;
          const updatedMoves = [...movesRef.current, move.san];
          movesRef.current = updatedMoves;
          setMoves(updatedMoves);
          setPgnCopied(false);
          setFen(next.fen());
          setSelectedSquare(null);
          if (next.isGameOver()) saveCurrentGame(next);
          setNotice('You played ' + move.san + '.');
          return;
        }
      } catch { /* An illegal destination can become a new selection. */ }
    }
    setSelectedSquare(piece?.color === 'w' ? square : null);
  }

  function requestCoachHint() {
    if (engineStatus !== 'ready') { coachQuestionPendingRef.current = false; setNotice('Stockfish is still loading. Try again shortly.'); return; }
    if (pendingRef.current) { coachQuestionPendingRef.current = false; setNotice('The engine is busy. Wait for the current search or move to finish.'); return; }
    if (game.isGameOver()) { coachQuestionPendingRef.current = false; setNotice('The game is over. Start a new game to request a hint.'); return; }
    if (game.turn() !== 'w') { coachQuestionPendingRef.current = false; setNotice('Wait until it is your turn to request a coach hint.'); return; }
    setCoachHint(null);
    setCoachBusy(true);
    hintReadRef.current = { depth: 0, scoreCp: null, mate: null, pv: [] };
    pendingRef.current = { kind: 'hint', fen: game.fen() };
    workerRef.current?.postMessage('position fen ' + game.fen());
    workerRef.current?.postMessage('go movetime 2200');
  }

  function askCoach() {
    const question = coachQuestion.trim();
    if (!question) return;
    setCoachMessages(previous => [...previous, { role: 'you', text: question }]);
    setCoachQuestion('');
    if (/best move|hint|what should i play|which move|recommend|suggest a move/i.test(question)) {
      coachQuestionPendingRef.current = true;
      requestCoachHint();
      return;
    }
    const latest = [...playCommentary].reverse().find(entry => entry.side === 'White');
    let answer = '';
    if (/why|explain|last move|my move/i.test(question)) {
      answer = latest ? latest.move + ' · ' + latest.emoji + ' ' + latest.mood : 'Play a move first to see its move-and-mood label.';
    } else if (/winning|better|advantage|evaluation|who is better/i.test(question)) {
      answer = evaluationMate !== null ? (evaluationMate > 0 ? 'The current engine evaluation indicates a forced mate for White.' : 'The current engine evaluation indicates a forced mate for Black.') : 'Current evaluation: ' + (evaluationCp >= 0 ? 'White +' : 'Black +') + Math.abs(evaluationCp / 100).toFixed(2) + ' pawns. This is Stockfish’s assessment, not a guaranteed result.';
    } else if (/threat|plan|position|strategy|idea/i.test(question)) {
      answer = latest ? latest.move + ' · ' + latest.emoji + ' ' + latest.mood : 'Play a move first to see its move-and-mood label.';
    } else {
      answer = 'I can assess who is better, explain your latest move, or calculate a strong move for the current position. Try asking one of those questions.';
    }
    setCoachMessages(previous => [...previous, { role: 'coach', text: answer }]);
    if (coachVoice && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(answer));
    }
  }

  function analysePosition() {
    if (engineStatus !== 'ready') {
      updateAnalysisResult('Stockfish is still loading. Try again in a moment.');
      return;
    }
    try {
      const position = new Chess();
      position.load(analysisFen.trim());
      workerRef.current?.postMessage('stop');
      pendingRef.current = { kind: 'analysis', fen: position.fen() };
      setAnalysisBusy(true);
      updateAnalysisResult('Searching…');
      workerRef.current?.postMessage('position fen ' + position.fen());
      workerRef.current?.postMessage('go movetime 10000');
    } catch {
      updateAnalysisResult('That FEN is invalid. Check the position text and try again.');
      setAnalysisBusy(false);
    }
  }

  async function copyPlayPgn() {
    const record = new Chess();
    for (const san of movesRef.current) record.move(san);
    record.header('Event', 'Play vs Stockfish');
    record.header('White', 'Player');
    record.header('Black', playEngine === 'stockfish' ? 'Stockfish 19' : 'Lozza NNUE');
    const result = game.isCheckmate() ? (game.turn() === 'w' ? '0-1' : '1-0') : game.isDraw() ? '1/2-1/2' : '*';
    record.header('Result', result);
    const pgn = record.pgn();
    try {
      await navigator.clipboard.writeText(pgn);
      setPgnCopied(true);
      setNotice('Full game PGN copied to clipboard.');
    } catch {
      const field = document.createElement('textarea');
      field.value = pgn;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand('copy');
      field.remove();
      setPgnCopied(copied);
      setNotice(copied ? 'Full game PGN copied to clipboard.' : 'Clipboard blocked. Please copy the moves shown above.');
    }
  }

  async function install() {
    if (installPrompt) {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
    } else {
      setNotice(installed ? 'Engine Arena is already installed.' : 'On Android Chrome, open the browser menu and choose Install app or Add to Home screen.');
    }
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">♞</div><div><b>ENGINE ARENA</b><small>CHESS LABORATORY</small></div></div>
        <div className="side-label">WORKSPACE</div>
        {[
          { name: 'Home' as Tab, icon: Home },
          { name: 'Engines' as Tab, icon: BookOpen },
          { name: 'Play' as Tab, icon: Swords },
          { name: 'Coach' as Tab, icon: GraduationCap },
          { name: 'Analysis' as Tab, icon: Activity },
          { name: 'Engine Arena' as Tab, icon: Trophy },
          { name: 'Puzzles' as Tab, icon: Puzzle },
          { name: 'Profile' as Tab, icon: UserRound },
        ].map(item => <button key={item.name} className={'nav-item ' + (tab === item.name ? 'active' : '')} onClick={() => setTab(item.name)}><item.icon size={18} />{item.name}</button>)}
        <div className="sidebar-bottom"><span className="online-dot" /> Local Stockfish engine <span>v0.2</span></div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">♞ ENGINE ARENA</div>
          <div className="breadcrumb">Workspace <span>/</span> {tab}</div>
          <div className="top-actions"><button className="icon-btn" onClick={install} title="Install app"><Download size={17} /></button><div className="avatar">EA</div></div>
        </header>
        <div className="content">
          {tab === 'Home' && <>
            <section className="hero">
              <div>
                <div className="eyebrow"><span className="pulse" /> YOUR PERSONAL CHESS ENGINE HUB</div>
                <h1>One board.<br /><em>Many minds.</em></h1>
                <p>Play against engines, train your chess skills, explore openings, solve puzzles and analyse your games — all in one place.</p>
                <div className="hero-actions"><button className="primary" onClick={() => setTab('Play')}><Play size={16} fill="currentColor" /> Play Stockfish</button><button className="secondary" onClick={() => setTab('Coach')}><GraduationCap size={16} /> Start learning</button></div>
              </div>
              <div className="hero-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-knight">♞</div><div className="art-tag tag-top"><Cpu size={14} /> STOCKFISH 19 WASM</div><div className="art-tag tag-bottom">FULL NNUE • DEEP SEARCH</div></div>
            </section>
            <section className="home-dashboard">
              <div className="section-heading"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>Explore Engine Arena</h2><p>Choose what you want to do. Every feature has its own space.</p></div></div>
              <div className="home-feature-grid">
                <article className="home-feature-card"><span className="home-feature-icon"><Swords size={21}/></span><div><h3>Play vs Stockfish</h3><p>Play a full game, choose your strength and get move-by-move feedback.</p></div><button onClick={()=>setTab('Play')}>Open Play <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Trophy size={21}/></span><div><h3>Engine Arena</h3><p>Set up engine battles and compare different chess engines.</p></div><button onClick={()=>setTab('Engine Arena')}>Open Arena <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><GraduationCap size={21}/></span><div><h3>Chess Coach</h3><p>Ask for move hints, study positions and review your saved games.</p></div><button onClick={()=>setTab('Coach')}>Meet Coach <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon">♜</span><div><h3>Opening Trainer</h3><p>Study 18 openings with model lines, move explanations and a live board.</p></div><button onClick={()=>setTab('Coach')}>Study openings <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Target size={21}/></span><div><h3>Endgames</h3><p>Learn king-and-pawn endings, rook endings, opposition and more.</p></div><button onClick={()=>setTab('Coach')}>Train endgames <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Lightbulb size={21}/></span><div><h3>Tactics</h3><p>Practise forks, pins, skewers, discovered attacks and combinations.</p></div><button onClick={()=>setTab('Coach')}>Train tactics <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><BookOpen size={21}/></span><div><h3>Middlegames & Setups</h3><p>Explore pawn structures, positional plans, Stonewall and solid systems.</p></div><button onClick={()=>setTab('Coach')}>Study strategy <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Activity size={21}/></span><div><h3>Position Analysis</h3><p>Paste a FEN and let Stockfish evaluate the position.</p></div><button onClick={()=>setTab('Analysis')}>Analyse <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Puzzle size={21}/></span><div><h3>Puzzle Hub</h3><p>Solve chess puzzles and build your tactical pattern recognition.</p></div><button onClick={()=>setTab('Puzzles')}>Solve puzzles <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><Cpu size={21}/></span><div><h3>Engine Library</h3><p>See the engines integrated in Engine Arena and what each one offers.</p></div><button onClick={()=>setTab('Engines')}>Browse engines <span>→</span></button></article>
                <article className="home-feature-card"><span className="home-feature-icon"><UserRound size={21}/></span><div><h3>Player Profile</h3><p>Open your profile and personal chess activity.</p></div><button onClick={()=>setTab('Profile')}>Open profile <span>→</span></button></article>
              </div>
            </section>
          </>}

          {tab === 'Engines' && <section className="section">
            <div className="section-heading"><div><div className="eyebrow">THE COLLECTION</div><h2>Engine library <span className="count">{engineNames.length}</span></h2><p>Stockfish, Leela, Arena Classic, Lozza, Berserk, PlentyChess and Stormphrax are available in the local engine arena.</p></div><div className="searchbox"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search engines…" /></div></div>
            <div className="engine-grid">{filteredEngines.map(engine => <article className="engine-card" key={engine.name}><div className="engine-card-top"><div className="engine-icon">{engine.name === 'Stockfish' ? '♟' : '♞'}</div><span className={'status ' + (engine.status === 'Integrated' ? 'ready' : 'planned')}>{engine.status === 'Integrated' ? '● Integrated' : '○ Planned'}</span></div><h3>{engine.name}</h3><div className="maker">{engine.maker} · {engine.style}</div><p>{engine.description}</p><div className="card-foot"><span>{engine.name === 'Leela Chess Zero' ? 'On-device ONNX' : engine.status === 'Integrated' ? 'On-device WASM' : 'Not bundled'}</span><button onClick={() => { if (engine.name === 'Stockfish' || engine.name === 'Lozza NNUE') setTab('Play'); else if (engine.status === 'Integrated') setTab('Engine Arena'); else setNotice(engine.name + ' is not integrated yet.'); }}>{engine.status === 'Integrated' ? 'Play now ↗' : 'Details'}</button></div></article>)}</div>
          </section>}

          {tab === 'Engines' && <section className="section">
            <div className="section-heading"><div><div className="eyebrow">THE COLLECTION</div><h2>Engine library <span className="count">{engineNames.length}</span></h2><p>Stockfish, Leela, Arena Classic, Lozza, Berserk, PlentyChess and Stormphrax are available in the local engine arena.</p></div><div className="searchbox"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search engines…" /></div></div>
            <div className="engine-grid">{filteredEngines.map(engine => <article className="engine-card" key={engine.name}><div className="engine-card-top"><div className="engine-icon">{engine.name === 'Stockfish' ? '♟' : '♞'}</div><span className={'status ' + (engine.status === 'Integrated' ? 'ready' : 'planned')}>{engine.status === 'Integrated' ? '● Integrated' : '○ Planned'}</span></div><h3>{engine.name}</h3><div className="maker">{engine.maker} · {engine.style}</div><p>{engine.description}</p><div className="card-foot"><span>{engine.name === 'Leela Chess Zero' ? 'On-device ONNX' : engine.status === 'Integrated' ? 'On-device WASM' : 'Not bundled'}</span><button onClick={() => { if (engine.name === 'Stockfish' || engine.name === 'Lozza NNUE') setTab('Play'); else if (engine.status === 'Integrated') setTab('Engine Arena'); else setNotice(engine.name + ' is not integrated yet.'); }}>{engine.status === 'Integrated' ? 'Play now ↗' : 'Details'}</button></div></article>)}</div>
          </section>}

          {tab === 'Play' && <section className="section">
            <div className="section-heading"><div><div className="eyebrow">PLAY A GAME</div><h2>You vs Engine</h2><p>You play White. Your selected engine responds automatically as Black.</p></div><span className={'status ' + ((playEngine === 'stockfish' ? engineStatus === 'ready' : lozzaReady) ? 'ready' : 'planned')}>{(playEngine === 'stockfish' ? engineStatus === 'ready' : lozzaReady) ? '● Engine ready' : '○ Loading engine'}</span></div>
            <div className="play-layout">
              <div className="board-wrap">
                
                <div className="board" role="group" aria-label="Chess board">{board.map((row, rowIndex) => row.map((piece, colIndex) => {
                  const square = ('abcdefgh'[colIndex] + (8 - rowIndex)) as Square;
                  const isPicked = selectedSquare === square;
                  const isTarget = legalTargets.has(square);
                  const strength = showMoveStrength ? moveStrengths.find(item => item.index === moves.length - 1 && item.to === square && item.color === piece?.color) : undefined;
                  return <button key={square} aria-label={square + (piece ? ' ' + piece.color + ' ' + piece.type : '')} className={'square ' + ((rowIndex + colIndex) % 2 === 0 ? 'light' : 'dark') + (isPicked ? ' picked' : '') + (isTarget ? ' legal' : '')} onClick={() => clickSquare(square)}>{strength && piece ? <span className={'move-strength-badge grade-' + strength.grade.toLowerCase().replace(' ', '-')} title={strength.grade + ' · ' + strength.loss + ' cp loss'}>{strength.symbol}</span> : null}{piece ? <span className={piece.color === 'w' ? 'piece-white' : 'piece-black'}>{pieceGlyph[piece.color + piece.type]}</span> : ''}{isTarget && !piece ? <span className="move-dot" /> : null}</button>;
                }))}</div>
                
                <div className="evaluation-panel" aria-label="Stockfish evaluation">
                  <div className="evaluation-track"><div className="evaluation-black" /><div className="evaluation-white" style={{ width: (evaluationMate !== null ? (evaluationMate > 0 ? 100 : 0) : 100 / (1 + Math.exp(-evaluationCp / 400))) + '%' }} /></div>
                  <div className="evaluation-caption"><b>Evaluation</b><span>{evaluationMate !== null ? (evaluationMate > 0 ? 'White' : 'Black') + ' mates in ' + Math.abs(evaluationMate) : (evaluationCp >= 0 ? '+' : '') + (evaluationCp / 100).toFixed(2)}</span></div>
                </div>
                <div className="board-controls"><button className="secondary" onClick={startNewGame}>New game</button><button className={"strength-toggle " + (showMoveStrength ? "active" : "")} onClick={toggleMoveStrength}>{showMoveStrength ? "Hide move strengths" : "Show each move strength"}</button><button className="coach-hint-button" disabled={coachBusy || engineStatus !== 'ready' || game.turn() !== 'w' || game.isGameOver()} onClick={requestCoachHint}><Lightbulb size={15} /> {coachBusy ? 'Thinking…' : 'Coach hint'}</button><span>{game.isCheckmate() ? 'Checkmate' : game.isDraw() ? 'Draw' : game.isCheck() ? 'Check!' : game.turn() === 'w' ? 'Your turn · White' : 'Stockfish to move'}</span></div>
                {coachHint && <div className="coach-hint-card"><div><b>♟ Coach hint · {coachHint.move}</b><button className="text-button" onClick={() => setCoachHint(null)}>Dismiss</button></div><p>{coachHint.message}</p></div>}
                {showMoveStrength && <div className="move-strength-panel"><div className="strength-heading"><b>MOVE STRENGTH</b><span>{strengthBusy ? "Analysing " + strengthProgress.done + "/" + strengthProgress.total : moveStrengths.length ? "Analysis complete" : "Waiting for moves"}</span></div><div className="strength-legend"><span>📖 Book</span><span>★ Best</span><span>‼ Brilliant</span><span>! Great</span><span>👍 Excellent</span><span>✓ Good</span><span>?! Inaccuracy</span><span>? Mistake</span><span>?? Blunder</span></div></div>}<div className="move-list"><b>Moves</b><div>{moves.length ? moves.map((move, index) => { const grade = showMoveStrength ? moveStrengths.find(item => item.index === index) : undefined; return <span key={index}>{index % 2 === 0 ? Math.floor(index / 2) + 1 + '. ' : ''}{move}{grade ? <b className={'move-list-grade grade-' + grade.grade.toLowerCase().replace(' ', '-')} title={grade.grade}>{' ' + grade.symbol}</b> : null}{' '}</span>; }) : 'No moves yet'}</div></div>
                <div className="row-actions"><button className="secondary" onClick={copyPlayPgn} disabled={moves.length === 0}>{pgnCopied ? 'PGN copied ✓' : 'Copy PGN'}</button></div>
              </div>
              <div className="engine-panel">
                
                <div className="eyebrow">CHOOSE YOUR ENGINE</div><label htmlFor="play-engine">Opponent</label><select id="play-engine" value={playEngine} onChange={event => { workerRef.current?.postMessage('stop'); lozzaWorkerRef.current?.postMessage('stop'); pendingRef.current = null; lastEngineFenRef.current = ''; setPlayEngine(event.target.value as 'stockfish' | 'lozza'); }}><option value="stockfish">Stockfish 19 Lite · Compact NNUE</option><option value="lozza">Lozza NNUE · Lightweight</option></select><div className="selected-engine"><div className="engine-icon large">{playEngine === 'stockfish' ? '♟' : '♞'}</div><div><h3>{playEngine === 'stockfish' ? 'Stockfish 19' : 'Lozza NNUE'}</h3><span className={'status ' + ((playEngine === 'stockfish' ? engineStatus === 'ready' : lozzaReady) ? 'ready' : 'planned')}>{(playEngine === 'stockfish' ? engineStatus === 'ready' : lozzaReady) ? 'Ready' : 'Loading…'}</span></div></div>
                <p>{playEngine === 'stockfish' ? engineMessage : lozzaMessage}</p>
                {playEngine === 'stockfish' && <><label htmlFor="skill">Playing strength · {skill}/20</label><input id="skill" className="skill-slider" type="range" min="1" max="20" value={skill} onChange={event => setSkill(Number(event.target.value))} /></>}
                <div className="notice">{notice}</div>
                <button className="primary full" disabled={playEngine === 'stockfish' ? engineStatus !== 'ready' : !lozzaReady} onClick={startNewGame}><Play size={16} /> New game</button>
                <small className="muted">Stockfish uses up to 5 seconds per move. Lozza NNUE uses a lighter 1.8-second search to stay responsive on phones. Analysis remains powered by Stockfish.</small>
              </div>
            </div>
          </section>}

          {tab === 'Coach' && <section className="section coach-section">
            <div className="section-heading"><div><div className="eyebrow">YOUR PERSONAL CHESS TRAINER</div><h2>Stockfish Coach</h2><p>Ask about your latest move, check the evaluation, or request a calculated move hint. The engine runs locally on your device.</p></div><span className={'status ' + (engineStatus === 'ready' ? 'ready' : 'planned')}>{engineStatus === 'ready' ? '● Stockfish ready' : '○ Loading engine'}</span></div>
            <div className="coach-grid">
              <div className="coach-chat-card">
                <div className="coach-profile"><div className="coach-avatar">♞</div><div><b>Stockfish Coach</b><small>Engine-powered study assistant</small></div><button className="voice-toggle" onClick={() => setCoachVoice(value => !value)} title={coachVoice ? 'Turn voice off' : 'Turn voice on'}>{coachVoice ? <Volume2 size={17} /> : <VolumeX size={17} />}</button></div>
                <div className="coach-messages" aria-live="polite">{coachMessages.map((message, index) => <div className={'coach-message ' + message.role} key={index}><b>{message.role === 'you' ? 'You' : 'Coach'}</b><p>{message.text}</p></div>)}</div>
                <div className="coach-prompts"><button onClick={() => setCoachQuestion('Why was my last move good or bad?')}>Explain my last move</button><button onClick={() => setCoachQuestion('Who is better in the current position?')}>Who is better?</button><button onClick={() => setCoachQuestion('Find the best move for me.')}>Find a move</button></div>
                <form className="coach-input-row" onSubmit={event => { event.preventDefault(); askCoach(); }}><input value={coachQuestion} onChange={event => setCoachQuestion(event.target.value)} placeholder="Ask about your chess position…" /><button className="primary" type="submit" disabled={!coachQuestion.trim() || coachBusy}>Ask</button></form>
              </div>
              <aside className="coach-tools-card"><div className="eyebrow">ENGINE TOOLS</div><h3>Learn from the position</h3><p>Coach hints use Stockfish’s strongest calculated move. Explanations describe the resulting position rather than revealing a full continuation.</p><button className="primary full" onClick={() => { setTab('Play'); requestCoachHint(); }} disabled={engineStatus !== 'ready' || coachBusy || game.turn() !== 'w' || game.isGameOver()}><Lightbulb size={16} /> Calculate a move hint</button><button className="secondary full" onClick={() => { setAnalysisFen(game.fen()); setTab('Analysis'); }}>Study current position</button><div className="coach-disclaimer">Stockfish is a chess engine, not a human-like language model. This coach uses engine results and guided explanations; open-ended AI conversation is not connected yet.</div></aside>
            </div>
            <OpeningTrainer />
            <ChessPhaseTrainer />
            <section className="learn-mistakes-card">
              <div className="eyebrow">GAME IMPROVEMENT</div><h3>Learn from your mistakes</h3>
              <p>Every game you finish or leave when starting a new one is saved on this device. Stockfish checks each of your moves against its top choice and adds a note.</p>
              {gameHistory.length ? <div className="saved-games-list">{gameHistory.map(saved => <article className="saved-game-row" key={saved.id}><div><b>{saved.engine} · {saved.result}</b><small>{new Date(saved.date).toLocaleString()} · {Math.ceil(saved.moveCount / 2)} moves</small></div><button className="secondary" disabled={reviewBusy || engineStatus !== 'ready'} onClick={() => reviewGame(saved)}>{reviewBusy && reviewingGameId === saved.id ? 'Reviewing…' : 'Analyse game'}</button></article>)}</div> : <div className="engine-chat-empty">No saved games yet. Play a game against Stockfish or Lozza, then return here.</div>}
              {reviewPgn && <div className="review-board-section">
                <div className="review-board-heading"><div><h4>Game board</h4><p>Step through the saved game and analyse any position with Stockfish.</p></div><span>{reviewBoardGame.turn() === 'w' ? 'White to move' : 'Black to move'}</span></div>
                <div className="review-board-wrap"><div className="board review-board" role="group" aria-label="Saved game analysis board">{reviewBoardGame.board().map((row, rowIndex) => row.map((piece, colIndex) => {
                  const square = ('abcdefgh'[colIndex] + (8 - rowIndex)) as Square;
                  return <div key={square} className={'square ' + ((rowIndex + colIndex) % 2 === 0 ? 'light' : 'dark')} aria-label={square}>{piece ? <span className={piece.color === 'w' ? 'piece-white' : 'piece-black'}>{pieceGlyph[piece.color + piece.type]}</span> : null}</div>;
                }))}</div>
                  <div className="review-board-controls"><button className="secondary" disabled={reviewPly <= 0 || reviewAnalysisBusy} onClick={() => setReviewPly(value => Math.max(0, value - 1))}>← Previous</button><span>Position {reviewPly} / {reviewHistoryLength}</span><button className="secondary" disabled={reviewPly >= reviewHistoryLength || reviewAnalysisBusy} onClick={() => setReviewPly(value => Math.min(reviewHistoryLength, value + 1))}>Next →</button></div>
                  <button className="primary full" disabled={reviewAnalysisBusy || engineStatus !== 'ready'} onClick={analyseReviewPosition}>{reviewAnalysisBusy ? 'Stockfish analysing…' : 'Analyse this position with Stockfish'}</button>
                  <div className="notice review-analysis-result" role="status">{reviewAnalysisText}</div>
                </div>
              </div>}
              {reviewResults.length > 0 && <div className="review-results"><h4>Stockfish review</h4>{reviewResults.map((item,index) => <article key={index} className="review-move"><b>{item.moveNumber}. {item.played}</b><span>Best: {item.best}</span><p>{item.note}</p></article>)}</div>}
              {reviewBusy && <p className="muted">Analysing your moves one by one… {reviewResults.length} reviewed.</p>}
            </section>
          </section>}

          {tab === 'Analysis' && <section className="section"><div className="eyebrow">POSITION STUDY</div><h2>Stockfish analysis</h2><p className="intro">Paste a FEN position and run a local Stockfish search. Use this for study and finished-game review.</p><div className="analysis-box"><label htmlFor="fen">FEN position</label><textarea id="fen" value={analysisFen} onChange={event => setAnalysisFen(event.target.value)} rows={3} /><div className="row-actions"><button className="secondary" onClick={() => setAnalysisFen(START_FEN)}>Starting position</button><button className="primary" disabled={engineStatus !== 'ready' || analysisBusy} onClick={analysePosition}>{analysisBusy ? 'Analysing…' : 'Analyse position'}</button></div><div className="notice" role="status">{analysisResult}</div><small className="muted">{engineStatus === 'ready' ? 'Stockfish is ready.' : engineMessage}</small></div></section>}

          {tab === 'Engine Arena' && <EngineArena />}

          {tab === 'Puzzles' && <PuzzleHub />}

          {tab === 'Profile' && <ProfileHub />}

          <footer><span>ENGINE ARENA <i>v0.2</i></span><span>Stockfish 19 Lite · GPL-3.0-or-later · Runs in your browser</span></footer>
        </div>
      </main>
      <div className="toast" role="status">{notice}</div>
    </div>
  );
}
export default App;
