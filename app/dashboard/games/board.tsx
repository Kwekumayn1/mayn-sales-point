// Live dame games between vendors. Every move is checked here with the same
// rules the board uses, so nobody can cheat.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyMove, findLegal, nextQuiet, resultFor, startBoard } from "@/lib/dame/engine";
import type { Board, Move, Side } from "@/lib/dame/engine";

export const dynamic = "force-dynamic";

const IDLE_MINUTES = 5; // a player may claim the win if the other side does not move for this long

async function me() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin: any = createAdminClient();
  const { data: p } = await admin.from("profiles").select("id, full_name, vendor_id, blocked").eq("id", user.id).maybeSingle();
  if (!p) return null;
  return { admin, id: String(p.id), name: String(p.full_name || "Vendor"), code: String(p.vendor_id || ""), blocked: !!p.blocked };
}

async function names(admin: any, ids: string[]) {
  const map: Record<string, { name: string; code: string }> = {};
  const list = Array.from(new Set(ids.filter(Boolean)));
  if (!list.length) return map;
  const { data } = await admin.from("profiles").select("id, full_name, vendor_id").in("id", list);
  (data || []).forEach((p: any) => (map[p.id] = { name: String(p.full_name || "Vendor"), code: String(p.vendor_id || "") }));
  return map;
}

function view(g: any, nm: Record<string, { name: string; code: string }>) {
  return {
    ...g,
    white_name: g.white ? (nm[g.white] || { name: "Vendor" }).name : null,
    white_code: g.white ? (nm[g.white] || { code: "" }).code : null,
    black_name: g.black ? (nm[g.black] || { name: "Vendor" }).name : null,
    black_code: g.black ? (nm[g.black] || { code: "" }).code : null,
    creator_name: (nm[g.created_by] || { name: "Vendor" }).name,
    invited_name: g.invited ? (nm[g.invited] || { name: "Vendor" }).name : null,
  };
}

const ids = (rows: any[]) => rows.flatMap((g) => [g.white, g.black, g.created_by, g.invited]);

export async function GET(request: Request) {
  const u = await me();
  if (!u) return NextResponse.json({ error: "Please log in." }, { status: 401 });
  const { admin } = u;
  const id = new URL(request.url).searchParams.get("id");

  if (id) {
    const { data: g } = await admin.from("dame_games").select("*").eq("id", id).maybeSingle();
    const mine = g && (g.white === u.id || g.black === u.id || g.created_by === u.id || g.invited === u.id);
    if (!g || (!mine && !(g.status === "waiting" && !g.invited))) {
      return NextResponse.json({ error: "Game not found." }, { status: 404 });
    }
    return NextResponse.json({ me: u.id, game: view(g, await names(admin, ids([g]))) });
  }

  const [open, invites, mine] = await Promise.all([
    admin.from("dame_games").select("*").eq("status", "waiting").is("invited", null).neq("created_by", u.id)
      .order("created_at", { ascending: false }).limit(30),
    admin.from("dame_games").select("*").eq("status", "waiting").eq("invited", u.id)
      .order("created_at", { ascending: false }).limit(20),
    admin.from("dame_games").select("*").or("white.eq." + u.id + ",black.eq." + u.id + ",created_by.eq." + u.id)
      .order("updated_at", { ascending: false }).limit(30),
  ]);
  const all = [...(open.data || []), ...(invites.data || []), ...(mine.data || [])];
  const nm = await names(admin, ids(all));
  const fin = (mine.data || []).filter((g: any) => g.status === "finished");
  const side = (g: any) => (g.white === u.id ? "white" : "black");
  return NextResponse.json({
    me: u.id,
    open: (open.data || []).map((g: any) => view(g, nm)),
    invites: (invites.data || []).map((g: any) => view(g, nm)),
    mine: (mine.data || []).filter((g: any) => g.status !== "cancelled").map((g: any) => view(g, nm)),
    stats: {
      wins: fin.filter((g: any) => g.winner === side(g)).length,
      losses: fin.filter((g: any) => g.winner && g.winner !== "draw" && g.winner !== side(g)).length,
      draws: fin.filter((g: any) => g.winner === "draw").length,
    },
  });
}

