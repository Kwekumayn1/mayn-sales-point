"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import LeaderEarnings from "./leader-earnings";
import RateCard from "./rate-card";
import MtnOnlyNote from "../mtn-only-note";

const CED = "GH₵";
const NETWORKS = ["MTN Mobile Money", "Telecel Cash", "AirtelTigo Money"];

type Member = { name: string; code: string; phone: string; role: string; joined: string; blocked: boolean; members: number };
type Overview = {
  role: string | null;
  code: string;
  team_balance: number;
  team_earned: number;
  upline: { name: string; code: string; phone: string } | null;
  members: Member[];
};

export default function TeamPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [o, setO] = useState<Overview | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [w, setW] = useState({ amount: "", network: NETWORKS[0], number: "", name: "" });
  const [wBusy, setWBusy] = useState(false);
  const [wMsg, setWMsg] = useState("");
  const [wErr, setWErr] = useState("");

  async function load() {
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("team_overview");
    if (error) setErr(error.message);
    else setO(data as Overview);
    setLoading(false);
  }

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, []);

  async function withdraw(e: any) {
    e.preventDefault();
    setWErr("");
    setWMsg("");
    const amount = Number(w.amount);
    if (!(amount > 0)) return setWErr("Enter a valid amount.");
    if (!w.number.trim()) return setWErr("Enter your Mobile Money number.");
    setWBusy(true);
    const supabase: any = createClient();
    const { error } = await supabase.rpc("request_withdrawal", {
      p_amount: amount,
      p_momo_network: w.network,
      p_momo_number: w.number.trim(),
      p_account_name: w.name.trim() || null,
      p_note: "Team wallet",
      p_wallet: "team",
    });
    setWBusy(false);
    if (error) return setWErr(error.message);
    setW({ ...w, amount: "" });
    setWMsg("Withdrawal requested. The money is on hold until an admin pays it.");
    void load();
  }

  if (loading) return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink/60">Loading...</main>;
  if (err) return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-red-600">{err}</main>;
  if (!o || !o.role) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink/70">
        Teams are for 1st-level vendors and the people who join their team links.
      </main>
    );
  }

  const link = origin + "/signup?team=" + encodeURIComponent(o.code);
  const canRecruit = o.role === "leader" || o.role === "manager";
  const joinsAs = o.role === "leader" ? "Team Managers" : "Sellers";
  const title = o.role === "leader" ? "Team Leader" : o.role === "manager" ? "Team Manager" : "Team Seller";
  const box = "mt-1 w-full rounded-xl border border-line bg-white p-3 text-sm";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/50">My Team</p>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-1 text-sm text-ink/60">
          {o.role === "leader" &&
            "Recruit Team Managers. Every sale made by their sellers pays you a team cut in your Team wallet."}
          {o.role === "manager" &&
            "Recruit Sellers. You set your price within the admin's range; you earn the gap on every sale your sellers make."}
          {o.role === "seller" &&
            "You sell with your store link and USSD. Your buying price is your manager's price; you keep whatever you add on top."}
        </p>
      </div>

      {o.upline && (
        <section className="rounded-2xl border border-line bg-white p-4 text-sm">
          <div className="text-xs text-ink/50">{o.role === "seller" ? "Your manager" : "Your team leader"}</div>
          <div className="font-semibold">
            {o.upline.name} (ID {o.upline.code})
          </div>
          {o.upline.phone && (
            <a href={"tel:" + o.upline.phone} className="text-indigo underline">
              {o.upline.phone}
            </a>
          )}
        </section>
      )}

      {canRecruit && (
        <section className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-4 text-sm">
          <h2 className="font-bold">Your team link</h2>
          <p className="text-xs text-ink/60">People who sign up with this link join you as {joinsAs}.</p>
          <div className="break-all rounded-xl bg-paper p-3 font-semibold text-indigo">{link}</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="rounded-pill bg-gold px-4 py-2 font-bold text-white">
              {copied ? "Copied" : "Copy link"}
            </button>
            <a
              href={"https://wa.me/?text=" + encodeURIComponent("Join my team on Mayn Sales Point: " + link)}
              target="_blank"
              rel="noreferrer"
              className="rounded-pill border border-line px-4 py-2 font-semibold"
            >
              Share on WhatsApp
            </a>
          </div>
        </section>
      )}

      {o.role === "manager" && (
        <a href="/dashboard/team-prices" className="rounded-2xl border-2 border-gold bg-white p-4 text-sm font-semibold text-indigo">
          Set your team prices &rarr;
        </a>
      )}

      {o.role === "leader" && (
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 text-sm">
          <h2 className="font-bold">Team wallet</h2>
          <div className="flex gap-6">
            <div>
              <div className="text-xs text-ink/50">Balance</div>
              <div className="text-xl font-bold text-leaf">
                {CED} {Number(o.team_balance).toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink/50">Earned in total</div>
              <div className="text-xl font-bold">
                {CED} {Number(o.team_earned).toFixed(2)}
              </div>
            </div>
          </div>
          <form onSubmit={withdraw} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <MtnOnlyNote />
            </div>
            <label className="text-xs text-ink/60">
              Amount (GHS)
              <input
                inputMode="decimal"
                className={box}
                value={w.amount}
                onChange={(e: any) => setW({ ...w, amount: e.target.value })}
              />
            </label>
            <label className="text-xs text-ink/60">
              Network
              <select className={box} value={w.network} onChange={(e: any) => setW({ ...w, network: e.target.value })}>
                {NETWORKS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-ink/60">
              Mobile Money number
              <input className={box} value={w.number} onChange={(e: any) => setW({ ...w, number: e.target.value })} />
            </label>
            <label className="text-xs text-ink/60">
              Account name (optional)
              <input className={box} value={w.name} onChange={(e: any) => setW({ ...w, name: e.target.value })} />
            </label>
            <button
              type="submit"
              disabled={wBusy}
              className="rounded-pill bg-gold py-3 font-bold text-white disabled:opacity-60 sm:col-span-2"
            >
              {wBusy ? "Requesting..." : "Withdraw from Team wallet"}
            </button>
          </form>
          {wErr && <p className="text-red-600">{wErr}</p>}
          {wMsg && <p className="text-leaf">{wMsg}</p>}
          <p className="text-xs text-ink/50">Your normal store profits stay in My Wallet, separate from this.</p>
        </section>
      )}

      {o.role === "leader" && <LeaderEarnings />}
      {o.role === "leader" && <RateCard />}

      {canRecruit && (
        <section className="rounded-2xl border border-line bg-white p-4 text-sm">
          <h2 className="mb-2 font-bold">
            Your {joinsAs} ({o.members.length})
          </h2>
          {o.members.length === 0 && <p className="text-ink/60">Nobody yet. Share your team link.</p>}
          {o.members.map((m) => (
            <div key={m.code} className="flex justify-between gap-2 border-b border-line/60 py-2">
              <span>
                <span className="font-semibold">{m.name || "No name"}</span> (ID {m.code})
                {m.blocked && <span className="ml-1 text-xs text-red-600">blocked</span>}
                <span className="block text-xs text-ink/50">
                  {m.phone || ""} {m.joined ? " - joined " + new Date(m.joined).toLocaleDateString() : ""}
                </span>
              </span>
              {o.role === "leader" && <span className="text-right text-xs text-ink/60">{m.members} sellers</span>}
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

// END OF FILE
                  
