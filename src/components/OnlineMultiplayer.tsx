import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import { ArrowLeftRight, CheckCircle2, CircleDot, Flag, RefreshCw, ShieldCheck, Swords, Users } from "lucide-react";
import "../online-multiplayer.css";

type SavedMatch = { matchId: string; token: string; color: "w" | "b"; opponent: string };
type PublicPlayer = { username: string; connected: boolean };
type PublicState = {
  matchId: string;
  fen: string;
  turn: "w" | "b";
  moves: Array<{ ply: number; color: "w" | "b"; san: string; from: string; to: string }>;
  status: "active" | "finished";
  result: { type: string; winner: "w" | "b" | null } | null;
  drawOfferBy: "w" | "b" | null;
  players: { white: PublicPlayer; black: PublicPlayer };
};
const WS_BASE = "wss://engine-arena-online.shubhamvis2500.workers.dev";
const MATCH_KEY = "engine-arena-online-match-v1";
const NAME_KEY = "engine-arena-online-name-v1";
const FILES = "abcdefgh";
const glyphs: Record<string, string> = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟"
};

function readSavedMatch(): SavedMatch | null {
  try {
    const raw = sessionStorage.getItem(MATCH_KEY);
    return raw ? JSON.parse(raw) as SavedMatch : null;
  } catch {
    return null;
  }
}

function resultText(result: PublicState["result"], color: "w" | "b") {
  if (!result) return "Game finished";
  if (result.winner === null) return result.type === "stalemate" ? "Stalemate — drawn game" : result.type === "draw" ? "Draw by chess rules" : result.type === "abandoned" ? "Both players disconnected — draw" : "Draw agreed";
  const won = result.winner === color;
  if (result.type === "checkmate") return won ? "Checkmate — you won!" : "Checkmate — opponent won";
  if (result.type === "resignation") return won ? "Opponent resigned — you won" : "You resigned";
  if (result.type === "disconnect_forfeit") return won ? "Opponent did not reconnect — you won" : "You did not reconnect in time";
  return won ? "You won" : "Opponent won";
}

