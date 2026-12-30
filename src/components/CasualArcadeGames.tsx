import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Brain,
  Cpu,
  Gamepad2,
  Grid3X3,
  KeyRound,
  RotateCcw,
  Users,
} from 'lucide-react';

type GameKey = 'tictactoe' | 'guess' | 'memory' | 'connect4';

/* ============================================================================
   1. ANIMATED PENCIL TIC-TAC-TOE (TWO-SEATED TABLE PERSPECTIVE)
============================================================================ */

interface PencilCellProps {
  value: 'X' | 'O' | null;
  isWinningCell: boolean;
  isLatest: boolean;
  disabled: boolean;
  onClick: () => void;
  borderClasses: string;
}

const PencilCell: React.FC<PencilCellProps> = ({
  value,
  isWinningCell,
  isLatest,
  disabled,
  onClick,
  borderClasses,
}) => {
  const [progress, setProgress] = useState<number>(value ? 1 : 0);
  const prevValRef = useRef<'X' | 'O' | null>(value);

  useEffect(() => {
    if (!value) {
      prevValRef.current = null;
      setProgress(0);
      return;
    }
    if (prevValRef.current !== value) {
      prevValRef.current = value;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setProgress(1);
        return;
      }

      setProgress(0);
      const start = performance.now();
      const duration = value === 'X' ? 440 : 420;
      let rafId = 0;

      const tick = (now: number) => {
        const elapsed = now - start;
        const p = Math.min(1, elapsed / duration);
        setProgress(p);
        if (p < 1) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }
    return undefined;
  }, [value]);

  // Compute exact pixel-locked stroke lengths & pencil tip coordinates in 100x100 SVG space
  const xLineLen = Math.hypot(56, 56); // ~79.196
  const oCircumference = 2 * Math.PI * 28; // ~175.929

  let tipX = 50;
  let tipY = 50;
  let showPencil = false;

  if (value && progress > 0 && progress < 1) {
    showPencil = true;
    if (value === 'X') {
      if (progress <= 0.5) {
        const t1 = progress * 2;
        tipX = 22 + 56 * t1;
        tipY = 22 + 56 * t1;
      } else {
        const t2 = (progress - 0.5) * 2;
        tipX = 78 - 56 * t2;
        tipY = 22 + 56 * t2;
      }
    } else {
      const theta = -Math.PI / 2 + progress * Math.PI * 2;
      tipX = 50 + 28 * Math.cos(theta);
      tipY = 50 + 28 * Math.sin(theta);
    }
  }

  const xStroke1Progress = value === 'X' ? Math.min(1, progress * 2) : 0;
  const xStroke2Progress = value === 'X' ? Math.max(0, (progress - 0.5) * 2) : 0;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={value ? `Cell ${value}` : 'Empty cell'}
      className={`relative h-24 sm:h-28 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${borderClasses} ${
        isWinningCell
          ? 'bg-amber-100/75'
          : isLatest
            ? 'bg-amber-50/40'
            : !disabled
              ? 'hover:bg-slate-900/[0.03] cursor-pointer'
              : 'cursor-default'
      }`}
    >
      <svg viewBox="0 0 100 100" className="w-20 h-20 overflow-visible">
        {value === 'X' && (
          <g strokeLinecap="round">
            <line
              x1="22"
              y1="22"
              x2="78"
              y2="78"
              stroke="#1d4ed8"
              strokeWidth="7.5"
              strokeDasharray={xLineLen}
              strokeDashoffset={xLineLen * (1 - xStroke1Progress)}
            />
            {xStroke2Progress > 0 && (
              <line
                x1="78"
                y1="22"
                x2="22"
                y2="78"
                stroke="#1d4ed8"
                strokeWidth="7.5"
                strokeDasharray={xLineLen}
                strokeDashoffset={xLineLen * (1 - xStroke2Progress)}
              />
            )}
          </g>
        )}

        {value === 'O' && (
          <circle
            cx="50"
            cy="50"
            r="28"
            fill="none"
            stroke="#dc2626"
            strokeWidth="7.5"
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
            strokeDasharray={oCircumference}
            strokeDashoffset={oCircumference * (1 - progress)}
          />
        )}

        {/* Animated Wooden Sketching Pencil */}
        {showPencil && (
          <g transform={`translate(${tipX}, ${tipY}) rotate(34)`}>
            {/* Shadow */}
            <ellipse cx="4" cy="3" rx="6" ry="2.2" fill="rgba(15,23,42,0.16)" />
            {/* Pencil wood cone & graphite tip */}
            <polygon points="0,0 -4.5,-13 4.5,-13" fill="#fde68a" stroke="#78350f" strokeWidth="1" />
            <polygon points="0,0 -1.8,-5 1.8,-5" fill="#1e293b" />
            {/* Pencil body */}
            <rect
              x="-4.5"
              y="-48"
              width="9"
              height="35"
              rx="1.5"
              fill={value === 'X' ? '#2563eb' : '#ef4444'}
              stroke="#1e293b"
              strokeWidth="1.2"
            />
            {/* Highlight stripe */}
            <rect x="-1.5" y="-47" width="3" height="33" fill="rgba(255,255,255,0.28)" />
            {/* Metal ferrule & eraser */}
            <rect x="-4.5" y="-53" width="9" height="5" fill="#cbd5e1" stroke="#475569" strokeWidth="1" />
            <rect x="-4.5" y="-59" width="9" height="6" rx="2" fill="#fda4af" stroke="#9f1239" strokeWidth="1" />
          </g>
        )}
      </svg>
    </button>
  );
};

