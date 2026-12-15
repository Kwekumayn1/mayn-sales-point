// Computer player for dame: alpha-beta search with a simple score.
import { applyMove, legalMoves } from "@/lib/dame/engine";
import type { Board, Move, Side } from "@/lib/dame/engine";

export type Level = "easy" | "medium" | "hard";
const DEPTH: Record<Level, number> = { easy: 1, medium: 3, hard: 5 };

// Positive = good for white
function score(b: Board): number {
  let s = 0;
  for (let i = 0; i < 100; i++) {
    const v = b[i];
    if (!v) continue;
    const r = Math.floor(i / 10);
    const c = i % 10;
    const centre = c >= 3 && c <= 6 ? 3 : 0;
    if (v === 1) s += 100 + (9 - r) * 3 + centre;
    else if (v === -1) s -= 100 + r * 3 + centre;
    else if (v === 2) s += 320;
    else if (v === -2) s -= 320;
  }
  return s;
}

function search(b: Board, side: Side, depth: number, alpha: number, beta: number, deadline: number): number {
  const moves = legalMoves(b, side);
  if (moves.length === 0) return -100000 - depth; // side to move has lost
  if (depth <= 0 || Date.now() > deadline) return side * score(b);
  // try captures first
  moves.sort((a, c) => c.captures.length - a.captures.length);
  let best = -Infinity;
  for (const m of moves) {
    // a capture that forces more captures keeps searching a little deeper
    const v = -search(applyMove(b, m), -side as Side, depth - 1, -beta, -alpha, deadline);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function computerMove(b: Board, side: Side, level: Level): Move | null {
  const moves = legalMoves(b, side);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];
  if (level === "easy" && Math.random() < 0.35) return moves[Math.floor(Math.random() * moves.length)];
  const deadline = Date.now() + (level === "hard" ? 2500 : 1200);
  let best: Move[] = [];
  let bestVal = -Infinity;
  for (const m of moves) {
    const v = -search(applyMove(b, m), -side as Side, DEPTH[level] - 1, -Infinity, Infinity, deadline);
    if (v > bestVal) {
      bestVal = v;
      best = [m];
    } else if (v === bestVal) best.push(m);
  }
  return best[Math.floor(Math.random() * best.length)];
}

// END OF FILE
      
