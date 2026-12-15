// Ghana dame (10x10 draughts) rules, used by the board, the computer player
// and the server (which checks every live move).
//
// Board: 100 cells, index = row * 10 + col. Row 0 is the top. Pieces stand
// on dark cells only ((row + col) odd).
//   1 = white man, 2 = white king, -1 = black man, -2 = black king, 0 = empty
// White starts on rows 6-9 and moves up; black starts on rows 0-3.
// Rules: men move one step diagonally forward and capture forwards and
// backwards; kings fly any distance; capturing is compulsory and you must
// take the most pieces possible; pieces are removed after the whole capture;
// a man becomes a king only if it ends its move on the far row.

export type Board = number[];
export type Side = 1 | -1; // 1 = white, -1 = black
export type Move = { from: number; path: number[]; captures: number[] };

const DIRS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function isDark(i: number): boolean {
  return (Math.floor(i / 10) + (i % 10)) % 2 === 1;
}

export function startBoard(): Board {
  const b: Board = new Array(100).fill(0);
  for (let i = 0; i < 100; i++) {
    if (!isDark(i)) continue;
    const r = Math.floor(i / 10);
    if (r <= 3) b[i] = -1;
    else if (r >= 6) b[i] = 1;
  }
  return b;
}

function at(r: number, c: number): number {
  return r >= 0 && r < 10 && c >= 0 && c < 10 ? r * 10 + c : -1;
}

const sideOf = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
const isKing = (v: number): boolean => Math.abs(v) === 2;

// All capture sequences for one piece (depth-first)
function captureSeqs(b: Board, from: number): Move[] {
  const piece = b[from];
  const me = sideOf(piece);
  const king = isKing(piece);
  const out: Move[] = [];

  function walk(pos: number, path: number[], caps: number[]) {
    let extended = false;
    const r0 = Math.floor(pos / 10);
    const c0 = pos % 10;
    for (const [dr, dc] of DIRS) {
      if (king) {
        // fly over empty cells to the first piece
        let r = r0 + dr;
        let c = c0 + dc;
        while (at(r, c) >= 0 && (b[at(r, c)] === 0 || at(r, c) === from)) {
          r += dr;
          c += dc;
        }
        const victim = at(r, c);
        if (victim < 0 || sideOf(b[victim]) !== -me || caps.indexOf(victim) !== -1) continue;
        // land on any empty cell beyond it
        let lr = r + dr;
        let lc = c + dc;
        while (at(lr, lc) >= 0 && (b[at(lr, lc)] === 0 || at(lr, lc) === from)) {
          extended = true;
          walk(at(lr, lc), path.concat(at(lr, lc)), caps.concat(victim));
          lr += dr;
          lc += dc;
        }
      } else {
        const victim = at(r0 + dr, c0 + dc);
        const land = at(r0 + 2 * dr, c0 + 2 * dc);
        if (victim < 0 || land < 0) continue;
        if (sideOf(b[victim]) !== -me || caps.indexOf(victim) !== -1) continue;
        if (b[land] !== 0 && land !== from) continue;
        extended = true;
        walk(land, path.concat(land), caps.concat(victim));
      }
    }
    if (!extended && caps.length > 0) out.push({ from, path, captures: caps });
  }

  walk(from, [], []);
  return out;
}

function quietMoves(b: Board, from: number): Move[] {
  const piece = b[from];
  const me = sideOf(piece);
  const r0 = Math.floor(from / 10);
  const c0 = from % 10;
  const out: Move[] = [];
  for (const [dr, dc] of DIRS) {
    if (isKing(piece)) {
      let r = r0 + dr;
      let c = c0 + dc;
      while (at(r, c) >= 0 && b[at(r, c)] === 0) {
        out.push({ from, path: [at(r, c)], captures: [] });
        r += dr;
        c += dc;
      }
    } else {
      if (dr !== (me === 1 ? -1 : 1)) continue; // men only step forward
      const to = at(r0 + dr, c0 + dc);
      if (to >= 0 && b[to] === 0) out.push({ from, path: [to], captures: [] });
    }
  }
  return out;
}

// Every legal move for a side (compulsory capture, most pieces taken)
export function legalMoves(b: Board, side: Side): Move[] {
  let caps: Move[] = [];
  for (let i = 0; i < 100; i++) {
    if (sideOf(b[i]) === side) caps = caps.concat(captureSeqs(b, i));
  }
  if (caps.length) {
    const most = caps.reduce((m, x) => Math.max(m, x.captures.length), 0);
    const seen: Record<string, boolean> = {};
    return caps.filter((m) => {
      if (m.captures.length !== most) return false;
      const key = m.from + ">" + m.path[m.path.length - 1] + ":" + m.captures.slice().sort((a, b2) => a - b2).join(",");
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }
  let quiet: Move[] = [];
  for (let i = 0; i < 100; i++) {
    if (sideOf(b[i]) === side) quiet = quiet.concat(quietMoves(b, i));
  }
  return quiet;
}

export function moveEnd(m: Move): number {
  return m.path[m.path.length - 1];
}

export function applyMove(b: Board, m: Move): Board {
  const nb = b.slice();
  const piece = nb[m.from];
  nb[m.from] = 0;
  m.captures.forEach((c) => (nb[c] = 0));
  const end = moveEnd(m);
  const row = Math.floor(end / 10);
  let v = piece;
  if (piece === 1 && row === 0) v = 2;
  if (piece === -1 && row === 9) v = -2;
  nb[end] = v;
  return nb;
}

export function sameMove(a: Move, b: Move): boolean {
  return (
    a.from === b.from &&
    moveEnd(a) === moveEnd(b) &&
    a.captures.length === b.captures.length &&
    a.captures.slice().sort().join(",") === b.captures.slice().sort().join(",")
  );
}

// Finds the legal move a player meant (so a client cannot cheat)
export function findLegal(b: Board, side: Side, m: Move): Move | null {
  const list = legalMoves(b, side);
  return list.find((x) => sameMove(x, m)) || list.find((x) => x.from === m.from && moveEnd(x) === moveEnd(m)) || null;
}

export function countPieces(b: Board): { white: number; black: number } {
  let white = 0;
  let black = 0;
  b.forEach((v) => {
    if (v > 0) white++;
    else if (v < 0) black++;
  });
  return { white, black };
}

// Game state after a move. quiet = plies in a row with only king moves and no captures.
export type Result = "white" | "black" | "draw" | null;
export const DRAW_QUIET_PLIES = 50;

export function resultFor(b: Board, toMove: Side, quiet: number): Result {
  if (legalMoves(b, toMove).length === 0) return toMove === 1 ? "black" : "white";
  if (quiet >= DRAW_QUIET_PLIES) return "draw";
  return null;
}

export function nextQuiet(b: Board, m: Move, quiet: number): number {
  return m.captures.length === 0 && isKing(b[m.from]) ? quiet + 1 : 0;
}

// END OF FILE
                       