const WIN_LINES: Array<[number, number, number]> = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const WIN_COORDS: Record<number, { x1: number; y1: number; x2: number; y2: number }> = {
  0: { x1: 12, y1: 50, x2: 288, y2: 50 },
  1: { x1: 12, y1: 150, x2: 288, y2: 150 },
  2: { x1: 12, y1: 250, x2: 288, y2: 250 },
  3: { x1: 50, y1: 12, x2: 50, y2: 288 },
  4: { x1: 150, y1: 12, x2: 150, y2: 288 },
  5: { x1: 250, y1: 12, x2: 250, y2: 288 },
  6: { x1: 18, y1: 18, x2: 282, y2: 282 },
  7: { x1: 282, y1: 18, x2: 18, y2: 282 },
};

const TicTacToeGame: React.FC = () => {
  const [board, setBoard] = useState<Array<'X' | 'O' | null>>(Array(9).fill(null));
  const [vsCpu, setVsCpu] = useState(true);
  const [smartCpu, setSmartCpu] = useState(true);
  const [xTurn, setXTurn] = useState(true);
  const [cpuThinking, setCpuThinking] = useState(false);
  const [lastMoveIdx, setLastMoveIdx] = useState<number | null>(null);
  const [scores, setScores] = useState<{ x: number; o: number; draw: number }>({
    x: 0,
    o: 0,
    draw: 0,
  });
  const roundScoredRef = useRef(false);

  const evalBoard = (b: Array<'X' | 'O' | null>) => {
    for (let i = 0; i < WIN_LINES.length; i++) {
      const [a, c, d] = WIN_LINES[i];
      if (b[a] && b[a] === b[c] && b[a] === b[d]) {
        return { winner: b[a] as 'X' | 'O', lineIndex: i, lineCells: [a, c, d] };
      }
    }
    if (b.every(Boolean)) {
      return { winner: 'DRAW' as const, lineIndex: -1, lineCells: [] as number[] };
    }
    return { winner: null, lineIndex: -1, lineCells: [] as number[] };
  };

  const { winner, lineIndex, lineCells } = evalBoard(board);

  useEffect(() => {
    if (winner && !roundScoredRef.current) {
      roundScoredRef.current = true;
      setScores((prev) => ({
        x: prev.x + (winner === 'X' ? 1 : 0),
        o: prev.o + (winner === 'O' ? 1 : 0),
        draw: prev.draw + (winner === 'DRAW' ? 1 : 0),
      }));
    }
  }, [winner]);

  const pickCpuMove = (b: Array<'X' | 'O' | null>): number => {
    const empty = b.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
    if (empty.length === 0) return -1;

    // 1. Win if possible
    for (const i of empty) {
      const copy = [...b];
      copy[i] = 'O';
      if (evalBoard(copy).winner === 'O') return i;
    }
    // 2. Block X from winning
    for (const i of empty) {
      const copy = [...b];
      copy[i] = 'X';
      if (evalBoard(copy).winner === 'X') return i;
    }
    // 3. Tactical center/corner if Smart CPU is active
    if (smartCpu) {
      if (b[4] === null) return 4;
      const corners = [0, 2, 6, 8].filter((i) => b[i] === null);
      if (corners.length > 0) {
        return corners[Math.floor(Math.random() * corners.length)];
      }
    }
    return empty[Math.floor(Math.random() * empty.length)] ?? -1;
  };

  const resetRound = () => {
    roundScoredRef.current = false;
    setCpuThinking(false);
    setBoard(Array(9).fill(null));
    setXTurn(true);
    setLastMoveIdx(null);
  };

  const handleCell = (idx: number) => {
    if (board[idx] || winner || cpuThinking) return;

    if (vsCpu) {
      const next = [...board];
      next[idx] = 'X';
      setBoard(next);
      setLastMoveIdx(idx);

      const afterPlayer = evalBoard(next);
      if (!afterPlayer.winner) {
        setCpuThinking(true);
        window.setTimeout(() => {
          setBoard((latest) => {
            if (evalBoard(latest).winner) return latest;
            const cpuIdx = pickCpuMove(latest);
            if (cpuIdx === -1) return latest;
            const afterCpu = [...latest];
            afterCpu[cpuIdx] = 'O';
            setLastMoveIdx(cpuIdx);
            return afterCpu;
          });
          setCpuThinking(false);
        }, 560);
      }
    } else {
      const next = [...board];
      next[idx] = xTurn ? 'X' : 'O';
      setBoard(next);
      setLastMoveIdx(idx);
      setXTurn(!xTurn);
    }
  };

  const activeTurn: 'X' | 'O' | null = winner ? null : vsCpu ? (cpuThinking ? 'O' : 'X') : xTurn ? 'X' : 'O';
  const winStroke = lineIndex >= 0 ? WIN_COORDS[lineIndex] : null;

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Top Controls & Scoreboard */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setVsCpu(!vsCpu);
              resetRound();
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold flex items-center gap-1.5"
          >
            {vsCpu ? <Cpu className="w-3.5 h-3.5 text-blue-600" /> : <Users className="w-3.5 h-3.5 text-indigo-600" />}
            {vsCpu ? 'Mode: vs CPU' : 'Mode: 2 Players'}
          </button>
          {vsCpu && (
            <button
              type="button"
              onClick={() => {
                setSmartCpu(!smartCpu);
                resetRound();
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium"
            >
              AI: {smartCpu ? 'Tactical' : 'Relaxed'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <span className="text-blue-700 font-bold">You (X): {scores.x}</span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-600 font-semibold">Draw: {scores.draw}</span>
          <span className="text-slate-400">·</span>
          <span className="text-red-600 font-bold">{vsCpu ? 'Opponent' : 'Player'} (O): {scores.o}</span>
        </div>

        <button
          type="button"
          onClick={resetRound}
          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-800"
        >
          <RotateCcw className="w-3.5 h-3.5" /> New Round
        </button>
      </div>

      {/* Table Scene: Front Opponent (O) -> Sketchbook Grid -> Back / Foreground Player (X) */}
      <div className="relative rounded-2xl border border-amber-900/20 bg-gradient-to-b from-amber-900/10 via-amber-800/15 to-stone-900/15 p-4 sm:p-6 overflow-hidden select-none">
        {/* FRONT / ACROSS THE TABLE PLAYER (O) */}
        <div className="flex flex-col items-center justify-center mb-3">
          <motion.div
            animate={
              activeTurn === 'O'
                ? { y: [0, 5, 0], scale: 1.03 }
                : winner === 'O'
                  ? { y: [0, -6, 0, -4, 0] }
                  : { y: [0, 1.5, 0] }
            }
            transition={{
              duration: activeTurn === 'O' ? 0.65 : 2.6,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            className="flex flex-col items-center"
          >
            {/* Seated Opposite Character (Facing You Across Desk) */}
            <svg viewBox="0 0 140 78" className="w-32 h-20 drop-shadow-sm">
              {/* Chair backrest behind them */}
              <rect x="44" y="8" width="52" height="36" rx="10" fill="#334155" />
              {/* Shoulders / Jacket */}
              <path
                d="M 28 74 C 30 46, 110 46, 112 74 Z"
                fill={activeTurn === 'O' ? '#dc2626' : '#475569'}
              />
              {/* Collar */}
              <polygon points="60,48 70,58 80,48" fill="#f8fafc" />
              {/* Head */}
              <circle cx="70" cy="30" r="16" fill="#fed7aa" stroke="#7c2d12" strokeWidth="1.5" />
              {/* Hair */}
              <path d="M 54 27 C 55 12, 85 12, 86 27 C 81 20, 59 20, 54 27 Z" fill="#1e293b" />
              {/* Eyes looking toward paper */}
              <circle cx="64.5" cy="31" r="1.8" fill="#0f172a" />
              <circle cx="75.5" cy="31" r="1.8" fill="#0f172a" />
              <path d="M 65 37 Q 70 40 75 37" fill="none" stroke="#9a3412" strokeWidth="1.6" strokeLinecap="round" />
              {/* Right hand leaning in with Red O Pencil when O's turn */}
              <motion.g
                animate={
                  activeTurn === 'O'
                    ? { x: [0, -6, 4, 0], y: [0, 6, 3, 0] }
                    : { x: 0, y: 0 }
                }
                transition={{ duration: 0.7, repeat: activeTurn === 'O' ? Infinity : 0 }}
              >
                <circle cx="102" cy="64" r="6" fill="#fed7aa" stroke="#7c2d12" strokeWidth="1.2" />
                <line x1="102" y1="64" x2="88" y2="75" stroke="#ef4444" strokeWidth="3.5" strokeLinecap="round" />
              </motion.g>
            </svg>
            <div className="text-xs font-semibold text-slate-800 bg-white/90 px-3 py-1 rounded-md border border-slate-200 shadow-sm -mt-1">
              {vsCpu ? 'Opponent (O)' : 'Player 2 (O)'}
              <span aria-hidden="true"> · </span>
              <span className={activeTurn === 'O' ? 'text-red-600 font-bold' : 'text-slate-500'}>
                {winner === 'O'
                  ? 'Won with Pencil!'
                  : activeTurn === 'O'
                    ? 'Sketching O...'
                    : 'Waiting'}
              </span>
            </div>
          </motion.div>
        </div>

        {/* CENTER SKETCHBOOK PAPER SHEET */}
        <div className="relative max-w-[330px] mx-auto bg-[#fffdf7] rounded-xl border border-amber-200 shadow-lg p-4">
          {/* Paper Top Binding Margin Line */}
          <div className="flex items-center justify-between text-[11px] text-slate-500 border-b border-blue-200/70 pb-2 mb-3">
            <span className="font-semibold text-slate-700">
              {winner === 'DRAW'
                ? 'Match Drawn — Fair Game'
                : winner
                  ? `Winner: ${winner === 'X' ? 'You (X)' : vsCpu ? 'Opponent (O)' : 'Player 2 (O)'}`
                  : activeTurn === 'X'
                    ? 'Your Turn — Sketch X'
                    : 'Opponent Turn — Sketching O...'}
            </span>
            <span className="font-mono text-slate-400">3×3 Sketch</span>
          </div>

          {/* 3x3 Ruled Pencil Grid */}
          <div className="relative grid grid-cols-3">
            {board.map((cell, idx) => {
              const row = Math.floor(idx / 3);
              const col = idx % 3;
              const borderClasses = `${col < 2 ? 'border-r-2 border-slate-700/75' : ''} ${
                row < 2 ? 'border-b-2 border-slate-700/75' : ''
              }`;
              return (
                <PencilCell
                  key={idx}
                  value={cell}
                  isWinningCell={lineCells.includes(idx)}
                  isLatest={lastMoveIdx === idx}
                  disabled={Boolean(cell || winner || cpuThinking)}
                  onClick={() => handleCell(idx)}
                  borderClasses={borderClasses}
                />
              );
            })}

            {/* Animated Winning Strike-through Line */}
            {winStroke && (
              <svg
                viewBox="0 0 300 300"
                className="pointer-events-none absolute inset-0 w-full h-full"
              >
                <motion.line
                  x1={winStroke.x1}
                  y1={winStroke.y1}
                  x2={winStroke.x2}
                  y2={winStroke.y2}
                  stroke={winner === 'X' ? '#1d4ed8' : '#dc2626'}
                  strokeWidth="8"
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 0.95 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                />
              </svg>
            )}
          </div>
        </div>

        {/* BACK / FOREGROUND PLAYER (X - SITTING ON YOUR SIDE OF THE TABLE) */}
        <div className="flex flex-col items-center justify-center mt-3">
          <motion.div
            animate={
              activeTurn === 'X'
                ? { y: [0, -4, 0] }
                : winner === 'X'
                  ? { y: [0, -7, 0] }
                  : { y: 0 }
            }
            transition={{
              duration: activeTurn === 'X' ? 1.4 : 0.9,
              repeat: activeTurn === 'X' || winner === 'X' ? Infinity : 0,
              ease: 'easeInOut',
            }}
            className="flex flex-col items-center"
          >
            <div className="text-xs font-semibold text-slate-800 bg-white/95 px-3 py-1 rounded-md border border-slate-200 shadow-sm mb-1 z-10">
              You (Player X · Back Side)
              <span aria-hidden="true"> · </span>
              <span className={activeTurn === 'X' ? 'text-blue-700 font-bold' : 'text-slate-500'}>
                {winner === 'X'
                  ? 'Victory!'
                  : activeTurn === 'X'
                    ? 'Tap Any Box to Draw X'
                    : 'Waiting'}
              </span>
            </div>

            {/* Over-the-Shoulder Seated Foreground Character (Looking Across the Desk) */}
            <svg viewBox="0 0 180 76" className="w-40 h-16 drop-shadow-sm">
              {/* Desk edge overlap subtle shadow */}
              <path
                d="M 28 76 C 34 38, 146 38, 152 76 Z"
                fill={activeTurn === 'X' ? '#1d4ed8' : '#334155'}
              />
              {/* Back of Head & Hair (Seated on near/back edge looking at board) */}
              <circle cx="90" cy="34" r="19" fill="#1e293b" />
              <path d="M 74 42 Q 90 48 106 42" fill="none" stroke="#334155" strokeWidth="2" />
              {/* Right forearm reaching forward with Blue Pencil */}
              <motion.g
                animate={
                  activeTurn === 'X'
                    ? { y: [0, -6, 0], x: [0, -3, 0] }
                    : { y: 2, x: 0 }
                }
                transition={{ duration: 1.1, repeat: activeTurn === 'X' ? Infinity : 0 }}
              >
                <path
                  d="M 134 74 L 122 44"
                  stroke="#fed7aa"
                  strokeWidth="11"
                  strokeLinecap="round"
                />
                <line
                  x1="122"
                  y1="44"
                  x2="112"
                  y2="20"
                  stroke="#2563eb"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <polygon points="112,20 109,13 115,15" fill="#1e293b" />
              </motion.g>
            </svg>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   2. CODE GUESS (CIPHER MASTERMIND - 4 OR 5 DIGIT)
============================================================================ */

function makeSecretCode(len: number): string {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].sort(
    () => Math.random() - 0.5
  );
  return digits.slice(0, len).join('');
}

const CodeGuessGame: React.FC = () => {
  const [codeLen, setCodeLen] = useState<4 | 5>(4);
  const [secret, setSecret] = useState(() => makeSecretCode(4));
  const [input, setInput] = useState('');
  const [attempts, setAttempts] = useState<Array<{ guess: string; exact: number; close: number }>>([]);
  const [solved, setSolved] = useState(false);
  const [streak, setStreak] = useState(0);

  const startNew = (nextLen = codeLen) => {
    setSecret(makeSecretCode(nextLen));
    setAttempts([]);
    setSolved(false);
    setInput('');
  };

  const submitGuess = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.length !== codeLen || !/^\d+$/.test(input) || solved) return;
    let exact = 0;
    let close = 0;
    for (let i = 0; i < codeLen; i++) {
      if (input[i] === secret[i]) exact++;
      else if (secret.includes(input[i])) close++;
    }
    setAttempts((prev) => [{ guess: input, exact, close }, ...prev]);
    if (exact === codeLen) {
      setSolved(true);
      setStreak((s) => s + 1);
    }
    setInput('');
  };

  return (
    <div className="space-y-4 max-w-md mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCodeLen(4);
              startNew(4);
            }}
            className={`px-2.5 py-1.5 rounded-md font-semibold border ${
              codeLen === 4 ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'
            }`}
          >
            4-Digit Code
          </button>
          <button
            type="button"
            onClick={() => {
              setCodeLen(5);
              startNew(5);
            }}
            className={`px-2.5 py-1.5 rounded-md font-semibold border ${
              codeLen === 5 ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'
            }`}
          >
            5-Digit Pro
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono font-semibold text-slate-600">Solved Streak: {streak}</span>
          <button
            type="button"
            onClick={() => startNew(codeLen)}
            className="px-3 py-1.5 rounded-md border border-slate-300 flex items-center gap-1 hover:bg-slate-100 font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" /> New Code
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500 text-center">
        Crack the {codeLen}-digit unique code. Exact = right digit &amp; spot · Close = right digit, wrong spot.
      </p>

      <form onSubmit={submitGuess} className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={codeLen}
          value={input}
          onChange={(e) => setInput(e.target.value.replace(/\D/g, ''))}
          placeholder={`Enter ${codeLen} digits...`}
          className="flex-1 px-3.5 py-2 text-base tracking-[0.35em] font-mono rounded-lg border border-slate-300 text-center"
        />
        <button
          type="submit"
          disabled={input.length !== codeLen || solved}
          className="px-5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg disabled:opacity-50"
        >
          Check
        </button>
      </form>

      {solved && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 text-center">
          Code cracked ({secret}) in {attempts.length} attempt(s)!
        </div>
      )}

      <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
        {attempts.map((a, i) => (
          <div
            key={i}
            className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono"
          >
            <span className="font-bold tracking-[0.25em] text-slate-900">{a.guess}</span>
            <div className="flex items-center gap-3">
              <span className="text-emerald-700 font-semibold">{a.exact} Exact</span>
              <span className="text-amber-700 font-semibold">{a.close} Close</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
   3. MEMORY MATCH PRO (16 OR 24 CARDS + TIMER)
============================================================================ */

const MEMORY_SYMBOLS = ['♠', '♥', '♦', '♣', '★', '▲', '◆', '☀', '♫', '❄', '⚓', '⚖'];

function createMemoryDeck(pairsCount: number) {
  const chosen = MEMORY_SYMBOLS.slice(0, pairsCount);
  return [...chosen, ...chosen]
    .sort(() => Math.random() - 0.5)
    .map((symbol, idx) => ({ id: idx, symbol, matched: false }));
}

const MemoryMatchGame: React.FC = () => {
  const [pairsCount, setPairsCount] = useState<8 | 12>(8);
  const [cards, setCards] = useState(() => createMemoryDeck(8));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [locked, setLocked] = useState(false);

  const allMatched = cards.every((c) => c.matched);

  useEffect(() => {
    if (allMatched || moves === 0) return undefined;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [allMatched, moves]);

  const flipCard = (idx: number) => {
    if (locked || flipped.includes(idx) || cards[idx].matched) return;
    const nextFlipped = [...flipped, idx];
    setFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (cards[a].symbol === cards[b].symbol) {
        setCards((prev) =>
          prev.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c))
        );
        setFlipped([]);
      } else {
        setLocked(true);
        window.setTimeout(() => {
          setFlipped([]);
          setLocked(false);
        }, 620);
      }
    }
  };

  const reset = (nextPairs = pairsCount) => {
    setCards(createMemoryDeck(nextPairs));
    setFlipped([]);
    setMoves(0);
    setSeconds(0);
    setLocked(false);
  };

  return (
    <div className="space-y-4 max-w-md mx-auto text-center">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPairsCount(8);
              reset(8);
            }}
            className={`px-2.5 py-1.5 rounded-md font-semibold border ${
              pairsCount === 8 ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'
            }`}
          >
            4×4 (8 Pairs)
          </button>
          <button
            type="button"
            onClick={() => {
              setPairsCount(12);
              reset(12);
            }}
            className={`px-2.5 py-1.5 rounded-md font-semibold border ${
              pairsCount === 12 ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'
            }`}
          >
            6×4 (12 Pairs)
          </button>
        </div>

        <div className="font-mono font-semibold text-slate-700">
          Moves: {moves} · {seconds}s
        </div>

        <button
          type="button"
          onClick={() => reset(pairsCount)}
          className="px-3 py-1.5 rounded-md border border-slate-300 flex items-center gap-1 hover:bg-slate-100 font-medium"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Shuffle
        </button>
      </div>

      {allMatched && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          All {pairsCount} pairs matched in {moves} moves ({seconds}s)!
        </div>
      )}

      <div className={`grid gap-2.5 ${pairsCount === 12 ? 'grid-cols-6' : 'grid-cols-4'}`}>
        {cards.map((card, i) => {
          const open = flipped.includes(i) || card.matched;
          return (
            <motion.button
              key={card.id}
              type="button"
              onClick={() => flipCard(i)}
              animate={{ rotateY: open ? 0 : 180 }}
              transition={{ duration: 0.24 }}
              className={`h-16 rounded-xl border text-xl font-bold flex items-center justify-center ${
                card.matched
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : open
                    ? 'bg-blue-50 border-blue-400 text-blue-700'
                    : 'bg-slate-800 border-slate-900 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span style={{ transform: open ? 'none' : 'rotateY(180deg)' }}>
                {open ? card.symbol : '•'}
              </span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
   4. CONNECT FOUR (TACTICAL 4-IN-A-ROW STRATEGY)
============================================================================ */

const C4_ROWS = 6;
const C4_COLS = 7;

function findC4Winner(grid: Array<Array<'R' | 'Y' | null>>): {
  winner: 'R' | 'Y' | 'DRAW' | null;
  cells: Array<[number, number]>;
} {
  const dirs: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = grid[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        const line: Array<[number, number]> = [[r, c]];
        for (let step = 1; step < 4; step++) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || grid[nr][nc] !== p) break;
          line.push([nr, nc]);
        }
        if (line.length === 4) {
          return { winner: p, cells: line };
        }
      }
    }
  }
  const full = grid[0].every((cell) => cell !== null);
  return { winner: full ? 'DRAW' : null, cells: [] };
}

function getDropRow(grid: Array<Array<'R' | 'Y' | null>>, col: number): number {
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (!grid[r][col]) return r;
  }
  return -1;
}

const ConnectFourGame: React.FC = () => {
  const [grid, setGrid] = useState<Array<Array<'R' | 'Y' | null>>>(() =>
    Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(null))
  );
  const [vsCpu, setVsCpu] = useState(true);
  const [turn, setTurn] = useState<'R' | 'Y'>('R');
  const [busy, setBusy] = useState(false);

  const { winner, cells: winCells } = findC4Winner(grid);

  const pickCpuCol = (g: Array<Array<'R' | 'Y' | null>>): number => {
    const validCols = Array.from({ length: C4_COLS }, (_, c) => c).filter(
      (c) => getDropRow(g, c) !== -1
    );
    if (validCols.length === 0) return -1;
    // Try winning move
    for (const c of validCols) {
      const r = getDropRow(g, c);
      const copy = g.map((row) => [...row]);
      copy[r][c] = 'Y';
      if (findC4Winner(copy).winner === 'Y') return c;
    }
    // Block player R
    for (const c of validCols) {
      const r = getDropRow(g, c);
      const copy = g.map((row) => [...row]);
      copy[r][c] = 'R';
      if (findC4Winner(copy).winner === 'R') return c;
    }
    if (validCols.includes(3)) return 3;
    return validCols[Math.floor(Math.random() * validCols.length)];
  };

  const dropDisc = (col: number) => {
    if (winner || busy) return;
    const row = getDropRow(grid, col);
    if (row === -1) return;

    const next = grid.map((r) => [...r]);
    next[row][col] = vsCpu ? 'R' : turn;
    setGrid(next);

    if (vsCpu) {
      if (!findC4Winner(next).winner) {
        setBusy(true);
        window.setTimeout(() => {
          setGrid((latest) => {
            if (findC4Winner(latest).winner) return latest;
            const c = pickCpuCol(latest);
            if (c === -1) return latest;
            const rr = getDropRow(latest, c);
            if (rr === -1) return latest;
            const after = latest.map((rowArr) => [...rowArr]);
            after[rr][c] = 'Y';
            return after;
          });
          setBusy(false);
        }, 320);
      }
    } else {
      setTurn(turn === 'R' ? 'Y' : 'R');
    }
  };

  const reset = () => {
    setGrid(Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(null)));
    setTurn('R');
    setBusy(false);
  };

  return (
    <div className="space-y-4 max-w-md mx-auto text-center">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => {
            setVsCpu(!vsCpu);
            reset();
          }}
          className="px-3 py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold"
        >
          {vsCpu ? 'vs Tactical CPU' : '2 Players'}
        </button>

        <span className="font-semibold text-slate-700">
          {winner === 'DRAW'
            ? 'Board Full — Draw!'
            : winner === 'R'
              ? 'Red Wins (4 in a Row)!'
              : winner === 'Y'
                ? `${vsCpu ? 'CPU (Yellow)' : 'Yellow'} Wins!`
                : vsCpu
                  ? busy
                    ? 'CPU thinking...'
                    : 'Your Turn (Red)'
                  : `Turn: ${turn === 'R' ? 'Red' : 'Yellow'}`}
        </span>

        <button
          type="button"
          onClick={reset}
          className="px-3 py-1.5 rounded-md border border-slate-300 flex items-center gap-1 hover:bg-slate-100 font-medium"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>

      <div className="bg-blue-700 rounded-xl p-3 shadow-inner inline-block">
        <div className="grid grid-cols-7 gap-2">
          {grid.map((rowArr, r) =>
            rowArr.map((cell, c) => {
              const isWin = winCells.some(([wr, wc]) => wr === r && wc === c);
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => dropDisc(c)}
                  disabled={Boolean(winner || busy)}
                  aria-label={`Drop column ${c + 1}`}
                  className={`w-9 h-9 sm:w-11 sm:h-11 rounded-full transition-transform ${
                    cell === 'R'
                      ? 'bg-red-500 shadow-inner'
                      : cell === 'Y'
                        ? 'bg-amber-300 shadow-inner'
                        : 'bg-white hover:bg-blue-50'
                  } ${isWin ? 'ring-4 ring-white scale-105' : ''}`}
                />
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   MAIN GAME HUB
============================================================================ */

export const CasualArcadeGames: React.FC = () => {
  const [activeGame, setActiveGame] = useState<GameKey>('tictactoe');

  const games: Array<{ key: GameKey; label: string; icon: React.ReactNode }> = [
    { key: 'tictactoe', label: 'Tic-Tac-Toe (Sketch Duel)', icon: <Grid3X3 className="w-3.5 h-3.5" /> },
    { key: 'guess', label: 'Code Guess', icon: <KeyRound className="w-3.5 h-3.5" /> },
    { key: 'memory', label: 'Memory Match', icon: <Brain className="w-3.5 h-3.5" /> },
    { key: 'connect4', label: 'Connect Four', icon: <Gamepad2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gamepad2 className="w-5 h-5 text-slate-800" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Strategy &amp; Mind Games</h2>
            <p className="text-xs text-slate-500">
              Pencil-animated Tic-Tac-Toe, Code Guess, Memory Match &amp; Connect Four.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {games.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => setActiveGame(g.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                activeGame === g.key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {g.icon}
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="border border-slate-200 rounded-xl bg-white p-5 sm:p-6">
        {activeGame === 'tictactoe' && <TicTacToeGame />}
        {activeGame === 'guess' && <CodeGuessGame />}
        {activeGame === 'memory' && <MemoryMatchGame />}
        {activeGame === 'connect4' && <ConnectFourGame />}
      </div>
    </div>
  );
};
