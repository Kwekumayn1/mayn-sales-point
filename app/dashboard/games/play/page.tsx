"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Board from "../board";
import { playSound } from "../sounds";
import { countPieces } from "@/lib/dame/engine";
import type { Move, Side } from "@/lib/dame/engine";

async function api(body: any) {
  const res = await fetch("/api/games/dame", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}

export default function LiveGame() {
  const [id, setId] = useState("");
  const [meId, setMeId] = useState("");
  const [g, setG] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const namesRef = useRef<any>({});
  const statusRef = useRef<string>("");

  // "Game on" sound when your opponent joins
  const status = g ? String(g.status || "") : "";
  useEffect(() => {
    if (statusRef.current === "waiting" && status === "active") playSound("start");
    if (status) statusRef.current = status;
  }, [status]);

  async function load(gid: string) {
    const res = await fetch("/api/games/dame?id=" + encodeURIComponent(gid), { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(j.error || "Game not found.");
      return;
    }
    setMeId(j.me);
    namesRef.current = {
      white_name: j.game.white_name,
      black_name: j.game.black_name,
      white_code: j.game.white_code,
      black_code: j.game.black_code,
    };
    setG(j.game);
  }

  useEffect(() => {
    let gid = "";
    try {
      gid = new URLSearchParams(window.location.search).get("id") || "";
    } catch {
      gid = "";
    }
    setId(gid);
    if (!gid) {
      setErr("Game not found.");
      return;
    }
    void load(gid);

    // Live: the board updates the moment the other player moves
    const supabase: any = createClient();
    const channel = supabase
      .channel("dame-" + gid)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "dame_games", filter: "id=eq." + gid }, (p: any) => {
        const row = p && p.new;
        if (!row) return;
        // names may be new when someone joins
        if ((row.white && !namesRef.current.white_name) || (row.black && !namesRef.current.black_name)) void load(gid);
        else setG((cur: any) => ({ ...(cur || {}), ...row, ...namesRef.current }));
      })
      .subscribe();
    // Backup in case live updates are blocked by the network
    const t = setInterval(() => void load(gid), 15000);
    return () => {
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, []);

  async function act(body: any, after?: string) {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await api({ id, ...body });
      if (after) setMsg(after);
      await load(id);
    } catch (e: any) {
      setErr(e.message);
      await load(id);
    }
    setBusy(false);
  }

  if (!g) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10 text-sm">
        {err ? <p className="text-red-600">{err}</p> : <p className="text-ink/60">Loading game...</p>}
        <Link href="/dashboard/games" className="mt-4 block font-bold text-indigo">
          &larr; Games
        </Link>
      </main>
    );
  }

  const mySide: Side = g.black === meId ? -1 : 1;
  const myColor = mySide === 1 ? "white" : "black";
  const myTurn = g.status === "active" && g.turn === mySide;
  const oppName = mySide === 1 ? g.black_name : g.white_name;
  const pc = countPieces(g.board);
  const idleMin = (Date.now() - new Date(g.updated_at).getTime()) / 60000;
  const banner =
    g.status === "waiting"
      ? "Waiting for an opponent to join..."
      : g.status === "cancelled"
        ? "This challenge was " + (g.result_note || "cancelled").toLowerCase() + "."
        : g.status === "finished"
          ? g.winner === "draw"
            ? "Draw!"
            : g.winner === myColor
              ? "You win! 🎉 (" + (g.result_note || "") + ")"
              : (oppName || "Opponent") + " wins (" + (g.result_note || "") + ")"
          : myTurn
            ? "Your turn"
            : (oppName || "Opponent") + "'s turn...";

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 px-3 py-4">
      <div className="flex items-center justify-between">
        <Link href="/dashboard/games" className="text-sm font-bold text-indigo">
          &larr; Games
        </Link>
        <span className="text-xs text-ink/60">Game {g.code}</span>
      </div>

      <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-2 text-sm ring-1 ring-line">
        <span className="font-bold">
          {oppName || "Waiting..."} <span className="text-xs font-normal text-ink/50">({mySide === 1 ? "red" : "white"})</span>
        </span>
        <span className="text-xs text-ink/60">{mySide === 1 ? pc.black : pc.white} pieces</span>
      </div>

      <div
        className={`rounded-2xl px-4 py-3 text-center text-base font-extrabold ${
          myTurn ? "bg-gold text-white" : g.status === "finished" && g.winner === myColor ? "bg-green-100 text-green-800" : "bg-paper text-ink"
        }`}
      >
        {banner}
      </div>

      <Board board={g.board} side={mySide} canMove={myTurn && !busy} lastMove={g.last_move} onMove={(m: Move) => void act({ action: "move", move: m })}
        outcome={g.status === "finished" ? (g.winner === "draw" ? "draw" : g.winner === myColor ? "win" : "lose") : null}
      />

      <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-2 text-sm ring-1 ring-line">
        <span className="font-bold">
          You <span className="text-xs font-normal text-ink/50">({mySide === 1 ? "white" : "red"})</span>
        </span>
        <span className="text-xs text-ink/60">{mySide === 1 ? pc.white : pc.black} pieces</span>
      </div>

      {err && <p className="text-center text-sm font-bold text-red-600">{err}</p>}
      {msg && <p className="text-center text-sm font-bold text-leaf">{msg}</p>}

      {g.status === "waiting" && g.created_by === meId && (
        <div className="space-y-2 rounded-2xl bg-white p-4 text-center text-sm ring-1 ring-line">
          <p>
            {g.invited_name ? "Waiting for " + g.invited_name + " to accept." : "Anyone can join from the Games page."} Game code{" "}
            <b>{g.code}</b>
          </p>
          <button disabled={busy} onClick={() => void act({ action: "cancel" })} className="rounded-pill bg-white px-4 py-2 ring-1 ring-line">
            Cancel challenge
          </button>
        </div>
      )}

      {g.status === "active" && (
        <div className="grid grid-cols-2 gap-2">
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Resign this game? Your opponent wins.")) void act({ action: "resign" });
            }}
            className="rounded-pill bg-white py-2.5 text-sm text-red-600 ring-1 ring-line"
          >
            Resign
          </button>
          <button
            disabled={busy || myTurn || idleMin < 5}
            onClick={() => void act({ action: "claim" }, "You win: your opponent did not move.")}
            className="rounded-pill bg-white py-2.5 text-sm ring-1 ring-line disabled:opacity-40"
          >
            {myTurn || idleMin >= 5 ? "Claim win (no move)" : "Claim win in " + Math.ceil(5 - idleMin) + "m"}
          </button>
        </div>
      )}

      {(g.status === "finished" || g.status === "cancelled") && (
        <Link href="/dashboard/games" className="rounded-pill bg-gold py-3 text-center text-white">
          Play again
        </Link>
      )}
    </main>
  );
}

// END OF FILE
