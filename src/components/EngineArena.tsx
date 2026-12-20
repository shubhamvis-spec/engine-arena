import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';

type EngineChoice = 'stockfish' | 'classic' | 'leela' | 'lozza' | 'berserk' | 'plentychess' | 'stormphrax';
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

  function applyEngineMove(uci: string, matchId: number) {
    if (!runningRef.current || matchId !== matchIdRef.current) return;
    const current = new Chess(fenRef.current);
    try {
      const played = current.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci[4] || 'q',
      });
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
        const nextName = nextEngine === 'leela' ? 'Leela (Tiny Gyal)' : nextEngine === 'stockfish' ? 'Stockfish 19' : nextEngine === 'lozza' ? 'Lozza NNUE' : 'Arena Classic';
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
    const worker = new Worker('./engine/stockfish-19-single.js');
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
        if (cp) setEvaluationCp(Number(cp) * perspective);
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
    worker.onerror = () => setStatus('Stockfish could not start. Refresh and try again.');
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