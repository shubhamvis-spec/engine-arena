import { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { RotateCcw, ChevronRight, GraduationCap, Target, Shield, Swords } from 'lucide-react';

type Track = 'Endgames' | 'Tactics' | 'Middlegames' | 'Solid setups';
type Lesson = { id: string; track: Track; level: 'Beginner' | 'Intermediate' | 'Advanced'; title: string; intro: string; ideas: string[]; plan: string[]; mistakes: string[]; drill: string; fen?: string };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const lessons: Lesson[] = [
  {id:'basic-mates',track:'Endgames',level:'Beginner',title:'Queen vs lone king',intro:'Learn to use your queen to restrict the enemy king, bring your own king closer, and deliver a safe checkmate.',ideas:['Use the queen to cut off ranks and files.','Bring your king close enough to support the mate.','Avoid stalemate: leave the opponent at least one legal move until the final check.'],plan:['Shrink the enemy king’s box step by step.','Use your king to take away escape squares.','Deliver mate with the queen protected by your king.'],mistakes:['Giving checks without reducing the king’s space.','Placing the queen too close and causing stalemate.','Trying to mate without king support.'],drill:'On the board, practise restricting the king before bringing your king forward.'},
  {id:'rook-mate',track:'Endgames',level:'Beginner',title:'Rook vs lone king',intro:'The rook creates a wall. Your king approaches while the rook cuts off the opposing king.',ideas:['Rook controls a rank or file.','Your king must help drive the enemy king to the edge.','Keep the rook safe from the king.'],plan:['Cut off the king with a rook move.','Bring your king closer.','Reduce the box and deliver a supported checkmate.'],mistakes:['Checking randomly from far away.','Allowing the enemy king to attack the rook.','Forgetting the rook needs room to manoeuvre.'],drill:'Practise building a rook wall and walking your king toward the centre.'},
  {id:'kp',track:'Endgames',level:'Beginner',title:'King and pawn vs king',intro:'The king is an active piece in pawn endings. Learn the square of the pawn, key squares, and when the king can escort promotion.',fen:'8/8/8/3k4/8/3K4/3P4/8 w - - 0 1',ideas:['The king usually leads the pawn.','Key squares determine whether the pawn can promote.','The square rule helps judge whether the defending king can catch a passer.'],plan:['Activate your king before pushing the pawn.','Use opposition to gain entry.','Advance only when the king supports the pawn.'],mistakes:['Pushing the pawn too early.','Ignoring the opponent king’s route.','Assuming every extra pawn wins.'],drill:'Explore king routes and pawn advances; notice how one tempo can change the result.'},
  {id:'opposition',track:'Endgames',level:'Intermediate',title:'Opposition and distant opposition',intro:'Opposition is a king-versus-king technique for gaining access to important squares. It is a means, not an automatic win.',fen:'8/8/8/3k4/8/3K4/8/8 w - - 0 1',ideas:['Direct opposition: kings face each other with one square between.','Distant opposition uses the same geometry across more squares.','The side not to move may hold the opposition.'],plan:['Count the squares between kings.','Use pawn moves as waiting moves when useful.','Step diagonally around the enemy king when the direct route is blocked.'],mistakes:['Treating opposition as a rule to follow blindly.','Moving the king to the edge without a purpose.','Forgetting the pawn structure determines the target squares.'],drill:'Move the kings and experiment with who gets the key square.'},
  {id:'passed-pawn',track:'Endgames',level:'Intermediate',title:'Passed pawns and outside passers',intro:'A passed pawn can distract the enemy king or force a promotion race. The king’s activity decides whether it is dangerous.',ideas:['A distant passer can pull the enemy king away.','Connected passers support each other.','A protected passer can tie down enemy pieces.'],plan:['Create a passer with a pawn break.','Use your king to support it.','Calculate the race before pushing.'],mistakes:['Pushing without counting tempi.','Ignoring the opponent’s passed pawn.','Exchanging into a lost pawn ending.'],drill:'Use the board to test which king can reach the pawn first.'},
  {id:'rook-activity',track:'Endgames',level:'Intermediate',title:'Rook activity and the seventh rank',intro:'In rook endings, activity often matters more than holding an extra pawn. Active rooks check, attack pawns, and cut off the king.',ideas:['Place the rook behind passed pawns.','Cut off the enemy king.','Use checks from the side or behind.'],plan:['Activate the rook before defending passive pawns.','Look for checks that improve the rook’s position.','Coordinate rook and king.'],mistakes:['Putting the rook passively in front of your own pawns.','Chasing pawns while allowing counterplay.','Exchanging active rooks into a worse pawn ending.'],drill:'Practise placing a rook behind a passed pawn and cutting off the king.'},
  {id:'lucena',track:'Endgames',level:'Advanced',title:'Lucena position: building a bridge',intro:'A classic winning rook ending: the stronger side uses the rook to shelter the king from checks while the pawn promotes.',ideas:['The king is in front of its pawn.','The rook creates a bridge against checking distance.','Precise coordination is essential.'],plan:['Centralise the king in front of the pawn.','Use the rook to prepare the bridge.','Advance the pawn when the rook shields the king.'],mistakes:['Advancing the pawn before the king is ready.','Allowing endless side checks.','Misplacing the rook so the king cannot escape.'],drill:'Set up a Lucena position on the board and rehearse the bridge-building idea.'},
  {id:'philidor',track:'Endgames',level:'Advanced',title:'Philidor position: drawing technique',intro:'The defender uses a third-rank rook barrier to stop the enemy king advancing, then switches to checking from behind when the pawn moves.',ideas:['Keep the defending king in front of the pawn.','Use the rook to deny the enemy king shelter.','Switch plans at the right moment.'],plan:['Hold the third rank while the pawn has not advanced too far.','When the pawn advances, move the rook behind it and check from distance.','Keep checking distance and avoid passive defence.'],mistakes:['Leaving the third rank too early.','Allowing the enemy king to shelter from checks.','Trading the rook without a clear draw.'],drill:'Practise the defensive setup and identify when to switch to checking from behind.'},
  {id:'minor-endings',track:'Endgames',level:'Advanced',title:'Bishop vs knight endings',intro:'Piece quality depends on pawn structure. Bishops thrive with play on both wings; knights can dominate closed positions and fixed colour complexes.',ideas:['Bishops prefer open positions and targets on both wings.','Knights need stable outposts and support squares.','Opposite-coloured bishops increase drawing chances in many positions.'],plan:['Place the bishop on an active diagonal.','Create a knight outpost that cannot be challenged by pawns.','Fix enemy pawns on the bishop’s colour when useful.'],mistakes:['Calling every bishop better than every knight.','Trading into an unfavourable minor-piece ending.','Ignoring king activity.'],drill:'Compare the same pawn structure with a bishop and with a knight.'},
  {id:'forks',track:'Tactics',level:'Beginner',title:'Forks and double attacks',intro:'A fork attacks two or more targets at once. Knights are famous for forks, but every piece can create a double attack.',ideas:['Look for checks that attack a second target.','A fork is strongest when both targets are valuable.','The opponent may have an in-between move.'],plan:['List checks, captures, and threats.','Check whether the forked piece can move with tempo.','Calculate the opponent’s best reply, not just the threat.'],mistakes:['Playing a fork that loses the attacking piece.','Ignoring a stronger counter-check.','Assuming every double attack wins material.'],drill:'Use the board to practise setting up a knight fork and checking all replies.'},
  {id:'pins',track:'Tactics',level:'Beginner',title:'Pins and skewers',intro:'A pin restricts a piece because moving it exposes a more valuable target. A skewer attacks a valuable piece that must move, exposing another behind it.',ideas:['Absolute pins involve the king.','Relative pins involve a queen or another valuable piece.','A skewer reverses the order: the front target is more valuable.'],plan:['Identify the line piece and the target behind it.','Add pressure with another attacker.','Exploit the pinned piece only when calculation confirms it.'],mistakes:['Assuming a pinned piece cannot move at all.','Attacking a pin without enough support.','Missing a tactical unpin.'],drill:'Explore line attacks and notice when moving the front piece is legal but costly.'},
  {id:'discovered',track:'Tactics',level:'Intermediate',title:'Discovered attacks and double check',intro:'Move one piece to uncover an attack from a piece behind it. A double check attacks the king with two pieces and must be answered by moving the king.',ideas:['The moving piece can create its own threat.','The rear piece may attack the queen or give check.','Double check is especially forcing.'],plan:['Find aligned pieces on files, ranks, and diagonals.','Look for a useful move by the front piece.','Calculate the discovered attack after the opponent responds to check.'],mistakes:['Moving the front piece without a tempo.','Overlooking a capture of the rear attacker.','Confusing a discovered attack with a double check.'],drill:'Look for rook-bishop and queen-bishop batteries on open lines.'},
  {id:'deflection',track:'Tactics',level:'Intermediate',title:'Deflection, decoy and overloaded defenders',intro:'Tactics often work by making a defender leave its job. Deflection pulls a piece away; a decoy lures it to a bad square; an overloaded piece has too many duties.',ideas:['Identify the defender of a key square or piece.','Create a forcing threat that distracts it.','Look for defenders with multiple responsibilities.'],plan:['Map what each defender protects.','Find a forcing check, capture, or threat.','Calculate what becomes undefended after the defender moves.'],mistakes:['Sacrificing without checking the follow-up.','Ignoring a second defender.','Assuming a defender is overloaded when it has a tactical resource.'],drill:'Trace which pieces defend each other and test a deflection idea.'},
  {id:'removal',track:'Tactics',level:'Advanced',title:'Remove the defender and interference',intro:'Remove the key defender by capture or distraction. Interference blocks a line between an important defender and the square it protects.',ideas:['The defender may be pinned, overloaded, or poorly placed.','Interference can break a rook or queen connection.','A quiet move may be stronger than an immediate check.'],plan:['Identify the critical defensive relationship.','Find a forcing way to disrupt it.','Calculate the resulting material balance and king safety.'],mistakes:['Removing a defender that was not essential.','Missing a recapture or zwischenzug.','Forcing the tactic when a positional move is stronger.'],drill:'Study the defensive links in the position before looking for a forcing move.'},
  {id:'mating',track:'Tactics',level:'Advanced',title:'Mating patterns and attacking calculation',intro:'Recognise recurring mating nets: back-rank, smothered, Greek gift ideas, and coordinated queen-rook attacks. Always calculate the defence.',ideas:['Restrict escape squares before delivering mate.','Bring more pieces into the attack.','A sacrifice is justified only when the continuation works.'],plan:['Count attackers and defenders near the king.','Identify escape squares and defensive resources.','Calculate forcing moves first, then quiet moves.'],mistakes:['Sacrificing because a pattern looks familiar.','Attacking with too few pieces.','Ignoring a queen trade or defensive intermezzo.'],drill:'Build a mating net by improving piece coordination, not by moving the queen alone.'},
  {id:'calculation',track:'Tactics',level:'Advanced',title:'Candidate moves and calculation discipline',intro:'Strong calculation is organised. Generate candidate moves, calculate forcing lines, and evaluate the final position rather than stopping at the first attractive move.',ideas:['Checks, captures, and direct threats are natural candidates.','Consider the opponent’s strongest reply at every step.','Evaluate king safety, material, and activity at the end.'],plan:['Choose two or three serious candidates.','Calculate forcing variations without moving the pieces.','Compare the resulting positions and blunder-check.'],mistakes:['Calculating only your own ideas.','Stopping one move too early.','Confusing a long variation with a good variation.'],drill:'Before moving on the board, say what the opponent’s best reply would be.'},
  {id:'pawn-structure',track:'Middlegames',level:'Beginner',title:'Pawn structure and pawn chains',intro:'Pawns define the long-term shape of the position. A pawn chain points toward the space where you may have more room to operate.',ideas:['Attack the base of a pawn chain.','Avoid creating permanent weaknesses without compensation.','Pawn breaks change the structure.'],plan:['Identify the pawn chain and its base.','Place pieces behind the pawn break.','Open the position when your pieces are better placed.'],mistakes:['Pushing pawns without a plan.','Attacking the head instead of the base.','Creating holes around your king.'],drill:'Inspect the centre and decide which pawn break would improve your pieces.'},
  {id:'good-bad-pieces',track:'Middlegames',level:'Beginner',title:'Good bishop, bad bishop and outposts',intro:'A piece is good when it has useful squares and targets. A knight outpost is a stable square, often supported by a pawn, that enemy pawns cannot easily challenge.',ideas:['Bishops like open diagonals and play on both wings.','Knights like stable central outposts.','A bad bishop is often blocked by its own pawns.'],plan:['Improve your worst-placed piece.','Create a stable outpost.','Open lines for your bishop when possible.'],mistakes:['Exchanging your best piece without reason.','Putting a knight on a square where a pawn can chase it.','Leaving a bad bishop passive.'],drill:'Find the worst piece and identify a route to improve it.'},
  {id:'open-files',track:'Middlegames',level:'Intermediate',title:'Open files and the seventh rank',intro:'Rooks belong on useful files. An open file gives access to targets, while a rook on the seventh rank can attack pawns and restrict the enemy king.',ideas:['A half-open file can be valuable even with one pawn remaining.','Double rooks when the file matters.','Entry squares are more important than occupying a file passively.'],plan:['Contest the open file.','Use a rook lift or double rooks when useful.','Invade only when the entry square is secure.'],mistakes:['Occupying a file with no target.','Allowing an exchange that removes your only active rook.','Ignoring counterplay on another file.'],drill:'Choose a file and plan how your rooks can enter the position.'},
  {id:'king-safety',track:'Middlegames',level:'Intermediate',title:'King safety and attacking the king',intro:'A kingside attack works when lines can open and enough pieces participate. The centre must be stable before you commit pawns near your king.',ideas:['Count attackers and defenders.','Open lines toward the king.','Keep an eye on central counterplay.'],plan:['Improve pieces toward the target.','Prepare pawn breaks that open files.','Bring the queen only when supporting pieces are ready.'],mistakes:['Launching a pawn storm with an unsafe king.','Attacking with only one or two pieces.','Ignoring a central break against your king.'],drill:'Identify the king’s escape squares and the pieces that can join an attack.'},
  {id:'prophylaxis',track:'Middlegames',level:'Advanced',title:'Prophylaxis and improving your worst piece',intro:'Good positional play includes understanding what the opponent wants. Prevent their plan, then improve your least active piece.',ideas:['Ask what your opponent would play next.','Prevent useful pawn breaks and piece routes.','Make improving moves that keep flexibility.'],plan:['Identify the opponent’s main idea.','Find a move that limits it without creating a weakness.','Improve the least active piece.'],mistakes:['Making a passive move without a concrete reason.','Preventing an imaginary threat.','Ignoring your own plan while reacting to everything.'],drill:'For each position, name the opponent’s threat before choosing your move.'},
  {id:'minority',track:'Middlegames',level:'Advanced',title:'Minority attack and isolated queen pawn',intro:'Pawn structures create recurring plans. The minority attack uses fewer queenside pawns to create a weakness; an isolated queen pawn offers activity in exchange for a long-term target.',ideas:['The b-pawn and c-pawn can attack a queenside majority.','An IQP gives space and piece activity but can become weak in an endgame.','Piece placement determines whether the structure is an asset or liability.'],plan:['Prepare b4-b5 in the minority attack.','With an IQP, use active pieces and timely breaks.','Exchange pieces when defending against the IQP.'],mistakes:['Starting the minority attack before development.','Blocking your own active pieces.','Entering an endgame with a weak isolated pawn.'],drill:'Identify the pawn majority and decide which pawn break creates a target.'},
  {id:'stonewall-attack',track:'Solid setups',level:'Beginner',title:'Stonewall Attack (White)',intro:'A setup built around pawns on f4, e3, d4 and c3, usually with Bd3, Nf3, and a kingside castled king. It gives a clear plan, but the dark squares can become weak.',ideas:['The pawn chain controls e5 and supports a kingside initiative.','The knight often aims for e5.','The dark-squared bishop can be a problem, so develop it before locking the structure when possible.'],plan:['Build the centre with d4, e3, and c3 when safe.','Develop Bd3, Nf3, and castle.','Use Ne5 as an outpost and prepare a kingside attack only when justified.'],mistakes:['Playing f4 before checking the centre.','Leaving the c1-bishop trapped.','Attacking automatically without checking Black’s central breaks.'],drill:'Practise the pawn structure and find the e5 outpost. Watch for ...c5 and ...e5 counterplay.'},
  {id:'stonewall-dutch',track:'Solid setups',level:'Intermediate',title:'Stonewall Dutch (Black)',intro:'Black forms a pawn chain with ...f5, ...e6, ...d5 and ...c6. It controls e4 and creates kingside attacking chances, but weakens e5 and the dark squares.',ideas:['The e4 square is a key outpost.','The light-squared bishop can be restricted by the pawn chain.','Black needs a plan to develop the c8-bishop.'],plan:['Develop the kingside pieces and castle.','Use ...Bd6, ...Ne4, and sometimes ...Qe7.','Seek ...c5 or ...e5 breaks when prepared.'],mistakes:['Building the wall without a plan for the light bishop.','Ignoring the e5 weakness.','Launching ...e5 before pieces are ready.'],drill:'Set up the pawn wall and identify the best square for each minor piece.'},
  {id:'colle',track:'Solid setups',level:'Beginner',title:'Colle System',intro:'A compact d4-e3-c3 setup with Nf3, Bd3 and Nbd2. White often prepares e4, but should adapt if Black challenges the centre early.',ideas:['The e4 break is a central goal.','The bishop on d3 can support kingside ideas.','The setup is solid but can become passive without a pawn break.'],plan:['Develop Nf3, e3, Bd3, and Nbd2.','Castle and prepare Re1.','Play e4 only when supported and tactically sound.'],mistakes:['Playing e4 too early.','Ignoring ...c5.','Making quiet moves without a central plan.'],drill:'Build the Colle formation and find a safe moment for e4.'},
  {id:'hedgehog',track:'Solid setups',level:'Advanced',title:'Hedgehog structure',intro:'A flexible compact structure, often with pawns on a6, b6, d6 and e6. Black gives space but keeps dynamic breaks such as ...b5 and ...d5.',ideas:['Compactness is not passivity.','Piece coordination and timing are crucial.','A well-timed pawn break can transform the position.'],plan:['Keep pieces flexible behind the pawn shell.','Watch for ...b5 or ...d5 breaks.','Use pressure on the c-file and long diagonals.'],mistakes:['Breaking too early.','Allowing White to fix weaknesses without counterplay.','Trading active pieces and remaining cramped.'],drill:'Identify which pawn break is possible and what preparation it needs.'},
  {id:'maroczy',track:'Solid setups',level:'Advanced',title:'Maróczy Bind',intro:'A space-gaining structure with White pawns on c4 and e4, restricting Black’s ...d5 and ...b5 breaks. White aims to keep control without becoming passive.',ideas:['The c4-e4 pawn duo controls d5.','Black seeks piece activity and timely pawn breaks.','White must maintain the bind and avoid unnecessary weaknesses.'],plan:['Develop behind the central pawns.','Use d3 and Be3 or g3 setups as appropriate.','Meet ...b5 and ...d5 with accurate calculation.'],mistakes:['Allowing a freeing break without resistance.','Overextending on the kingside.','Confusing space advantage with an automatic win.'],drill:'Explore how the c4 and e4 pawns restrict central squares.'},
  {id:'kings-indian-setup',track:'Solid setups',level:'Intermediate',title:'King’s Indian fianchetto setup',intro:'A flexible setup with ...Nf6, ...g6, ...Bg7 and ...O-O. It can lead to several openings, so the centre determines the correct plan.',ideas:['The bishop on g7 pressures the long diagonal.','The ...e5 and ...c5 breaks challenge the centre.','King safety comes before a premature kingside pawn storm.'],plan:['Complete the fianchetto and castle.','Choose ...e5 or ...c5 based on the centre.','If the centre closes, consider a kingside expansion.'],mistakes:['Playing ...f5 before the centre is stable.','Allowing a large centre without counterplay.','Ignoring queenside threats.'],drill:'Develop the fianchetto and decide which central break fits the position.'},
  {id:'slav-setup',track:'Solid setups',level:'Intermediate',title:'Slav triangle setup',intro:'The ...c6 and ...d5 pawn structure supports the centre while keeping the c8-bishop’s diagonal open. It is a sturdy structure with flexible development.',ideas:['The c8-bishop can develop before ...e6.','The triangle supports d5.','Black must still challenge White’s central space.'],plan:['Develop ...Nf6 and ...Bf5 or ...Bg4 when safe.','Use ...e6 to reinforce the centre when appropriate.','Prepare ...c5 or ...e5 breaks.'],mistakes:['Holding a pawn at the cost of development.','Closing the bishop in automatically.','Allowing White a free e4 break.'],drill:'Build the Slav triangle and compare ...Bf5 with ...e6.'}
];

const glyph = (piece: {type:string;color:string} | null) => piece ? ({wk:'♔',wq:'♕',wr:'♖',wb:'♗',wn:'♘',wp:'♙',bk:'♚',bq:'♛',br:'♜',bb:'♝',bn:'♞',bp:'♟︎'} as Record<string,string>)[piece.color+piece.type] : '';
type Ply = [string,string];
type Branch = { name:string; line:Ply[] };
const CORE_LINE: Ply[] = [
  ['e2e4','Claim the centre and open lines for development.'],
  ['e7e5','Black contests the centre symmetrically.'],
  ['g1f3','Develop with tempo by attacking e5.'],
  ['b8c6','Defend e5 and develop a piece.'],
  ['f1c4','Develop actively and target f7.'],
  ['g8f6','Black develops and attacks e4.'],
  ['d2d3','Support the centre and open the dark-squared bishop.'],
  ['f8c5','Black develops to an active diagonal.']
];
const FORK_FEN = '4k3/3q4/8/8/4N3/8/8/4K3 w - - 0 1';
const PIN_FEN = '3qk2r/ppp2ppp/2n1pn2/8/5B2/8/PPPP1PPP/RN1QKBNR w KQk - 0 1';
const SKEWER_FEN = '4q3/8/4k3/8/8/8/8/4R2K w - - 0 1';
const DISCOVERED_FEN = 'q6k/8/8/8/N7/8/8/R6K w - - 0 1';
const customLines: Record<string,Branch[]> = {
  kp:[{name:'King activity and pawn advance',line:[['d3c3','The king steps toward the centre and leads the pawn.'],['d5c5','The defending king approaches the pawn.'],['c3b3','Keep the king active and avoid rushing the pawn.'],['c5b5','The defending king mirrors the route.'],['d2d4','Advance only after improving the king’s position.']] }],
  opposition:[{name:'Distant opposition demonstration',line:[['d3c3','White changes the file while keeping the kings separated.'],['d5c5','Black mirrors the king move.'],['c3b3','White tries another route toward the key squares.'],['c5b5','Black maintains the opposition idea.']]}],
  forks: [
    {name:'Main line · king steps away',line:[['e4f6','Nf6+ checks the king and attacks the queen on d7 at the same time.'],['e8f8','The king moves out of check; the queen remains attacked.'],['f6d7','Nxd7 wins the queen. The knight fork has gained decisive material.']]},
    {name:'Variation · king steps to e7',line:[['e4f6','Nf6+ checks the king and attacks the queen.'],['e8e7','The king chooses a different legal escape square.'],['f6d7','Nxd7 wins the queen because the knight is protected by neither king nor queen.']]}
  ],
  pins: [
    {name:'Main line · maintain the pin',line:[['f4g5','Bg5 pins the f6-knight to the queen on d8 along the diagonal.'],['h7h6','Black asks the bishop to decide.'],['g5h4','Bh4 keeps the pressure and preserves the pin.']]},
    {name:'Variation · break the pin',line:[['f4g5','Bg5 creates a relative pin against the queen.'],['f8e7','Be7 interposes and breaks the pin.'],['g5h4','White retreats while keeping the bishop active.']]}
  ],
  discovered: [
    {name:'Main line · reveal the rook',line:[['a4b6','Nb6 moves the blocker and reveals the rook’s attack on the queen along the a-file.'],['a8b8','The queen leaves the rook’s line. White has gained a tempo and improved the knight.']]},
    {name:'Variation · queen retreats to c8',line:[['a4b6','Nb6 uncovers the rook’s attack on the queen.'],['a8c8','Qc8 escapes the a-file. The discovered attack has forced the queen to move.']]}
  ],
  skewer: [
    {name:'Main line · win the queen',line:[['e1e4','Re4+ checks the king and attacks the queen behind it on e8.'],['e6f5','The king must leave the check, exposing the queen.'],['e4e8','Rxe8 wins the queen. This is a rook skewer.']]},
    {name:'Variation · king moves to d6',line:[['e1e4','Re4+ checks the king and attacks the queen behind it.'],['e6d6','The king moves away from the rook’s line.'],['e4e8','Rxe8 captures the exposed queen.']]}
  ]
};
const lineFor = (lesson:Lesson, branchIndex=0): Branch => {
  const branches=customLines[lesson.id];
  if(branches) return branches[Math.min(branchIndex,branches.length-1)];
  return {name:'Model demonstration',line:CORE_LINE};
};
function resolveLine(fen:string,line:Ply[]):Ply[] {
  const game=new Chess(fen);
  const valid:Ply[]=[];
  for(const [uci,explanation] of line){
    const move=game.moves({verbose:true}).find(m=>m.from+m.to+(m.promotion||'')===uci);
    if(!move) break;
    game.move({from:move.from,to:move.to,promotion:move.promotion});
    valid.push([uci,explanation]);
  }
  return valid;
}
function ChessPhaseTrainer() {
  const [track,setTrack] = useState<Track>('Endgames');
  const [level,setLevel] = useState('All');
  const [activeId,setActiveId] = useState('basic-mates');
  const [fen,setFen] = useState(START);
  const [history,setHistory] = useState<string[]>([START]);
  const [ply,setPly] = useState(0);
  const [guided,setGuided] = useState(true);
  const [branchIndex,setBranchIndex] = useState(0);
  const [selected,setSelected] = useState<Square|null>(null);
  const [promotion,setPromotion] = useState<{from:Square;to:Square}|null>(null);
  const [feedback,setFeedback] = useState('Choose a lesson, then follow the highlighted model moves or explore any legal move.');
  const active = lessons.find(item=>item.id===activeId) || lessons[0];
  const startFen=active.id==='forks'?FORK_FEN:active.id==='pins'?PIN_FEN:active.id==='skewer'?SKEWER_FEN:active.id==='discovered'?DISCOVERED_FEN:(active.fen||START);
  const branchList=customLines[active.id]||[{name:'Model demonstration',line:CORE_LINE}];
  const branch=branchList[Math.min(branchIndex,branchList.length-1)];
  const modelLine=useMemo(()=>resolveLine(startFen,branch.line),[startFen,branch]);
  const boardGame = useMemo(()=>{try{return new Chess(fen)}catch{return new Chess(startFen)}},[fen,startFen]);
  const legalMoves=boardGame.moves({verbose:true});
  const nextMove=guided?modelLine[ply]:undefined;
  const nextHint=nextMove?legalMoves.find(m=>m.from+m.to+(m.promotion||'')===nextMove[0]):undefined;
  const legalTargets=selected?legalMoves.filter(m=>m.from===selected).map(m=>m.to):[];
  const ended=boardGame.isGameOver();
  const filtered = lessons.filter(item=>item.track===track && (level==='All'||item.level===level));
  function resetBoard(id=activeId,branchNo=0){
    const item=lessons.find(x=>x.id===id)||lessons[0];
    const start=item.id==='forks'?FORK_FEN:item.id==='pins'?PIN_FEN:item.id==='skewer'?SKEWER_FEN:item.id==='discovered'?DISCOVERED_FEN:(item.fen||START);
    setActiveId(id);setBranchIndex(branchNo);setFen(start);setHistory([start]);setPly(0);setGuided(true);setSelected(null);setPromotion(null);setFeedback(item.drill);
  }
  function play(from:Square,to:Square,promote='q'){
    if(ended)return;
    const game=new Chess(fen);
    let move;
    try{move=game.move({from,to,promotion:promote});}catch{move=null;}
    if(!move){setFeedback('That move is not legal. Choose a highlighted destination.');return;}
    const uci=move.from+move.to+(move.promotion||'');
    const follows=guided&&modelLine[ply]?.[0]===uci;
    setFen(game.fen());setHistory(old=>[...old.slice(0,ply+1),game.fen()]);setPly(value=>value+1);setSelected(null);setPromotion(null);
    if(follows)setFeedback(modelLine[ply][1]);
    else {setGuided(false);setFeedback('Free practice: that legal move leaves the model line. You can continue playing or restart the lesson.');}
  }
  function clickSquare(square:Square){
    if(promotion||ended)return;
    const piece=boardGame.get(square);
    if(selected){
      const candidates=legalMoves.filter(m=>m.from===selected&&m.to===square);
      if(candidates.length){
        if(candidates.some(m=>m.promotion)){setPromotion({from:selected,to:square});return;}
        play(selected,square);return;
      }
    }
    if(piece&&piece.color===boardGame.turn()){setSelected(square);setFeedback('Selected '+square+'. Choose a highlighted legal destination.');}
    else {setSelected(null);setFeedback('Select a piece belonging to the side to move, then choose a highlighted square.');}
  }
  function next(){
    if(!nextMove||!nextHint||ended){setFeedback(ended?'This position is finished. Restart to replay the lesson.':'The model line is complete. Continue in free practice.');return;}
    play(nextHint.from,nextHint.to,nextHint.promotion||'q');
  }
  function back(){
    if(ply<=0)return;
    const previous=history[ply-1];
    setFen(previous);setHistory(old=>old.slice(0,-1));setPly(value=>value-1);setGuided(true);setSelected(null);setPromotion(null);
    setFeedback(ply-1===0?active.drill:modelLine[ply-2]?.[1]||'Previous position restored.');
  }
  const moveRows=useMemo(()=>{
    const game=new Chess(startFen);
    return modelLine.map(([uci,explanation],index)=>{
      const move=game.moves({verbose:true}).find(m=>m.from+m.to+(m.promotion||'')===uci);
      if(!move)return {index,label:'?',explanation};
      const moveNo=Math.floor(index/2)+1;const label=(index%2===0?moveNo+'.':moveNo+'…')+' '+move.san;
      game.move({from:move.from,to:move.to,promotion:move.promotion});
      return {index,label,explanation};
    });
  },[startFen,modelLine]);
  return <section className="phase-academy">
    <div className="phase-head"><div><div className="eyebrow">COMPLETE YOUR CHESS TOOLKIT</div><h3>Endgame · Tactics · Middlegame Academy</h3><p>Follow a model line, see the next move highlighted, study the explanation, and explore legal alternatives.</p></div><span className="phase-total">{lessons.length} guided lessons</span></div>
    <div className="phase-tabs">{(['Endgames','Tactics','Middlegames','Solid setups'] as Track[]).map((name,i)=><button key={name} className={track===name?'active':''} onClick={()=>{setTrack(name);setLevel('All');const first=lessons.find(x=>x.track===name);if(first)resetBoard(first.id,0);}}>{i===0?<Target size={15}/>:i===1?<Swords size={15}/>:i===2?<GraduationCap size={15}/>:<Shield size={15}/>} {name}</button>)}</div>
    <div className="phase-filters"><span>{filtered.length} lessons</span><select value={level} onChange={e=>{setLevel(e.target.value);const first=lessons.find(x=>x.track===track&&(e.target.value==='All'||x.level===e.target.value));if(first)resetBoard(first.id,0);}}><option>All</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></div>
    <div className="phase-layout">
      <div className="phase-library">{filtered.map(item=><button key={item.id} className={'phase-choice '+(activeId===item.id?'active':'')} onClick={()=>resetBoard(item.id,0)}><span><b>{item.title}</b><small>{item.level}</small></span><ChevronRight size={15}/></button>)}</div>
      <div className="phase-main">
        <article className="phase-theory"><div className="phase-meta"><span>{active.track}</span><span>{active.level}</span></div><h4>{active.title}</h4><p>{active.intro}</p><div className="phase-columns"><div><h5>Key ideas</h5><ul>{active.ideas.map(x=><li key={x}>{x}</li>)}</ul></div><div><h5>Practical plan</h5><ul>{active.plan.map(x=><li key={x}>{x}</li>)}</ul></div></div><div className="phase-warning"><b>Common mistakes</b><ul>{active.mistakes.map(x=><li key={x}>{x}</li>)}</ul></div></article>
        <article className="phase-board-card">
          <div className="phase-board-head"><div><b>Guided training board</b><small>{boardGame.turn()==='w'?'White':'Black'} to move · {boardGame.isCheck()?'Check · ':''}{guided?'Model line':'Free practice'}</small></div><button onClick={()=>resetBoard()}><RotateCcw size={14}/> Restart</button></div>
          <div className="phase-board">{Array.from({length:64},(_,index)=>{const file='abcdefgh'[index%8];const rank=8-Math.floor(index/8);const square=(file+rank) as Square;const piece=boardGame.get(square);const target=legalTargets.includes(square);const hintSquare=!!nextHint&&(nextHint.from===square||nextHint.to===square);return <button key={square} className={'phase-square '+((index+Math.floor(index/8))%2===0?'light':'dark')+(selected===square?' selected':'')+(target?' target':'')+(hintSquare?' hint':'')} onClick={()=>clickSquare(square)} aria-label={square+(piece?' '+piece.color+' '+piece.type:'')}>{glyph(piece)}{file==='a'&&<i>{rank}</i>}{rank===1&&<em>{file}</em>}</button>})}</div>
          {promotion&&<div className="phase-promotion"><b>Promote to</b>{(['q','r','b','n'] as const).map(p=><button key={p} onClick={()=>play(promotion.from,promotion.to,p)}>{({q:'Queen',r:'Rook',b:'Bishop',n:'Knight'})[p]}</button>)}<button onClick={()=>setPromotion(null)}>Cancel</button></div>}
          <div className="phase-board-actions"><button disabled={ply===0} onClick={back}>← Back</button><button disabled={!nextHint||!nextMove||ended} onClick={next}><ChevronRight size={14}/> Next move</button><button onClick={()=>resetBoard()}>Restart</button><span>{ended?(boardGame.isCheckmate()?'Checkmate':boardGame.isStalemate()?'Stalemate':'Draw'):feedback}</span></div>
          <div className="phase-variation-row"><label htmlFor="phase-variation">Variation</label><select id="phase-variation" value={branchIndex} onChange={e=>resetBoard(activeId,Number(e.target.value))}>{branchList.map((item,index)=><option key={item.name} value={index}>{item.name}</option>)}</select><span>{Math.min(ply,modelLine.length)} / {modelLine.length} plies</span></div>
          <div className="phase-move-list"><div className="phase-move-heading"><b>Model moves & explanations</b><small>{branch.name}</small></div>{moveRows.map(row=><button key={row.index} className={'phase-move-row '+(row.index<ply?'played':'')+(row.index===ply?' current':'')} onClick={()=>{const game=new Chess(startFen);for(let i=0;i<=row.index;i++){const uci=modelLine[i]?.[0];const move=game.moves({verbose:true}).find(m=>m.from+m.to+(m.promotion||'')===uci);if(move)game.move({from:move.from,to:move.to,promotion:move.promotion});}setFen(game.fen());setHistory([startFen,...modelLine.slice(0,row.index+1).map((_,i)=>{const g=new Chess(startFen);for(let j=0;j<=i;j++){const m=g.moves({verbose:true}).find(x=>x.from+x.to+(x.promotion||'')===modelLine[j][0]);if(m)g.move({from:m.from,to:m.to,promotion:m.promotion});}return g.fen();})]);setPly(row.index+1);setGuided(true);setSelected(null);setFeedback(row.explanation);}}><b>{row.label}</b><span>{row.explanation}</span></button>)}</div>
          <div className="phase-feedback" role="status">{nextMove&&nextHint?'Next: '+moveRows[ply]?.label+' — '+nextMove[1]:ended?'Game finished.':guided?'Model line complete. Continue in free practice.':'Free practice — select a piece, then a highlighted destination.'}</div>
          <p className="phase-drill"><b>Try this:</b> {active.drill}</p>
        </article>
      </div>
    </div>
    <p className="phase-footnote">The tactical demonstration positions are teaching examples. Other lessons use a model development line alongside the concept notes; use the board to practise legal alternatives.</p>
  </section>;
}
export default ChessPhaseTrainer;
