import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { explainPosition, type DeepEngineRead } from '../engine/position-commentary';
import { pickOpeningMove } from '../engine/opening-book';

type EngineChoice = 'stockfish' | 'classic' | 'leela' | 'lozza' | 'berserk' | 'plentychess' | 'stormphrax';
type MoveGrade = 'Brilliant' | 'Best' | 'Great' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';
type MoveStrength = { index: number; from: Square; to: Square; color: 'w' | 'b'; san: string; grade: MoveGrade; symbol: string; loss: number };
type StrengthJob = { index: number; beforeFen: string; afterFen: string; from: Square; to: Square; color: 'w' | 'b'; san: string };
const LC0_MODEL_URL = 'https://pub-0cf3a9ac59314aa1ac3e67a690fc3db5.r2.dev/tiny-gyal.onnx.bin';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const glyphs: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};

export default function EngineArena() {
  const [fen, setFen] = useState(START_FEN);
  const [moves, setMoves] = useState<string[]>([]);
  const movesRef = useRef<string[]>([]);
  const [whiteEngine, setWhiteEngine] = useState<EngineChoice>('stockfish');
  const [blackEngine, setBlackEngine] = useState<EngineChoice>('classic');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Choose two engines, then start a match.');
  const [stockfishReady, setStockfishReady] = useState(false);
  const [classicReady, setClassicReady] = useState(false);
  const [leelaReady, setLeelaReady] = useState(false);
  const [lozzaReady, setLozzaReady] = useState(false);
  const [extraWhiteReady, setExtraWhiteReady] = useState(false);
  const [extraBlackReady, setExtraBlackReady] = useState(false);
  const [leelaStatus, setLeelaStatus] = useState('Not loaded yet');
  const [leelaProgress, setLeelaProgress] = useState(0);
  const [leelaBusy, setLeelaBusy] = useState(false);
  const [evaluationCp, setEvaluationCp] = useState(0);
  const [evaluationMate, setEvaluationMate] = useState<number | null>(null);
  const [hasStockfishEvaluation, setHasStockfishEvaluation] = useState(false);
  const [pgnCopied, setPgnCopied] = useState(false);
  const [showMoveStrength, setShowMoveStrength] = useState(false);
  const [moveStrengths, setMoveStrengths] = useState<MoveStrength[]>([]);
  const [strengthBusy, setStrengthBusy] = useState(false);
  const [strengthProgress, setStrengthProgress] = useState({ done: 0, total: 0 });
  const [commentary, setCommentary] = useState<Array<{ id: number; side: 'White' | 'Black'; move: string; mood: string; emoji: string; message: string }>>([]);
  const evaluationCpRef = useRef(0);
  const commentaryIdRef = useRef(0);
  const commentaryWorkerRef = useRef<Worker | null>(null);
  const commentaryReadyRef = useRef(false);
  const pendingCommentaryRef = useRef<{ id: number; beforeFen: string; afterFen: string; move: string; side: 'White' | 'Black' } | null>(null);
  const commentaryQueueRef = useRef<Array<{ id: number; beforeFen: string; afterFen: string; move: string; side: 'White' | 'Black' }>>([]);
  const commentaryReadRef = useRef<DeepEngineRead>({ depth: 0, scoreCp: null, mate: null, pv: [] });
  const stockfishRef = useRef<Worker | null>(null);
  const classicRef = useRef<Worker | null>(null);
  const leelaRef = useRef<Worker | null>(null);
  const lozzaRef = useRef<Worker | null>(null);
  const extraWhiteRef = useRef<Worker | null>(null);
  const extraBlackRef = useRef<Worker | null>(null);
  const leelaInitStartedRef = useRef(false);
  const leelaBusyRef = useRef(false);
  const fenHistoryRef = useRef<string[]>([START_FEN]);
  const pendingRef = useRef(false);
  const strengthWorkerRef = useRef<Worker | null>(null);
  const strengthReadyRef = useRef(false);
  const strengthQueueRef = useRef<StrengthJob[]>([]);
  const strengthCurrentRef = useRef<StrengthJob | null>(null);
  const strengthPhaseRef = useRef<'before' | 'after'>('before');
  const strengthBeforeCpRef = useRef<number | null>(null);
  const strengthLatestCpRef = useRef<number | null>(null);
  const showMoveStrengthRef = useRef(false);
  showMoveStrengthRef.current = showMoveStrength;
  const matchIdRef = useRef(0);
  const fenRef = useRef(fen);
  const runningRef = useRef(running);
  fenRef.current = fen;
  runningRef.current = running;

  const game = useMemo(() => {
    const current = new Chess();
    current.load(fen);
    return current;
  }, [fen]);

  function startStrengthJob() {
    if (!strengthReadyRef.current || strengthCurrentRef.current || !strengthQueueRef.current.length) {
      if (!strengthCurrentRef.current && !strengthQueueRef.current.length) setStrengthBusy(false);
      return;
    }
    const job = strengthQueueRef.current.shift()!;
    strengthCurrentRef.current = job;
    strengthPhaseRef.current = 'before';
    strengthBeforeCpRef.current = null;
    strengthLatestCpRef.current = null;
    strengthWorkerRef.current?.postMessage('position fen ' + job.beforeFen);
    strengthWorkerRef.current?.postMessage('go movetime 450');
  }

  function classifyStrength(job: StrengthJob, loss: number): MoveStrength {
    let grade: MoveGrade; let symbol: string;
    if (loss <= 5) { grade = 'Best'; symbol = '★'; }
    else if (loss <= 12) { grade = 'Great'; symbol = '!'; }
    else if (loss <= 25) { grade = 'Excellent'; symbol = '👍'; }
    else if (loss <= 50) { grade = 'Good'; symbol = '✓'; }
    else if (loss <= 90) { grade = 'Inaccuracy'; symbol = '?!'; }
    else if (loss <= 160) { grade = 'Mistake'; symbol = '?'; }
    else { grade = 'Blunder'; symbol = '??'; }
    return { index: job.index, from: job.from, to: job.to, color: job.color, san: job.san, grade, symbol, loss };
  }

  function queueStrength(job: StrengthJob) {
    if (!showMoveStrengthRef.current || strengthQueueRef.current.some(item => item.index === job.index) || strengthCurrentRef.current?.index === job.index) return;
    strengthQueueRef.current.push(job);
    setStrengthProgress(previous => ({ ...previous, total: previous.total + 1 }));
    setStrengthBusy(true);
    startStrengthJob();
  }

  function toggleMoveStrength() {
    if (showMoveStrength) {
      setShowMoveStrength(false);
      strengthQueueRef.current = [];
      strengthCurrentRef.current = null;
      strengthWorkerRef.current?.postMessage('stop');
      setStrengthBusy(false);
      return;
    }
    if (!stockfishReady) { setStatus('Stockfish is still loading. Try again shortly.'); return; }
    setShowMoveStrength(true);
    setMoveStrengths([]);
    setStrengthProgress({ done: 0, total: 0 });
    const replay = new Chess();
    const jobs: StrengthJob[] = [];
    movesRef.current.forEach((san, index) => {
      const beforeFen = replay.fen();
      const move = replay.move(san);
      if (move) jobs.push({ index, beforeFen, afterFen: replay.fen(), from: move.from, to: move.to, color: move.color, san: move.san });
    });
    strengthQueueRef.current = jobs;
    setStrengthProgress({ done: 0, total: jobs.length });
    setStrengthBusy(jobs.length > 0);
    if (jobs.length) startStrengthJob();
  }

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
    const id = ++commentaryIdRef.current;
    setCommentary(previous => [...previous.slice(-11), { id, side, move, mood: 'Analysing', emoji: '🔎', message: 'Stockfish is analysing the resulting position, candidate continuations and evaluation…' }]);
    commentaryQueueRef.current.push({ id, beforeFen, afterFen, move, side });
    startCommentarySearch();
  }

  function applyEngineMove(uci: string, matchId: number) {
    if (!runningRef.current || matchId !== matchIdRef.current) return;
    const current = new Chess(fenRef.current);
    try {
      const played = current.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci[4] || 'q',
      });
      const side: 'White' | 'Black' = played.color === 'w' ? 'White' : 'Black';
      queueDeepCommentary(fenRef.current, current.fen(), played.san, side);
      const strengthJob: StrengthJob = { index: movesRef.current.length, beforeFen: fenRef.current, afterFen: current.fen(), from: played.from, to: played.to, color: played.color, san: played.san };
      queueStrength(strengthJob);
      const nextFen = current.fen();
      fenHistoryRef.current = [...fenHistoryRef.current, nextFen];
      fenRef.current = nextFen;
      setFen(nextFen);
      const updatedMoves = [...movesRef.current, played.san];
      movesRef.current = updatedMoves;
      setMoves(updatedMoves);
      if (current.isCheckmate()) {
        runningRef.current = false;
        setRunning(false);
        setStatus((current.turn() === 'w' ? 'Black' : 'White') + ' wins by checkmate.');
      } else if (current.isDraw()) {
        runningRef.current = false;
        setRunning(false);
        setStatus('The match ended in a draw.');
      } else {
        const nextEngine = current.turn() === 'w' ? whiteEngine : blackEngine;
        const nextName = nextEngine === 'leela' ? 'Leela (Tiny Gyal)' : nextEngine === 'stockfish' ? 'Stockfish 19 Lite' : nextEngine === 'lozza' ? 'Lozza NNUE' : 'Arena Classic';
        setStatus((current.turn() === 'w' ? 'White' : 'Black') + ' to move · ' + nextName + ' is thinking…');
      }
    } catch {
      runningRef.current = false;
      setRunning(false);
      setStatus('An engine returned an invalid move. Reset the match and try again.');
    } finally {
      pendingRef.current = false;
    }
  }

  useEffect(() => {
    const worker = new Worker(new URL('./engine/stockfish-19-lite-single.js', document.baseURI));
    strengthWorkerRef.current = worker;
    worker.onerror = () => { strengthReadyRef.current = false; setStrengthBusy(false); setStatus('Move-strength analysis engine failed to load. Refresh and try again.'); };
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') { worker.postMessage('setoption name Hash value 64'); worker.postMessage('isready'); }
      else if (line === 'readyok') { strengthReadyRef.current = true; startStrengthJob(); }
      else if (line.startsWith('info ')) {
        const cp = line.match(/\\bscore cp (-?\\d+)/)?.[1];
        if (cp) {
          const job = strengthCurrentRef.current;
          const scoreFen = strengthPhaseRef.current === 'before' ? job?.beforeFen : job?.afterFen;
          strengthLatestCpRef.current = Number(cp) * (scoreFen?.split(' ')[1] === 'b' ? -1 : 1);
        }
      } else if (line.startsWith('bestmove ')) {
        const job = strengthCurrentRef.current;
        if (!job) return;
        if (strengthPhaseRef.current === 'before') {
          strengthBeforeCpRef.current = strengthLatestCpRef.current;
          strengthPhaseRef.current = 'after';
          strengthLatestCpRef.current = null;
          worker.postMessage('position fen ' + job.afterFen);
          worker.postMessage('go movetime 450');
        } else {
          const beforeCp = strengthBeforeCpRef.current;
          const afterCp = strengthLatestCpRef.current;
          if (beforeCp !== null && afterCp !== null) {
            const loss = Math.max(0, job.color === 'w' ? beforeCp - afterCp : afterCp - beforeCp);
            const grade = classifyStrength(job, loss);
            setMoveStrengths(previous => [...previous.filter(item => item.index !== job.index), grade].sort((a,b) => a.index-b.index));
          }
          setStrengthProgress(previous => ({ ...previous, done: Math.min(previous.total, previous.done + 1) }));
          strengthCurrentRef.current = null;
          strengthLatestCpRef.current = null;
          startStrengthJob();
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
        setCommentary(previous => previous.map(entry => entry.id === pending.id ? { ...entry, ...insight } : entry));
        startCommentarySearch();
      }
    };
    worker.postMessage('uci');
    return () => { worker.postMessage('quit'); worker.terminate(); commentaryWorkerRef.current = null; };
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL('./engine/stockfish-19-lite-single.js', document.baseURI));
    stockfishRef.current = worker;
    worker.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') {
        worker.postMessage('setoption name Hash value 128');
        worker.postMessage('setoption name UCI_LimitStrength value false');
        worker.postMessage('setoption name Skill Level value 20');
        worker.postMessage('isready');
      } else if (line === 'readyok') {
        setStockfishReady(true);
      } else if (line.startsWith('info ')) {
        const cp = line.match(/\bscore cp (-?\d+)/)?.[1];
        const mate = line.match(/\bscore mate (-?\d+)/)?.[1];
        const perspective = fenRef.current.split(' ')[1] === 'b' ? -1 : 1;
        if (cp) { evaluationCpRef.current = Number(cp) * perspective; setEvaluationCp(Number(cp) * perspective); }
        if (mate) setEvaluationMate(Number(mate) * perspective);
        else if (cp) setEvaluationMate(null);
        if (cp || mate) setHasStockfishEvaluation(true);
      } else if (line.startsWith('bestmove ') && pendingRef.current) {
        const match = line.match(/^bestmove\s+(\S+)/);
        const move = match?.[1];
        if (move && move !== '(none)') applyEngineMove(move, matchIdRef.current);
        else {
          pendingRef.current = false;
          runningRef.current = false;
          setRunning(false);
          setStatus('Stockfish found no legal move. The match is over.');
        }
      }
    };
    worker.onerror = event => {
      setStockfishReady(false);
      setStatus('Stockfish could not start: ' + (event.message || 'the worker or its WASM file failed to load') + '. Refresh and try again.');
    };
    worker.postMessage('uci');

    const classic = new Worker(new URL('../arena-engine.worker.ts', import.meta.url), { type: 'module' });
    classicRef.current = classic;
    classic.onmessage = event => {
      const message = event.data as { type?: string; id?: number; bestmove?: string; error?: string };
      if (message.type !== 'bestmove' || message.id !== matchIdRef.current) return;
      if (!pendingRef.current || !runningRef.current) return;
      if (message.bestmove) applyEngineMove(message.bestmove, message.id);
      else {
        pendingRef.current = false;
        runningRef.current = false;
        setRunning(false);
        setStatus(message.error || 'Arena Classic could not find a move.');
      }
    };
    classic.onerror = () => setStatus('Arena Classic worker failed to start.');
    setClassicReady(true);

    const lozza = new Worker('./engine/lozza-worker.js');
    lozzaRef.current = lozza;
    lozza.onmessage = event => {
      const line = String(event.data ?? '').trim();
      if (line === 'uciok') lozza.postMessage('isready');
      else if (line === 'readyok') setLozzaReady(true);
      else if (line.startsWith('bestmove ') && pendingRef.current && runningRef.current) {
        const move = line.split(/\s+/)[1];
        if (move && move !== '(none)') applyEngineMove(move, matchIdRef.current);
        else {
          pendingRef.current = false;
          runningRef.current = false;
          setRunning(false);
          setStatus('Lozza returned no legal move. The match is over.');
        }
      }
    };
    lozza.onerror = () => {
      setLozzaReady(false);
      setStatus('Lozza could not load. Check your connection and refresh.');
    };
    lozza.postMessage('uci');

    const leela = new Worker(new URL('../lc0/engine/worker.ts', import.meta.url), { type: 'module' });
    leelaRef.current = leela;
    leela.onmessage = event => {
      const message = event.data as {
        type?: string;
        progress?: number;
        message?: string;
        error?: string;
        bestMove?: string;
        requestId?: number;
      };
      if (message.type === 'initProgress') {
        setLeelaProgress(Math.round((message.progress || 0) * 100));
        setLeelaStatus(message.message || 'Loading Leela network…');
      } else if (message.type === 'ready') {
        setLeelaReady(true);
        setLeelaProgress(100);
        setLeelaStatus('Ready · Tiny Gyal neural network');
      } else if (message.type === 'initError') {
        leelaInitStartedRef.current = false;
        setLeelaReady(false);
        setLeelaStatus('Load failed: ' + (message.error || 'Unknown error'));
        setStatus('Leela failed to initialize: ' + (message.error || 'Unknown error') + '. Toggle Leela off and on to retry.');
      } else if (message.type === 'mctsProgress') {
        setLeelaProgress(message.totalNodes ? Math.round((message.nodes || 0) / message.totalNodes * 100) : 0);
      } else if (message.type === 'mctsResult') {
        leelaBusyRef.current = false;
        setLeelaBusy(false);
        if (message.requestId !== matchIdRef.current || !pendingRef.current || !runningRef.current) return;
        if (message.bestMove) applyEngineMove(message.bestMove, message.requestId);
        else {
          pendingRef.current = false;
          runningRef.current = false;
          setRunning(false);
          setStatus('Leela returned no move. Reset the match and try again.');
        }
      } else if (message.type === 'error') {
        leelaBusyRef.current = false;
        setLeelaBusy(false);
        if (message.requestId !== undefined && message.requestId !== matchIdRef.current) return;
        pendingRef.current = false;
        runningRef.current = false;
        setRunning(false);
        setStatus('Leela search error: ' + (message.error || 'Unknown error'));
      }
    };
    leela.onerror = () => {
      setLeelaReady(false);
      setLeelaStatus('Worker failed to start');
    };

    return () => {
      worker.postMessage('quit');
      worker.terminate();
      extraWhiteRef.current?.terminate();
      extraBlackRef.current?.terminate();
      classic.terminate();
      leela.terminate();
      lozza.postMessage('quit');
      lozza.terminate();
      stockfishRef.current = null;
      classicRef.current = null;
      leelaRef.current = null;
      lozzaRef.current = null;
      extraWhiteRef.current = null;
      extraBlackRef.current = null;
    };
  }, []);

  useEffect(() => {
    const setupExtra = (slot: 'white' | 'black', choice: EngineChoice) => {
      const ref = slot === 'white' ? extraWhiteRef : extraBlackRef;
      const setReady = slot === 'white' ? setExtraWhiteReady : setExtraBlackReady;
      ref.current?.terminate();
      ref.current = null;
      setReady(false);
      if (!['berserk', 'plentychess', 'stormphrax'].includes(choice)) return;
      const worker = new Worker('./engine/extra-uci-worker.js');
      ref.current = worker;
      worker.onmessage = event => {
        const message = event.data as { type?: string; engine?: string; line?: string; bestmove?: string; id?: number; error?: string };
        if (message.type === 'ready') setReady(true);
        else if (message.type === 'bestmove') {
          if (message.id !== matchIdRef.current || !pendingRef.current || !runningRef.current) return;
          if (message.bestmove && message.bestmove !== '(none)') applyEngineMove(message.bestmove, message.id);
          else {
            pendingRef.current = false;
            runningRef.current = false;
            setRunning(false);
            setStatus(choice + ' returned no legal move. The match is over.');
          }
        } else if (message.type === 'error') {
          setReady(false);
          pendingRef.current = false;
          runningRef.current = false;
          setRunning(false);
          setStatus((message.error || (choice + ' failed to load')) + '. Reset the match and retry.');
        }
      };
      worker.onerror = () => {
        setReady(false);
        setStatus(choice + ' worker failed to start. Check your connection and refresh.');
      };
      worker.postMessage({ type: 'init', engine: choice });
    };
    setupExtra('white', whiteEngine);
    setupExtra('black', blackEngine);
    return () => {
      extraWhiteRef.current?.terminate();
      extraBlackRef.current?.terminate();
      extraWhiteRef.current = null;
      extraBlackRef.current = null;
    };
  }, [whiteEngine, blackEngine]);

  useEffect(() => {
    if (whiteEngine !== 'leela' && blackEngine !== 'leela') return;
    if (!leelaRef.current || leelaInitStartedRef.current) return;
    leelaInitStartedRef.current = true;
    setLeelaStatus('Downloading small Leela network…');
    leelaRef.current.postMessage({ type: 'init', modelUrl: LC0_MODEL_URL });
  }, [whiteEngine, blackEngine]);

  useEffect(() => {
    if (!running || pendingRef.current) return;
    if (game.isGameOver()) {
      setRunning(false);
      runningRef.current = false;
      setStatus(game.isCheckmate() ? 'Checkmate.' : 'The match ended in a draw.');
      return;
    }
    if (game.history().length <= 3) {
      const openingMove = pickOpeningMove(game, movesRef.current);
      if (openingMove) {
        applyEngineMove(openingMove, matchIdRef.current);
        setStatus('Opening variety: both engines are exploring a different opening.');
        return;
      }
    }
    const side = game.turn() === 'w' ? whiteEngine : blackEngine;
    if (side === 'leela') {
      if (!leelaReady || leelaBusy) return;
      pendingRef.current = true;
      leelaBusyRef.current = true;
      setLeelaBusy(true);
      setLeelaProgress(0);
      leelaRef.current?.postMessage({
        type: 'mctsSearch',
        requestId: matchIdRef.current,
        fen,
        history: fenHistoryRef.current,
        nodeLimit: 18,
        timeLimitMs: 3000,
      });
      setStatus((game.turn() === 'w' ? 'White' : 'Black') + ' · Leela is thinking with its neural network…');
      return;
    }
    if (side === 'lozza') {
      if (!lozzaReady) return;
      pendingRef.current = true;
      lozzaRef.current?.postMessage('position fen ' + fen);
      lozzaRef.current?.postMessage('go movetime 1800');
      setStatus((game.turn() === 'w' ? 'White' : 'Black') + ' · Lozza NNUE is thinking (up to 1.8 seconds)…');
      return;
    }
    if (side === 'berserk' || side === 'plentychess' || side === 'stormphrax') {
      const slotWorker = game.turn() === 'w' ? extraWhiteRef.current : extraBlackRef.current;
      const slotReady = game.turn() === 'w' ? extraWhiteReady : extraBlackReady;
      if (!slotReady || !slotWorker) return;
      pendingRef.current = true;
      slotWorker.postMessage({ type: 'command', command: 'position fen ' + fen });
      slotWorker.postMessage({ type: 'command', command: 'go movetime 2200', id: matchIdRef.current });
      const label = side === 'berserk' ? 'Berserk' : side === 'plentychess' ? 'PlentyChess' : 'Stormphrax';
      setStatus((game.turn() === 'w' ? 'White' : 'Black') + ' · ' + label + ' is thinking (up to 2.2 seconds)…');
      return;
    }
    if (side === 'stockfish') {
      if (!stockfishReady) return;
      pendingRef.current = true;
      stockfishRef.current?.postMessage('position fen ' + fen);
      stockfishRef.current?.postMessage('go movetime 5000');
      setStatus((game.turn() === 'w' ? 'White' : 'Black') + ' · Stockfish 19 Lite is thinking (up to 5 seconds)…');
    } else {
      if (!classicReady) return;
      pendingRef.current = true;
      classicRef.current?.postMessage({ type: 'search', id: matchIdRef.current, fen, depth: 3 });
      setStatus((game.turn() === 'w' ? 'White' : 'Black') + ' · Arena Classic is thinking…');
    }
  }, [fen, running, whiteEngine, blackEngine, stockfishReady, classicReady, leelaReady, leelaBusy, lozzaReady, extraWhiteReady, extraBlackReady, game]);

  function startMatch() {
    if (leelaBusyRef.current) {
      setStatus('Leela is finishing its current search. Start the next match in a moment.');
      return;
    }
    stockfishRef.current?.postMessage('stop');
    lozzaRef.current?.postMessage('stop');
    extraWhiteRef.current?.postMessage({ type: 'command', command: 'stop' });
    extraBlackRef.current?.postMessage({ type: 'command', command: 'stop' });
    matchIdRef.current += 1;
    strengthWorkerRef.current?.postMessage('stop');
    strengthQueueRef.current = [];
    strengthCurrentRef.current = null;
    setMoveStrengths([]);
    setStrengthProgress({ done: 0, total: 0 });
    setStrengthBusy(false);
    pendingRef.current = false;
    pendingCommentaryRef.current = null;
    commentaryQueueRef.current = [];
    commentaryWorkerRef.current?.postMessage('stop');
    fenRef.current = START_FEN;
    fenHistoryRef.current = [START_FEN];
    setFen(START_FEN);
    movesRef.current = [];
    setMoves([]);
    setPgnCopied(false);
    setCommentary([]);
    runningRef.current = true;
    setRunning(true);
    setStatus('Match starting…');
  }

  function resumeMatch() {
    if (game.isGameOver()) {
      setStatus('This match is over. Use Start match to begin a new game.');
      return;
    }
    if (leelaBusyRef.current) {
      setStatus('Leela is finishing its previous search. Press Play again in a moment.');
      return;
    }
    runningRef.current = true;
    setRunning(true);
    setStatus('Match resumed.');
  }

  function pauseMatch() {
    stockfishRef.current?.postMessage('stop');
    lozzaRef.current?.postMessage('stop');
    extraWhiteRef.current?.postMessage({ type: 'command', command: 'stop' });
    extraBlackRef.current?.postMessage({ type: 'command', command: 'stop' });
    matchIdRef.current += 1;
    strengthWorkerRef.current?.postMessage('stop');
    strengthQueueRef.current = [];
    strengthCurrentRef.current = null;
    setMoveStrengths([]);
    setStrengthProgress({ done: 0, total: 0 });
    setStrengthBusy(false);
    pendingRef.current = false;
    runningRef.current = false;
    setRunning(false);
    setStatus('Match paused.');
  }

  function resetMatch() {
    stockfishRef.current?.postMessage('stop');
    lozzaRef.current?.postMessage('stop');
    extraWhiteRef.current?.postMessage({ type: 'command', command: 'stop' });
    extraBlackRef.current?.postMessage({ type: 'command', command: 'stop' });
    matchIdRef.current += 1;
    strengthWorkerRef.current?.postMessage('stop');
    strengthQueueRef.current = [];
    strengthCurrentRef.current = null;
    setMoveStrengths([]);
    setStrengthProgress({ done: 0, total: 0 });
    setStrengthBusy(false);
    pendingRef.current = false;
    pendingCommentaryRef.current = null;
    commentaryQueueRef.current = [];
    commentaryWorkerRef.current?.postMessage('stop');
    runningRef.current = false;
    setRunning(false);
    fenRef.current = START_FEN;
    fenHistoryRef.current = [START_FEN];
    setFen(START_FEN);
    movesRef.current = [];
    setMoves([]);
    setPgnCopied(false);
    setCommentary([]);
    setStatus('Board reset. Ready for a new match.');
  }

  async function copyPgn() {
    const record = new Chess();
    for (const san of movesRef.current) record.move(san);
    record.header('Event', 'Engine Arena Match');
    record.header('White', whiteName);
    record.header('Black', blackName);
    const result = game.isCheckmate() ? (game.turn() === 'w' ? '0-1' : '1-0') : game.isDraw() ? '1/2-1/2' : '*';
    record.header('Result', result);
    const pgn = record.pgn();
    try {
      await navigator.clipboard.writeText(pgn);
      setPgnCopied(true);
      setStatus('PGN copied to clipboard.');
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
      if (copied) {
        setPgnCopied(true);
        setStatus('PGN copied to clipboard.');
      } else {
        setStatus('Clipboard access was blocked. Please copy the moves shown above.');
      }
    }
  }

  const board = game.board();
  const engineLabel = (choice: EngineChoice) => choice === 'stockfish' ? 'Stockfish 19 Lite' : choice === 'classic' ? 'Arena Classic' : choice === 'leela' ? 'Leela (Tiny Gyal)' : choice === 'lozza' ? 'Lozza NNUE' : choice === 'berserk' ? 'Berserk 14' : choice === 'plentychess' ? 'PlentyChess 8.0' : 'Stormphrax 8.0';
  const engineRatingLabel = (choice: EngineChoice) => choice === 'stockfish' ? '3650 Elo (est.)' : choice === 'classic' ? '1200 Elo (est.)' : choice === 'leela' ? '3000 Elo (est.)' : choice === 'lozza' ? '3140 Elo (est.)' : choice === 'berserk' ? '3627 Elo (est.)' : choice === 'plentychess' ? '3640 Elo (est.)' : '3634 Elo (est.)';
  const whiteName = engineLabel(whiteEngine);
  const blackName = engineLabel(blackEngine);
  const selectedEnginesReady =
    (whiteEngine !== 'stockfish' || stockfishReady) &&
    (blackEngine !== 'stockfish' || stockfishReady) &&
    (whiteEngine !== 'classic' || classicReady) &&
    (blackEngine !== 'classic' || classicReady) &&
    (whiteEngine !== 'leela' || leelaReady) &&
    (blackEngine !== 'leela' || leelaReady) &&
    (whiteEngine !== 'lozza' || lozzaReady) &&
    (blackEngine !== 'lozza' || lozzaReady) &&
    (!['berserk', 'plentychess', 'stormphrax'].includes(whiteEngine) || extraWhiteReady) &&
    (!['berserk', 'plentychess', 'stormphrax'].includes(blackEngine) || extraBlackReady) &&
    !leelaBusy;

  return (
    <section className="section">
      <div className="eyebrow">ENGINE TOURNAMENTS</div>
      <h2>Engine vs Engine</h2>
      <p className="intro">Run a local head-to-head match. Both engines calculate on your device; no game server is needed.</p>
      <p className="muted">All ratings are approximate computer-engine reference estimates, not FIDE ratings or measured ratings for this phone. Actual strength varies with hardware, search time and engine build; Arena Classic and Leela Tiny Gyal are especially rough estimates.</p>
      <div className="arena-controls">
        <label>White engine
          <select value={whiteEngine} onChange={event => setWhiteEngine(event.target.value as EngineChoice)} disabled={running}>
            <option value="stockfish">Stockfish 19 Lite · 3650 Elo (est.)</option>
            <option value="classic">Arena Classic · 1200 Elo (est.)</option>
            <option value="leela">Leela Chess Zero · 3000 Elo (est.)</option>
            <option value="lozza">Lozza NNUE · 3140 Elo (est.)</option>
            <option value="berserk">Berserk 14 · 3627 Elo (est.)</option>
            <option value="plentychess">PlentyChess 8.0 · 3640 Elo (est.)</option>
            <option value="stormphrax">Stormphrax 8.0 · 3634 Elo (est.)</option>
          </select>
        </label>
        <label>Black engine
          <select value={blackEngine} onChange={event => setBlackEngine(event.target.value as EngineChoice)} disabled={running}>
            <option value="stockfish">Stockfish 19 Lite · 3650 Elo (est.)</option>
            <option value="classic">Arena Classic · 1200 Elo (est.)</option>
            <option value="leela">Leela Chess Zero · 3000 Elo (est.)</option>
            <option value="lozza">Lozza NNUE · 3140 Elo (est.)</option>
            <option value="berserk">Berserk 14 · 3627 Elo (est.)</option>
            <option value="plentychess">PlentyChess 8.0 · 3640 Elo (est.)</option>
            <option value="stormphrax">Stormphrax 8.0 · 3634 Elo (est.)</option>
          </select>
        </label>
      </div>
      <div className="match-card">
        <div className="match-side"><div className="engine-icon large">♟</div><b>{whiteName} <span className="muted">({engineRatingLabel(whiteEngine)})</span></b><small>White</small></div>
        <div className="versus">VS</div>
        <div className="match-side"><div className="engine-icon large">♞</div><b>{blackName} <span className="muted">({engineRatingLabel(blackEngine)})</span></b><small>Black</small></div>
      </div>
      <div className="evaluation-panel arena-evaluation" aria-label="Stockfish evaluation">
        <div className="evaluation-track"><div className="evaluation-black" /><div className="evaluation-white" style={{ width: (evaluationMate !== null ? (evaluationMate > 0 ? 100 : 0) : 100 / (1 + Math.exp(-evaluationCp / 400))) + '%' }} /></div>
        <div className="evaluation-caption"><b>Stockfish evaluation</b><span>{hasStockfishEvaluation ? evaluationMate !== null ? (evaluationMate > 0 ? 'White' : 'Black') + ' mates in ' + Math.abs(evaluationMate) : (evaluationCp >= 0 ? '+' : '') + (evaluationCp / 100).toFixed(2) : 'Waiting for Stockfish to analyse'}</span></div>
      </div>
      <div className="arena-actions">
        <button className="primary" onClick={startMatch} disabled={!selectedEnginesReady}>Start match</button>
        <button className="secondary" onClick={resumeMatch} disabled={running || game.isGameOver() || !selectedEnginesReady}>▶ Play</button>
        <button className="secondary" onClick={pauseMatch} disabled={!running}>Pause</button>
        <button className="secondary" onClick={resetMatch}>Reset board</button>
        <button className="secondary" onClick={copyPgn} disabled={moves.length === 0}>{pgnCopied ? 'PGN copied ✓' : 'Copy PGN'}</button>
        <button className={'strength-toggle arena-strength-toggle ' + (showMoveStrength ? 'active' : '')} onClick={toggleMoveStrength}>{showMoveStrength ? 'Hide move strengths' : '★ Show move strength'}</button>
      </div>
      <div className="arena-layout">
        <div className="board-wrap">
          <div className="engine-chat-lane black"><div className="engine-chat-lane-title">♟ BLACK · {blackEngine.toUpperCase()}</div><div className="engine-chat-lane-body">{[...commentary].reverse().find(entry => entry.side === 'Black') ? (() => { const entry = [...commentary].reverse().find(item => item.side === 'Black')!; return <><b>{entry.move} · {entry.emoji} {entry.mood}</b><p>{entry.message}</p></>; })() : <span>Black's thoughts will appear here.</span>}</div></div>
          <div className="board" role="group" aria-label="Engine match chess board">
            {board.map((row, rowIndex) => row.map((piece, colIndex) => {
              const square = ('abcdefgh'[colIndex] + (8 - rowIndex)) as Square;
              const latestStrength = showMoveStrength ? moveStrengths.find(item => item.index === moves.length - 1 && item.to === square && item.color === piece?.color) : undefined;
              return <div key={square} aria-label={square} className={'square ' + ((rowIndex + colIndex) % 2 === 0 ? 'light' : 'dark')}>
                {latestStrength && piece ? <span className={'move-strength-badge grade-' + latestStrength.grade.toLowerCase().replace(' ', '-')} title={latestStrength.grade + ' · ' + latestStrength.loss + ' cp loss'}>{latestStrength.symbol}</span> : null}
                {piece ? <span className={piece.color === 'w' ? 'piece-white' : 'piece-black'}>{glyphs[piece.color + piece.type]}</span> : ''}
              </div>;
            }))}
          </div>
          <div className="board-controls"><span>{game.isCheckmate() ? 'Checkmate' : game.isDraw() ? 'Draw' : game.turn() === 'w' ? 'White to move' : 'Black to move'}</span><span>{moves.length} plies</span></div>
          {showMoveStrength ? <div className="board-controls"><b>{strengthBusy ? 'Analysing move strengths ' + strengthProgress.done + '/' + strengthProgress.total : moveStrengths.length ? 'Move-strength analysis complete' : 'Move-strength analysis enabled'}</b></div> : null}
          {showMoveStrength ? <div className="move-strength-panel"><div className="strength-heading"><b>MOVE STRENGTH</b><span>{strengthBusy ? 'Analysing…' : 'Grades are approximate engine estimates'}</span></div><div className="strength-legend"><span>★ Best</span><span>! Great</span><span>👍 Excellent</span><span>✓ Good</span><span>?! Inaccuracy</span><span>? Mistake</span><span>?? Blunder</span></div></div> : null}
          <div className="engine-chat-lane white"><div className="engine-chat-lane-title">♙ WHITE · {whiteEngine.toUpperCase()}</div><div className="engine-chat-lane-body">{[...commentary].reverse().find(entry => entry.side === 'White') ? (() => { const entry = [...commentary].reverse().find(item => item.side === 'White')!; return <><b>{entry.move} · {entry.emoji} {entry.mood}</b><p>{entry.message}</p></>; })() : <span>White's thoughts will appear here.</span>}</div></div>
          <div className="move-list"><b>Match moves</b><div>{moves.length ? moves.map((move, index) => { const grade = showMoveStrength ? moveStrengths.find(item => item.index === index) : undefined; return <span key={index}>{index % 2 === 0 ? Math.floor(index / 2) + 1 + '. ' : ''}{move}{grade ? <b className={'move-list-grade grade-' + grade.grade.toLowerCase().replace(' ', '-')} title={grade.grade}>{' ' + grade.symbol}</b> : null}{' '}</span>; }) : 'No moves yet'}</div></div>
        </div>
        <aside className="engine-panel">
          <div className="eyebrow">MATCH STATUS</div>
          <div className="selected-engine"><div className="engine-icon large">♜</div><div><h3>Local engine arena</h3><span className={'status ' + (running ? 'ready' : 'planned')}>{running ? '● Running' : '○ Standby'}</span></div></div>
          <p>{status}</p>
          <div className="notice">Stockfish 19 Lite: {stockfishReady ? 'Ready' : 'Loading'}<br />Arena Classic: {classicReady ? 'Ready' : 'Loading'}<br />Leela: {leelaStatus} ({leelaProgress}%)<br />Lozza NNUE: {lozzaReady ? 'Ready' : 'Loading'}<br />Berserk / PlentyChess / Stormphrax: {extraWhiteReady || extraBlackReady ? 'Ready when selected' : 'Load on selection'}</div>
          <small className="muted">Stockfish 19 Lite uses up to 5 seconds per move. Leela uses its compact Tiny Gyal network with a 3-second budget. Lozza NNUE uses a lightweight 1.8-second browser-worker search. Arena Classic remains a simple comparison engine.</small>
        </aside>
      </div>
    </section>
  );
}
