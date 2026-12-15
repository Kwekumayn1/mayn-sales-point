"use client";

import { useState } from "react";
import { isDark, legalMoves, moveEnd } from "@/lib/dame/engine";
import type { Board as B, Move, Side } from "@/lib/dame/engine";

// The 10x10 dame board. Tap one of your pieces, then tap where it should go.
// Squares you can move to are marked; capturing is compulsory.
export default function Board({
  board,
  side,
  canMove,
  lastMove,
  onMove,
}: {
  board: B;
  side: Side; // the colour shown at the bottom (your colour)
  canMove: boolean;
  lastMove?: Move | null;
  onMove: (m: Move) => void;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const moves = canMove ? legalMoves(board, side) : [];
  const froms = new Set(moves.map((m) => m.from));
  const targets = sel === null ? [] : moves.filter((m) => m.from === sel);
  const targetEnds = new Set(targets.map((m) => moveEnd(m)));
  const mustCapture = moves.length > 0 && moves[0].captures.length > 0;

  const lastFrom = lastMove ? lastMove.from : -1;
  const lastTo = lastMove ? moveEnd(lastMove) : -1;
  const lastCaps = new Set(lastMove ? lastMove.captures : []);

  function tap(i: number) {
    if (!canMove) return;
    if (froms.has(i)) {
      setSel(sel === i ? null : i);
      return;
    }
    if (sel !== null && targetEnds.has(i)) {
      const m = targets.find((x) => moveEnd(x) === i);
      setSel(null);
      if (m) onMove(m);
      return;
    }
    setSel(null);
  }

  // Your colour sits at the bottom
  const order = Array.from({ length: 100 }, (_, k) => (side === 1 ? k : 99 - k));

  return (
    <div className="w-full">
      <div
        className="grid aspect-square w-full grid-cols-10 overflow-hidden rounded-2xl border-4 shadow-xl"
        style={{ borderColor: "#3b1d0e" }}
      >
        {order.map((i) => {
          const dark = isDark(i);
          const v = board[i];
          const canPick = froms.has(i);
          const isTarget = targetEnds.has(i);
          const bg = !dark
            ? "#f3dfc1"
            : i === lastFrom || i === lastTo
              ? "#a0522d"
              : sel === i
                ? "#7a3b16"
                : "#8b5a2b";
          return (
            <button
              key={i}
              onClick={() => tap(i)}
              disabled={!dark}
              className="relative flex items-center justify-center p-[6%]"
              style={{ background: bg, boxShadow: "none", transform: "none" }}
              aria-label={"square " + i}
            >
              {v !== 0 && (
                <span
                  className="flex h-full w-full items-center justify-center rounded-full"
                  style={{
                    background:
                      v > 0
                        ? "radial-gradient(circle at 35% 30%, #ffffff, #e9e4da 55%, #b9b1a2)"
                        : "radial-gradient(circle at 35% 30%, #ff5a6a, #c8102e 55%, #6d0010)",
                    boxShadow:
                      (sel === i ? "0 0 0 3px #ffd23f, " : canPick ? "0 0 0 2px rgba(255,210,63,0.85), " : "") +
                      "0 2px 3px rgba(0,0,0,0.45)",
                  }}
                >
                  {Math.abs(v) === 2 && (
                    <span className="text-[min(3.4vw,18px)] leading-none" style={{ color: v > 0 ? "#b5001a" : "#ffd23f" }}>
                      {"♛"}
                    </span>
                  )}
                </span>
              )}
              {v === 0 && isTarget && (
                <span className="h-1/3 w-1/3 rounded-full bg-yellow-300 shadow" />
              )}
              {lastCaps.has(i) && v === 0 && (
                <span className="absolute inset-[30%] rounded-full border-2 border-dashed border-yellow-200/70" />
              )}
            </button>
          );
        })}
      </div>
      {canMove && mustCapture && (
        <p className="mt-2 text-center text-xs font-bold text-gold">You must capture! Pieces that can capture are glowing.</p>
      )}
    </div>
  );
}

// END OF FILE
    
