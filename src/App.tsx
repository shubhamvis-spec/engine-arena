import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BookOpen, Cpu, Download, Play, Search, Swords, Trophy } from 'lucide-react';
import { Chess, type Square } from 'chess.js';
import EngineArena from './components/EngineArena';

type Tab = 'Library' | 'Play' | 'Analysis' | 'Engine Arena';
type EngineStatus = 'loading' | 'ready' | 'error';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const engineNames = [
  { name: 'Stockfish', maker: 'Stockfish team', style: 'Full NNUE + search', status: 'Integrated', description: 'Full Stockfish 19 NNUE engine running locally in your browser with WebAssembly.' },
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
  const [tab, setTab] = useState<Tab>('Library');
  const [query, setQuery] = useState('');
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [engineMessage, setEngineMessage] = useState('Loading Stockfish 19 WASM…');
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
  const [analysisFen, setAnalysisFen] = useState(START_FEN);
  const [analysisResult, setAnalysisResult] = useState('No analysis yet.');
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [notice, setNotice] = useState('Stockfish runs on this device. The first load downloads its small WASM engine.');
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const lozzaWorkerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<{ kind: 'play' | 'analysis'; fen: string; engine?: 'stockfish' | 'lozza' } | null>(null);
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
  const board = game.board();
  const legalTargets = useMemo(() => {
    if (!selectedSquare) return new Set<string>();
    return new Set(game.moves({ square: selectedSquare, verbose: true }).map(move => move.to));
  }, [game, selectedSquare]);
  const filteredEngines = engineNames.filter(engine =>
    (engine.name + engine.maker + engine.style).toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const worker = new Worker('./engine/stockfish-19-single.js');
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
        setEngineMessage('Stockfish 19 is ready on this device.');
      } else if (line.startsWith('info ')) {
        const depth = line.match(/\bdepth (\d+)/)?.[1];
        const cp = line.match(/\bscore cp (-?\d+)/)?.[1];
        const mate = line.match(/\bscore mate (-?\d+)/)?.[1];
        const pending = pendingRef.current;
        if (pending) {
          const perspective = pending.fen.split(' ')[1] === 'b' ? -1 : 1;
          if (cp) setEvaluationCp(Number(cp) * perspective);
          if (mate) setEvaluationMate(Number(mate) * perspective);
          else setEvaluationMate(null);
        }
        if (depth && pendingRef.current?.kind === 'analysis') {
          updateAnalysisResult('Depth ' + depth + ' · ' + (mate ? 'Mate in ' + mate : cp ? (Number(cp) / 100).toFixed(2) + ' pawns' : 'evaluating…'));
        }
      } else if (line.startsWith('bestmove ')) {
        const moveText = line.split(/\s+/)[1];
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending?.kind === 'analysis') {
          setAnalysisBusy(false);
          updateAnalysisResult(moveText && moveText !== '(none)' ? 'Best move: ' + moveText + ' · ' + analysisResultRef.current : 'No legal move in this position.');
        } else if (pending?.kind === 'play' && pending.engine === 'stockfish' && moveText && moveText !== '(none)') {
          const next = new Chess(pending.fen);
          try {
            next.move({
              from: moveText.slice(0, 2) as Square,
              to: moveText.slice(2, 4) as Square,
              promotion: moveText[4] || 'q',
            });
            const history = next.history();
            const played = history[history.length - 1];
            if (played) {
              const updatedMoves = [...movesRef.current, played];
              movesRef.current = updatedMoves;
              setMoves(updatedMoves);
              setPgnCopied(false);
            }
            setFen(next.fen());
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
        const moveText = line.split(/\\s+/)[1];
        const pending = pendingRef.current;
        if (pending?.kind !== 'play' || pending.engine !== 'lozza') return;
        pendingRef.current = null;
        if (moveText && moveText !== '(none)') {
          const next = new Chess(pending.fen);
          try {
            next.move({ from: moveText.slice(0, 2) as Square, to: moveText.slice(2, 4) as Square, promotion: moveText[4] || 'q' });
            const history = next.history();
            const played = history[history.length - 1];
            if (played) {
              const updatedMoves = [...movesRef.current, played];
              movesRef.current = updatedMoves;
              setMoves(updatedMoves);
              setPgnCopied(false);
            }
            setFen(next.fen());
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
    pendingRef.current = { kind: 'play', fen, engine: playEngine };