export async function POST(request: Request) {
  const u = await me();
  if (!u) return NextResponse.json({ error: "Please log in." }, { status: 401 });
  if (u.blocked) return NextResponse.json({ error: "Your account cannot play right now." }, { status: 403 });
  const { admin } = u;
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = String(body.action || "");
  const now = new Date().toISOString();

  if (action === "create") {
    let invited: string | null = null;
    const code = String(body.invite || "").trim();
    if (code) {
      const { data: p } = await admin.from("profiles").select("id").eq("vendor_id", code).maybeSingle();
      if (!p) return NextResponse.json({ error: "No vendor has ID " + code + "." }, { status: 404 });
      if (p.id === u.id) return NextResponse.json({ error: "You cannot challenge yourself." }, { status: 400 });
      invited = p.id;
    }
    const { count } = await admin.from("dame_games").select("id", { count: "exact", head: true })
      .eq("created_by", u.id).eq("status", "waiting");
    if ((count || 0) >= 3) return NextResponse.json({ error: "You already have 3 open challenges. Cancel one first." }, { status: 400 });
    const pick = String(body.color || "random");
    const white = pick === "white" || (pick === "random" && Math.random() < 0.5);
    const { data: g, error } = await admin.from("dame_games").insert({
      created_by: u.id, invited, white: white ? u.id : null, black: white ? null : u.id,
      board: startBoard(), turn: 1,
    }).select("*").single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, id: g.id });
  }

  const gid = String(body.id || "");
  const { data: g } = await admin.from("dame_games").select("*").eq("id", gid).maybeSingle();
  if (!g) return NextResponse.json({ error: "Game not found." }, { status: 404 });

  // Saves only if nobody changed the game in the meantime
  async function save(patch: any) {
    const { data, error } = await admin.from("dame_games").update({ ...patch, updated_at: now })
      .eq("id", g.id).eq("updated_at", g.updated_at).select("id");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data || !data.length) return NextResponse.json({ error: "The game just changed. Try again." }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (action === "join") {
    if (g.status !== "waiting") return NextResponse.json({ error: "This challenge is no longer open." }, { status: 400 });
    if (g.created_by === u.id) return NextResponse.json({ error: "This is your own challenge." }, { status: 400 });
    if (g.invited && g.invited !== u.id) return NextResponse.json({ error: "This challenge is for someone else." }, { status: 403 });
    return save(g.white ? { black: u.id, status: "active" } : { white: u.id, status: "active" });
  }

  if (action === "cancel") {
    if (g.status !== "waiting") return NextResponse.json({ error: "Only waiting challenges can be cancelled." }, { status: 400 });
    if (g.created_by !== u.id && g.invited !== u.id) return NextResponse.json({ error: "Not your challenge." }, { status: 403 });
    return save({ status: "cancelled", result_note: g.created_by === u.id ? "Cancelled" : "Declined" });
  }

  const mySide: Side | 0 = g.white === u.id ? 1 : g.black === u.id ? -1 : 0;
  if (!mySide) return NextResponse.json({ error: "You are not in this game." }, { status: 403 });
  if (g.status !== "active") return NextResponse.json({ error: "This game is not running." }, { status: 400 });
  const opponentColor = mySide === 1 ? "black" : "white";
  const myColor = mySide === 1 ? "white" : "black";

  if (action === "resign") {
    return save({ status: "finished", winner: opponentColor, result_note: "Resigned" });
  }

  if (action === "claim") {
    const idleMs = Date.now() - new Date(g.updated_at).getTime();
    if (g.turn === mySide) return NextResponse.json({ error: "It is your turn." }, { status: 400 });
    if (idleMs < IDLE_MINUTES * 60000) {
      const left = Math.ceil((IDLE_MINUTES * 60000 - idleMs) / 60000);
      return NextResponse.json({ error: "You can claim the win if they do not move within " + left + " more minute(s)." }, { status: 400 });
    }
    return save({ status: "finished", winner: myColor, result_note: "Opponent did not move" });
  }

  if (action === "move") {
    if (g.turn !== mySide) return NextResponse.json({ error: "It is not your turn." }, { status: 400 });
    const want = body.move as Move;
    if (!want || typeof want.from !== "number" || !Array.isArray(want.path)) {
      return NextResponse.json({ error: "Bad move." }, { status: 400 });
    }
    const board = g.board as Board;
    const legal = findLegal(board, mySide, {
      from: want.from,
      path: want.path.map(Number),
      captures: Array.isArray(want.captures) ? want.captures.map(Number) : [],
    });
    if (!legal) return NextResponse.json({ error: "That move is not allowed. Remember: capturing is compulsory." }, { status: 400 });
    const quiet = nextQuiet(board, legal, Number(g.quiet) || 0);
    const nb = applyMove(board, legal);
    const nextTurn = -mySide as Side;
    const res = resultFor(nb, nextTurn, quiet);
    const moves = (Array.isArray(g.moves) ? g.moves : []).concat([legal]).slice(-400);
    return save({
      board: nb, turn: nextTurn, quiet, moves, last_move: legal,
      ...(res ? { status: "finished", winner: res, result_note: res === "draw" ? "Draw" : "No moves left" } : {}),
    });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
    
