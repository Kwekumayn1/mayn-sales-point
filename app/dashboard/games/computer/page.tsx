"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Board from "../board";
import { playSound } from "../sounds";
import { applyMove, countPieces, nextQuiet, resultFor, startBoard } from "@/lib/dame/engine";
import type { Board as B, Move, Result, Side } from "@/lib/dame/engine";
import { computerMove } from "@/lib/dame/ai";
import type { Level } from "@/lib/dame/ai";

type State = { board: B; turn: Side; quiet: number; last: Move | null; result: Result; history: B[] };

function fresh(): State {
  return { board: startBoard(), turn: 1, quiet: 0, last: null, result: null, history: [] };
}

export default function ComputerGame() {
  const [level, setLevel] = useState<Level>("medium");
  const [mySide, setMySide] = useState<Side>(1);
  const [s, setS] = useState<State>(fresh());
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("level");
      if (q === "easy" || q === "medium" || q === "hard") setLevel(q);
    } catch {
      /* ignore */
    }
  }, []);

  function play(st: State, m: Move): State {
    const quiet = nextQuiet(st.board, m, st.quiet);
    const board = applyMove(st.board, m);
    const turn = -st.turn as Side;
    return { board, turn, quiet, last: m, result: resultFor(board, turn, quiet), history: st.history.concat([st.board]) };
  }

  // Computer's turn
  useEffect(() => {
    if (s.result || s.turn === mySide) return;
    setThinking(true);
    const t = setTimeout(() => {
      const m = computerMove(s.board, s.turn, level);
      setThinking(false);
      if (m) setS((cur: State) => (cur.turn === s.turn && cur.board === s.board ? play(cur, m) : cur));
    }, 450);
    return () => clearTimeout(t);
  }, [s, mySide, level]);

  function restart(side: Side) {
    setMySide(side);
    setS(fresh());
    playSound("start");
  }

  function undo() {
    // take back your last move and the computer's reply
    if (s.history.length < 2 || thinking) return;
    const h = s.history.slice(0, -2);
    setS({ board: s.history[s.history.length - 2], turn: mySide, quiet: 0, last: null, result: null, history: h });
  }

  const pc = countPieces(s.board);
  const youWon = s.result === (mySide === 1 ? "white" : "black");
  const banner = s.result
    ? s.result === "draw"
      ? "Draw!"
      : youWon
        ? "You win! 🎉"
        : "The computer wins. Try again!"
    : s.turn === mySide
      ? "Your turn"
      : "Computer is thinking...";

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 px-3 py-4">
      <div className="flex items-center justify-between">
        <Link href="/dashboard/games" className="text-sm font-bold text-indigo">
          &larr; Games
        </Link>
        <span className="text-xs text-ink/60">Dame vs computer</span>
      </div>

      <div className="flex gap-2">
        {(["easy", "medium", "hard"] as Level[]).map((l) => (
          <button
            key={l}
            onClick={() => {
              setLevel(l);
              restart(mySide);
            }}
            className={`flex-1 rounded-pill py-2 text-xs font-bold capitalize ${level === l ? "bg-indigo text-white" : "bg-white ring-1 ring-line"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <div
        className={`rounded-2xl px-4 py-3 text-center text-base font-extrabold ${
          s.result ? (youWon ? "bg-green-100 text-green-800" : "bg-paper text-ink") : s.turn === mySide ? "bg-gold text-white" : "bg-white text-ink"
        }`}
      >
        {banner}
      </div>

      <div className="flex justify-between text-xs font-semibold text-ink/70">
        <span>Computer ({mySide === 1 ? "red" : "white"}): {mySide === 1 ? pc.black : pc.white} pieces</span>
        <span>You ({mySide === 1 ? "white" : "red"}): {mySide === 1 ? pc.white : pc.black} pieces</span>
      </div>

      <Board
        board={s.board}
        side={mySide}
        canMove={!s.result && s.turn === mySide && !thinking}
        lastMove={s.last}
        onMove={(m) => setS((cur: State) => play(cur, m))}
        outcome={s.result ? (s.result === "draw" ? "draw" : youWon ? "win" : "lose") : null}
      />

      <div className="grid grid-cols-3 gap-2">
        <button onClick={undo} className="rounded-pill bg-white py-2.5 text-sm ring-1 ring-line">
          Undo
        </button>
        <button onClick={() => restart(1)} className="rounded-pill bg-white py-2.5 text-sm ring-1 ring-line">
          New (white)
        </button>
        <button onClick={() => restart(-1)} className="rounded-pill bg-white py-2.5 text-sm ring-1 ring-line">
          New (red)
        </button>
      </div>
      <p className="text-center text-xs text-ink/50">
        White moves first. Capturing is compulsory and you must take the most pieces. Kings fly any distance.
      </p>
    </main>
  );
}

// END OF FILE
