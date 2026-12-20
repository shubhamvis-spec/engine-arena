import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Brain, ChevronRight, RotateCcw, Sparkles, Target, Trophy } from 'lucide-react';

type Mode = 'arena' | 'journey';
type PuzzleStats = { solved: number; attempted: number; rating: number; streak: number; bestStreak: number; journeyLevel: number; history: Array<{ at: string; ok: boolean; mode: Mode; level: number }> };
const STORE = 'engine-arena-puzzle-stats-v1';
const glyph: Record<string,string> = { wk:'♔',wq:'♕',wr:'♖',wb:'♗',wn:'♘',wp:'♙',bk:'♚',bq:'♛',br:'♜',bb:'♝',bn:'♞',bp:'♟' };
const blank: PuzzleStats = { solved:0,attempted:0,rating:800,streak:0,bestStreak:0,journeyLevel:1,history:[] };
const readStats = (): PuzzleStats => { try { return { ...blank, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return blank; } };
const bands = [{label:'Beginner',elo:600,skill:3,time:900},{label:'Easy',elo:900,skill:7,time:1300},{label:'Club',elo:1200,skill:11,time:1800},{label:'Advanced',elo:1600,skill:15,time:2600},{label:'Expert',elo:2000,skill:20,time:3600}];

function makePosition(level: number) {
  const game = new Chess();
  const plies = Math.min(34, 8 + level * 3 + Math.floor(Math.random() * 5));
  for (let i=0; i<plies && !game.isGameOver(); i++) {
    const legal = game.moves({ verbose:true });
    if (!legal.length) break;
    const move = legal[Math.floor(Math.random() * legal.length)];
    game.move(move);
  }
  return game.fen();
}

export default function PuzzleHub() {
  const [mode,setMode] = useState<Mode>('arena');
  const [difficulty,setDifficulty] = useState(1);
  const [fen,setFen] = useState('');
  const [busy,setBusy] = useState(false);
  const [solution,setSolution] = useState('');
  const [selected,setSelected] = useState<Square|null>(null);
  const [feedback,setFeedback] = useState('Choose a difficulty and generate your first engine challenge.');
  const [stats,setStats] = useState<PuzzleStats>(readStats);
  const [reveal,setReveal] = useState(false);
  const worker = useRef<Worker|null>(null);
  const pending = useRef(false);
  const currentLevel = mode === 'journey' ? stats.journeyLevel : difficulty;
  const band = bands[Math.max(0,Math.min(4,currentLevel-1))];
  const game = useMemo(() => { const g=new Chess(); if(fen) { try { g.load(fen); } catch {} } return g; },[fen]);
  const board = game.board();
  const targets = useMemo(() => selected ? new Set(game.moves({square:selected,verbose:true}).map(m=>m.to)) : new Set<string>(),[game,selected]);

  useEffect(() => {
    const w = new Worker(new URL('../engine/stockfish-19-lite-single.js', import.meta.url));
    worker.current=w;
    w.onmessage=(event) => {
      const line=String(event.data ?? '').trim();
      if(line==='uciok') { w.postMessage('setoption name Hash value 64'); w.postMessage('isready'); }
      else if(line==='readyok') setFeedback('Stockfish is ready. Generate a challenge to begin.');
      else if(line.startsWith('bestmove ')) {
        if(!pending.current) return;
        pending.current=false;
        const move=line.split(/\s+/)[1];
        setBusy(false);
        if(move && move!=='(none)') { setSolution(move); setFeedback('Position ready. Find Stockfish’s strongest move for the side to move.'); }
        else setFeedback('No legal move found. Generate another position.');
      }
    };
    w.onerror=()=>setFeedback('Stockfish could not load. Refresh and try again.');
    w.postMessage('uci');
    return ()=>{ w.postMessage('quit'); w.terminate(); worker.current=null; };
  },[]);

  function persist(next: PuzzleStats) { setStats(next); localStorage.setItem(STORE,JSON.stringify(next)); }
  function generate() {
    const level=mode==='journey'?stats.journeyLevel:difficulty;
    const nextFen=makePosition(level);
    const position=new Chess(nextFen);
    setFen(nextFen); setSolution(''); setSelected(null); setReveal(false); setBusy(true);
    setFeedback('Stockfish is checking the position and calculating the solution…');
    pending.current=true;
    worker.current?.postMessage('stop');
    worker.current?.postMessage('setoption name Skill Level value '+band.skill);
    worker.current?.postMessage('position fen '+position.fen());
    worker.current?.postMessage('go movetime '+band.time);
  }
  function finish(ok:boolean,played:string) {
    const nextLevel=mode==='journey'?Math.max(1,Math.min(5,stats.journeyLevel+(ok?1:-1))):stats.journeyLevel;
    const next: PuzzleStats={...stats,attempted:stats.attempted+1,solved:stats.solved+(ok?1:0),rating:Math.max(400,stats.rating+(ok?12:-8)),streak:ok?stats.streak+1:0,bestStreak:Math.max(stats.bestStreak,ok?stats.streak+1:stats.bestStreak),journeyLevel:nextLevel,history:[{at:new Date().toISOString(),ok,mode,level:currentLevel},...stats.history].slice(0,50)};
    persist(next);
    fetch('/api/me',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({puzzleStats:next})}).catch(()=>{});
    setFeedback(ok?'Brilliant! That matches Stockfish’s best move.':'Not quite. Stockfish found '+solution+'. The journey adjusts the next level based on this attempt.');
    setReveal(true); setSelected(null);
  }
  function clickSquare(square:Square) {
    if(!fen || busy || reveal || !solution) return;
    if(selected) {
      const uci=selected+square;
      const promo=game.get(selected)?.type==='p' && (square.endsWith('8')||square.endsWith('1'))?'q':'';
      const candidate=uci+promo;
      const legal=game.moves({square:selected,verbose:true}).find(m=>m.to===square);
      if(legal) {
        const correct=candidate===solution || (candidate.slice(0,4)===solution.slice(0,4) && (!solution[4] || candidate[4]===solution[4]));
        finish(correct,candidate);
        return;
      }
    }
    setSelected(game.get(square)?.color===game.turn()?square:null);
  }
  const solvedPct=stats.attempted?Math.round(stats.solved/stats.attempted*100):0;
  return <section className="section puzzle-hub">
    <div className="section-heading"><div><div className="eyebrow">TACTICAL TRAINING · ENGINE VERIFIED</div><h2>Puzzle Arena</h2><p>Fresh positions are created in your browser and Stockfish calculates the solution before each challenge.</p></div><span className="status ready">● Stockfish powered</span></div>
    <div className="puzzle-mode-switch"><button className={mode==='arena'?'selected':''} onClick={()=>{setMode('arena');setFeedback('Choose your puzzle difficulty.');}}> <Target size={16}/> Puzzle Arena</button><button className={mode==='journey'?'selected':''} onClick={()=>{setMode('journey');setFeedback('Your adaptive journey starts at the current level.');}}> <Brain size={16}/> Puzzle Journey</button></div>
    <div className="puzzle-stats"><div><small>PUZZLE RATING</small><b>{stats.rating}</b><span>estimated</span></div><div><small>SOLVED</small><b>{stats.solved}</b><span>of {stats.attempted} attempts</span></div><div><small>ACCURACY</small><b>{solvedPct}%</b><span>all sessions</span></div><div><small>BEST STREAK</small><b>{stats.bestStreak}</b><span>in a row</span></div></div>
    <div className="puzzle-layout">
      <div className="puzzle-board-card">
        <div className="puzzle-board-head"><div><span className="eyebrow">{mode==='journey'?'ADAPTIVE JOURNEY':'SELECT DIFFICULTY'}</span><h3>{mode==='journey'?'Level '+stats.journeyLevel+' · '+band.label:band.label+' puzzles'}</h3></div><span className="status ready">~{band.elo} Elo</span></div>
        {mode==='arena' && <label className="puzzle-difficulty">Puzzle difficulty<select value={difficulty} onChange={e=>setDifficulty(Number(e.target.value))}>{bands.map((b,i)=><option key={b.label} value={i+1}>{b.label} · ~{b.elo} Elo</option>)}</select></label>}
        {mode==='journey' && <div className="journey-progress"><div><span>STARTER</span><span>EXPERT</span></div><div className="journey-track"><i style={{width:(stats.journeyLevel*20)+'%'}}/></div><p>Correct answer: level up · Incorrect answer: step down one level.</p></div>}
        <div className="board puzzle-board" role="group" aria-label="Puzzle chess board">{board.map((row,ri)=>row.map((piece,ci)=>{const sq=('abcdefgh'[ci]+(8-ri)) as Square;return <button key={sq} className={'square '+((ri+ci)%2===0?'light':'dark')+(selected===sq?' picked':'')+(targets.has(sq)?' legal':'')} onClick={()=>clickSquare(sq)}>{piece?<span className={piece.color==='w'?'piece-white':'piece-black'}>{glyph[piece.color+piece.type]}</span>:targets.has(sq)?<span className="move-dot"/>:null}</button>}))}</div>
        <div className="puzzle-feedback" role="status">{busy?'Stockfish is calculating…':feedback}</div>
        <div className="puzzle-actions"><button className="primary" onClick={generate} disabled={busy}>{fen&&!reveal?'New puzzle':'Generate puzzle'} <Sparkles size={15}/></button><button className="secondary" onClick={()=>{setFen('');setSolution('');setSelected(null);setReveal(false);setFeedback('Board cleared. Generate a fresh challenge.');}}><RotateCcw size={15}/> Reset</button></div>
        {reveal&&solution&&<div className="puzzle-solution"><b>{feedback.startsWith('Brilliant')?'Correct move':'Engine solution'}</b><span>{solution.slice(0,2)} → {solution.slice(2,4)}{solution[4]?' = '+solution[4].toUpperCase():''}</span><button onClick={generate}>Next puzzle <ChevronRight size={15}/></button></div>}
      </div>
      <aside className="puzzle-side-card"><div className="eyebrow">YOUR TRAINING</div><h3><Trophy size={18}/> {mode==='journey'?'Adaptive progress':'Puzzle performance'}</h3><p>{mode==='journey'?'The journey adapts after every attempt. Build consistency and climb through five levels.':'Choose a difficulty freely. Your estimated puzzle rating changes as you solve challenges.'}</p><div className="puzzle-metric"><span>Current level</span><b>{stats.journeyLevel}/5</b></div><div className="puzzle-metric"><span>Current streak</span><b>{stats.streak}</b></div><div className="puzzle-metric"><span>Engine verification</span><b>Stockfish</b></div><div className="puzzle-history"><b>Recent attempts</b>{stats.history.slice(0,6).map((h,i)=><div key={i}><span>{h.mode==='journey'?'Journey':'Arena'} · L{h.level}</span><strong className={h.ok?'good':'bad'}>{h.ok?'Solved':'Missed'}</strong></div>)}{!stats.history.length&&<small>No attempts yet. Your first challenge is waiting.</small>}</div><small className="muted">Puzzle rating and difficulty labels are app estimates, not official Chess.com or FIDE ratings. Positions are generated locally; Stockfish verifies the best move.</small></aside>
    </div>
  </section>;
}