export default function OnlineMultiplayer() {
  const [username, setUsername] = useState(() => {
    try { return localStorage.getItem(NAME_KEY) || ("Guest-" + String(Math.floor(Math.random() * 9000) + 1000)); }
    catch { return "Guest Player"; }
  });
  const [match, setMatch] = useState<SavedMatch | null>(readSavedMatch);
  const [gameState, setGameState] = useState<PublicState | null>(null);
  const [queueing, setQueueing] = useState(false);
  const [connection, setConnection] = useState("Not connected");
  const [feedback, setFeedback] = useState("Choose a guest name and find an opponent.");
  const [selected, setSelected] = useState<Square | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<WebSocket | null>(null);
  const finishedRef = useRef(false);

  const game = useMemo(() => {
    try { return new Chess(gameState?.fen); } catch { return new Chess(); }
  }, [gameState?.fen]);
  const legalTargets = useMemo(() => {
    if (!selected) return [];
    try { return game.moves({ square: selected, verbose: true }).map(move => move.to); } catch { return []; }
  }, [game, selected]);
  const ownPlayer = match && gameState ? gameState.players[match.color === "w" ? "white" : "black"] : null;
  const opponentPlayer = match && gameState ? gameState.players[match.color === "w" ? "black" : "white"] : null;
  const myTurn = Boolean(match && gameState && gameState.turn === match.color);
  const canMove = Boolean(match && gameState && gameState.status === "active" && myTurn && connection === "Connected");
  const lastMove = gameState?.moves.length ? gameState.moves[gameState.moves.length - 1] : null;

  useEffect(() => {
    if (!match) return;
    let active = true;
    let retries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let current: WebSocket | null = null;

    const connect = () => {
      if (!active) return;
      const url = WS_BASE + "/ws/match/" + match.matchId + "?token=" + encodeURIComponent(match.token);
      const socket = new WebSocket(url);
      current = socket;
      socketRef.current = socket;
      setConnection(retries ? "Reconnecting…" : "Connecting…");
      socket.onopen = () => {
        retries = 0;
        setConnection("Connected");
      };
      socket.onmessage = event => {
        let message: any;
        try { message = JSON.parse(String(event.data)); } catch { return; }
        if (message.type === "state" && message.state) {
          const next = message.state as PublicState;
          setGameState(next);
          setSelected(null);
          finishedRef.current = next.status === "finished";
          if (finishedRef.current) {
            sessionStorage.removeItem(MATCH_KEY);
            setConnection("Game finished");
          }
        } else if (message.type === "error") {
          setFeedback(message.message || "The server rejected that action.");
        }
      };
      socket.onerror = () => setConnection("Connection issue");
      socket.onclose = () => {
        if (!active || finishedRef.current) return;
        if (retries < 10) {
          retries += 1;
          setConnection("Reconnecting…");
          retryTimer = setTimeout(connect, 1500);
        } else {
          setConnection("Disconnected");
          setFeedback("Couldn't reconnect. The match may have ended.");
          sessionStorage.removeItem(MATCH_KEY);
        }
      };
    };

    finishedRef.current = false;
    connect();
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (current && current.readyState < WebSocket.CLOSING) current.close();
      if (socketRef.current === current) socketRef.current = null;
    };
  }, [match?.matchId, match?.token]);

  useEffect(() => {
    if (match) {
      try { sessionStorage.setItem(MATCH_KEY, JSON.stringify(match)); } catch {}
    }
  }, [match]);

  function saveUsername(value: string) {
    const clean = value.trim().replace(/\s+/g, " ");
    setUsername(clean);
    try { localStorage.setItem(NAME_KEY, clean); } catch {}
  }

  function joinQueue() {
    const clean = username.trim().replace(/\s+/g, " ");
    if (!/^[a-zA-Z0-9 _.-]{2,18}$/.test(clean)) {
      setFeedback("Use 2–18 letters, numbers, spaces, dots, dashes or underscores.");
      return;
    }
    if (queueRef.current && queueRef.current.readyState < WebSocket.CLOSING) queueRef.current.close();
    saveUsername(clean);
    setQueueing(true);
    setFeedback("Connecting to matchmaking…");
    const socket = new WebSocket(WS_BASE + "/ws/queue?username=" + encodeURIComponent(clean));
    queueRef.current = socket;
    let foundMatch = false;
    socket.onopen = () => setFeedback("Connected. Looking for another player…");
    socket.onmessage = event => {
      let message: any;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.type === "queued") {
        setFeedback(message.message || "You're in the queue.");
      } else if (message.type === "matched") {
        foundMatch = true;
        const next: SavedMatch = {
          matchId: message.matchId,
          token: message.token,
          color: message.color,
          opponent: message.opponent
        };
        try { sessionStorage.setItem(MATCH_KEY, JSON.stringify(next)); } catch {}
        setQueueing(false);
        setGameState(null);
        setSelected(null);
        setMatch(next);
        setFeedback("Opponent found. Joining your game…");
        setConnection("Connecting…");
        try { socket.close(1000, "Match found"); } catch {}
      } else if (message.type === "error") {
        queueEnded = true;
        setQueueing(false);
        setFeedback(message.message || "Matchmaking error.");
      } else if (message.type === "cancelled") {
        queueEnded = true;
        setQueueing(false);
        setFeedback(message.message || "You left the queue.");
      }
    };
    socket.onerror = () => {
      if (!foundMatch) {
        setQueueing(false);
        setFeedback("Couldn't connect to matchmaking. Please try again.");
      }
    };
    let queueEnded = false;
    socket.onclose = () => {
      if (!foundMatch && !queueEnded) {
        setQueueing(false);
        setFeedback("Matchmaking connection closed.");
      }
    };
  }

  function cancelQueue() {
    const socket = queueRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify({ type: "cancel" })); } catch {}
    }
    try { socket?.close(); } catch {}
    queueRef.current = null;
    setQueueing(false);
    setFeedback("You left the queue.");
  }

  function sendAction(payload: Record<string, unknown>) {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
  }

  function clickSquare(square: Square) {
    if (!canMove || !match) return;
    if (selected) {
      const move = game.moves({ square: selected, verbose: true }).find(candidate => candidate.to === square);
      if (move) {
        sendAction({
          type: "move",
          expectedPly: gameState?.moves.length || 0,
          move: { from: selected, to: square, promotion: move.promotion || undefined }
        });
        setSelected(null);
        return;
      }
    }
    const piece = game.get(square);
    if (piece && piece.color === match.color) setSelected(square);
    else setSelected(null);
  }

  function resign() {
    if (gameState?.status === "active" && window.confirm("Resign this game? Your opponent will win.")) {
      sendAction({ type: "resign" });
    }
  }

  function startAnotherGame() {
    try { sessionStorage.removeItem(MATCH_KEY); } catch {}
    finishedRef.current = true;
    setMatch(null);
    setGameState(null);
    setSelected(null);
    setConnection("Not connected");
    setFeedback("Choose a guest name and find an opponent.");
  }

  const opponentColor = match?.color === "w" ? "b" : "w";
  const rows = Array.from({ length: 8 }, (_, index) => index);
  const result = gameState?.status === "finished" ? resultText(gameState.result, match?.color || "w") : "";
  const statusText = !gameState
    ? "Connecting to your game…"
    : gameState.status === "finished"
      ? result
      : opponentPlayer && !opponentPlayer.connected
      ? "Opponent disconnected — waiting for reconnection"
      : myTurn ? "Your turn" : "Opponent's turn";

  return <section className="section online-hub">
    <div className="section-heading">
      <div><div className="eyebrow">LIVE CHESS · REAL PLAYERS</div><h2>Online Multiplayer</h2><p>Play a real opponent through a live server-synchronized chess game. No account required.</p></div>
      <span className="status ready"><CircleDot size={12}/> Guest matchmaking</span>
    </div>

    {!match && <div className="online-queue-card">
      <div className="online-card-icon"><Users size={22}/></div>
      <div className="online-queue-copy"><h3>Find an opponent</h3><p>Choose the name your opponent will see, then enter the live queue.</p></div>
      <label className="online-name-field">Guest username
        <input value={username} maxLength={18} onChange={event => setUsername(event.target.value)} onBlur={event => saveUsername(event.target.value)} placeholder="Your chess name"/>
      </label>
      <div className="online-queue-actions">
        <button className="primary" onClick={joinQueue} disabled={queueing}><Swords size={16}/>{queueing ? "Searching…" : "Find opponent"}</button>
        {queueing && <button className="secondary" onClick={cancelQueue}>Cancel queue</button>}
      </div>
      <div className="online-feedback" role="status">{feedback}</div>
    </div>}

    {match && <div className="online-match">
      <div className="online-match-top">
        <div className="online-players">
          <div className="online-player"><span className="online-player-piece">♟</span><div><small>OPPONENT · {opponentColor === "w" ? "WHITE" : "BLACK"}</small><b>{opponentPlayer?.username || match.opponent}</b><span className={opponentPlayer?.connected ? "online-connected" : "online-disconnected"}>{opponentPlayer?.connected ? "Connected" : "Reconnecting…"}</span></div></div>
          <div className="online-versus">VS</div>
          <div className="online-player"><span className="online-player-piece">♞</span><div><small>YOU · {match.color === "w" ? "WHITE" : "BLACK"}</small><b>{ownPlayer?.username || username}</b><span className="online-connected">{connection}</span></div></div>
        </div>
        <div className="online-match-status"><span className={gameState?.status === "finished" ? "finished" : myTurn ? "your-turn" : "their-turn"}>{statusText}</span><small>Match {match.matchId.slice(0, 8)}</small></div>
      </div>

      <div className="online-game-layout">
        <div className="online-board-panel">
          <div className="online-board-heading"><div><span className="eyebrow">SERVER-VALIDATED GAME</span><h3>{gameState?.status === "finished" ? "Game complete" : "Live match"}</h3></div><span className="online-live-indicator"><i/> LIVE</span></div>
          <div className="board online-board" role="group" aria-label="Online chessboard">
            {rows.map(row => Array.from({ length: 8 }, (_, column) => {
              const blackView = match.color === "b";
              const boardRow = blackView ? 7 - row : row;
              const boardColumn = blackView ? 7 - column : column;
              const square = (FILES[boardColumn] + (8 - boardRow)) as Square;
              const piece = game.get(square);
              const isLegal = legalTargets.includes(square);
              const isLast = Boolean(lastMove && (lastMove.from === square || lastMove.to === square));
              const isSelected = selected === square;
              const shade = (boardRow + boardColumn) % 2 === 0 ? "light" : "dark";
              return <button key={square} type="button" aria-label={square} className={"square " + shade + (isSelected ? " online-selected" : "") + (isLast ? " online-last-move" : "") + (isLegal ? " legal" : "")} onClick={() => clickSquare(square)} disabled={!canMove}>
                {piece ? <span className={piece.color === "w" ? "piece-white" : "piece-black"}>{glyphs[piece.color + piece.type]}</span> : isLegal ? <span className="move-dot"/> : null}
              </button>;
            }))}
          </div>
          <div className="online-board-footer"><span>{gameState ? "Move " + Math.ceil(gameState.moves.length / 2) : "Loading position…"}</span><span>{myTurn ? "White/Black: " + (match.color === "w" ? "White" : "Black") + " to move" : "Waiting for opponent"}</span></div>
          {gameState?.drawOfferBy && <div className="online-draw-offer">{gameState.drawOfferBy === match.color ? "You offered a draw." : "Your opponent offered a draw."}</div>}
          <div className="online-controls">
            {gameState?.status === "active" && <>
              {gameState.drawOfferBy === opponentColor
                ? <><button className="secondary" onClick={() => sendAction({ type: "accept_draw" })}>Accept draw</button><button className="secondary" onClick={() => sendAction({ type: "decline_draw" })}>Decline</button></>
                : <button className="secondary" onClick={() => sendAction({ type: "offer_draw" })} disabled={Boolean(gameState.drawOfferBy)}><ArrowLeftRight size={15}/> Offer draw</button>}
              <button className="danger" onClick={resign}><Flag size={15}/> Resign</button>
            </>}
            {gameState?.status === "finished" && <button className="primary" onClick={startAnotherGame}><RefreshCw size={15}/> Find another opponent</button>}
            {!gameState && <span className="online-feedback">{feedback || "Connecting to your match…"}</span>}
          </div>
        </div>
        <aside className="online-side-panel">
          <div className="online-side-card"><h3><ShieldCheck size={17}/> Fair-play rules</h3><p>Every move is checked by the server. It enforces turns, legal moves, promotions and game results; the browser cannot declare a win by itself.</p></div>
          <div className="online-side-card"><h3><CheckCircle2 size={17}/> Game activity</h3>
            <div className="online-move-list">{gameState?.moves.length ? gameState.moves.slice(-12).map((move, index) => <span key={move.ply}><small>{move.ply}.</small>{move.san}</span>) : <small>Moves will appear here as the game progresses.</small>}</div>
          </div>
          <div className="online-side-card"><h3><Users size={17}/> Guest sessions</h3><p>Your match token is kept in this browser tab so a dropped connection can reconnect. Guest names are not verified identities.</p></div>
        </aside>
      </div>
      {gameState?.status === "finished" && <div className="online-feedback online-result"><CheckCircle2 size={16}/>{result}</div>}
    </div>}
  </section>;
}
