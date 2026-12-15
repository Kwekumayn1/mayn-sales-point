"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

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

function opp(g: any, me: string) {
  if (g.white === me) return g.black_name || (g.invited_name ? g.invited_name + " (invited)" : "Waiting for player");
  return g.white_name || "Waiting for player";
}

export default function GamesLobby() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState("");
  const [color, setColor] = useState("random");

  async function load() {
    const res = await fetch("/api/games/dame", { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) setErr(j.error || "Could not load games.");
    else setData(j);
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, []);

  async function create() {
    setBusy(true);
    setErr("");
    try {
      const j = await api({ action: "create", invite: invite.trim(), color });
      router.push("/dashboard/games/play?id=" + j.id);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }

  async function join(id: string) {
    setBusy(true);
    setErr("");
    try {
      await api({ action: "join", id });
      router.push("/dashboard/games/play?id=" + id);
    } catch (e: any) {
      setErr(e.message);
      void load();
    }
    setBusy(false);
  }

  async function decline(id: string) {
    setBusy(true);
    try {
      await api({ action: "cancel", id });
    } catch (e: any) {
      setErr(e.message);
    }
    await load();
    setBusy(false);
  }

  const me = data ? data.me : "";
  const active = data ? data.mine.filter((g: any) => g.status === "active") : [];
  const waiting = data ? data.mine.filter((g: any) => g.status === "waiting" && g.created_by === me) : [];
  const done = data ? data.mine.filter((g: any) => g.status === "finished").slice(0, 8) : [];
  const card = "rounded-2xl border border-line bg-white p-4";
  const box = "w-full rounded-xl border border-line bg-white p-3 text-sm";

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/50">Games</p>
        <h1 className="text-3xl font-black">
          Dame <span className="text-gold">Live</span>
        </h1>
        <p className="mt-1 text-sm text-ink/60">10x10 Ghana dame. Play the computer or challenge another vendor live.</p>
        {data && (
          <p className="mt-2 text-sm font-semibold">
            Your record: <span className="text-leaf">{data.stats.wins} won</span> &middot;{" "}
            <span className="text-red-600">{data.stats.losses} lost</span> &middot; {data.stats.draws} drawn
          </p>
        )}
      </div>

      {err && <p className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700">{err}</p>}

      {data && data.invites.length > 0 && (
        <section className={card + " border-2 border-gold"}>
          <h2 className="font-bold">You have been challenged!</h2>
          {data.invites.map((g: any) => (
            <div key={g.id} className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span>
                <b>{g.creator_name}</b> wants to play
              </span>
              <span className="flex gap-2">
                <button disabled={busy} onClick={() => void join(g.id)} className="rounded-pill bg-gold px-4 py-1.5 text-xs text-white">
                  Accept
                </button>
                <button disabled={busy} onClick={() => void decline(g.id)} className="rounded-pill px-3 py-1.5 text-xs ring-1 ring-line">
                  Decline
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      {active.length > 0 && (
        <section className={card}>
          <h2 className="font-bold">Your games now</h2>
          {active.map((g: any) => {
            const myTurn = (g.white === me ? 1 : -1) === g.turn;
            return (
              <Link key={g.id} href={"/dashboard/games/play?id=" + g.id} className="mt-2 flex items-center justify-between rounded-xl bg-paper px-3 py-2 text-sm">
                <span>vs <b>{opp(g, me)}</b></span>
                <span className={`rounded-pill px-3 py-1 text-xs font-bold ${myTurn ? "bg-gold text-white" : "bg-white"}`}>
                  {myTurn ? "Your turn" : "Their turn"}
                </span>
              </Link>
            );
          })}
        </section>
      )}

      <section className="grid gap-3 sm:grid-cols-2">
        <div className={card}>
          <h2 className="font-bold">Play the computer</h2>
          <p className="text-xs text-ink/60">Free practice, any time.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {["easy", "medium", "hard"].map((l) => (
              <Link key={l} href={"/dashboard/games/computer?level=" + l} className="rounded-pill bg-indigo py-2 text-center text-xs font-bold capitalize text-white">
                {l}
              </Link>
            ))}
          </div>
        </div>

        <div className={card}>
          <h2 className="font-bold">Challenge a vendor</h2>
          <p className="text-xs text-ink/60">Leave the ID empty to let anyone join.</p>
          <input className={box + " mt-2"} inputMode="numeric" placeholder="Their vendor ID (optional)" value={invite} onChange={(e: any) => setInvite(e.target.value)} />
          <select className={box + " mt-2"} value={color} onChange={(e: any) => setColor(e.target.value)}>
            <option value="random">I play: random colour</option>
            <option value="white">I play: white (moves first)</option>
            <option value="black">I play: red</option>
          </select>
          <button disabled={busy} onClick={() => void create()} className="mt-2 w-full rounded-pill bg-gold py-2.5 text-sm text-white">
            {busy ? "..." : "Create free challenge"}
          </button>
        </div>
      </section>

      <section className={card}>
        <h2 className="font-bold">Open challenges</h2>
        {!data && <p className="text-sm text-ink/60">Loading...</p>}
        {data && data.open.length === 0 && <p className="text-sm text-ink/60">No open challenges right now. Create one!</p>}
        {data &&
          data.open.map((g: any) => (
            <div key={g.id} className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span>
                <b>{g.creator_name}</b> <span className="text-xs text-ink/50">plays {g.white ? "white" : "red"}</span>
              </span>
              <button disabled={busy} onClick={() => void join(g.id)} className="rounded-pill bg-gold px-4 py-1.5 text-xs text-white">
                Join
              </button>
            </div>
          ))}
        {waiting.length > 0 && (
          <div className="mt-3 border-t border-line pt-2">
            <p className="text-xs font-bold text-ink/60">Your waiting challenges</p>
            {waiting.map((g: any) => (
              <Link key={g.id} href={"/dashboard/games/play?id=" + g.id} className="mt-1 block text-sm text-indigo underline">
                Game {g.code} {g.invited_name ? "(for " + g.invited_name + ")" : "(open)"}
              </Link>
            ))}
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className={card}>
          <h2 className="font-bold">Recent results</h2>
          {done.map((g: any) => {
            const mine = g.white === me ? "white" : "black";
            const r = g.winner === "draw" ? "Draw" : g.winner === mine ? "Won" : "Lost";
            return (
              <div key={g.id} className="mt-1 flex justify-between text-sm">
                <span>vs {opp(g, me)}</span>
                <span className={r === "Won" ? "font-bold text-leaf" : r === "Lost" ? "text-red-600" : ""}>{r}</span>
              </div>
            );
          })}
        </section>
      )}

      <p className="text-center text-xs text-ink/50">Tournaments are coming next.</p>
    </main>
  );
}

// END OF FILE
    
