"use client";

// My Wallet: two clear balances (money to sell with, and earnings), a 7-day
// earnings chart, then three tabs: Load wallet, Withdraw profit, History.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import CountUp from "../count-up";
import TopupBox, { secondsLeft } from "./topup-box";
import InstantBox from "./instant-box";
import WithdrawBox from "./withdraw-box";

const CED = "GH\u20B5";

type Tab = "load" | "withdraw" | "history";
type Filter = "all" | "purchase" | "profit" | "team";

const WALLET_NAME: Record<string, string> = { purchase: "Purchase", profit: "Profit", team: "Team" };

// What a wallet line is, for its icon and colour
function kindOf(t: any): { icon: string; tint: string } {
  const r = String(t.reason || "");
  const amt = Number(t.amount);
  if (/withdraw/i.test(r)) return { icon: "\u2197", tint: "bg-slate-100 text-ink" };
  if (amt >= 0 && /top.?up|load|instant|deposit|credit/i.test(r)) return { icon: "\u2913", tint: "bg-green-50 text-leaf" };
  if (amt >= 0) return { icon: "\u2605", tint: "bg-amber-50 text-amber-600" };
  return { icon: "\u2191", tint: "bg-red-50 text-red-600" };
}

function dayLabel(t: string) {
  const d = new Date(t);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "Today";
  if (same(d, y)) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export default function WalletPage() {
  const [loading, setLoading] = useState(true);
  const [purchase, setPurchase] = useState(0);
  const [profit, setProfit] = useState(0);
  const [team, setTeam] = useState(0);
  const [monthEarned, setMonthEarned] = useState(0);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [topups, setTopups] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [tab, setTab] = useState<Tab>("load");
  const [method, setMethod] = useState<"instant" | "manual">("instant");
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    // Coming back from a payment page: stay on Load wallet
    if (new URLSearchParams(window.location.search).get("tab") === "withdraw") setTab("withdraw");
    void load();
  }, []);

  async function load() {
    const supabase: any = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }

    // Manual top-ups older than 20 minutes expire first (needs the top-up SQL step)
    await supabase.rpc("msp_expire_topups");

    const [bal, txns, tps, wds] = await Promise.all([
      supabase.rpc("my_wallet_balances"),
      supabase
        .from("wallet_transactions")
        .select("id, wallet_type, amount, reason, created_at")
        .eq("vendor_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("topup_requests")
        .select("id, amount, momo_reference, status, created_at, restored_at")
        .eq("vendor_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30)
        .then(async (r: any) =>
          r.error
            ? await supabase
                .from("topup_requests")
                .select("id, amount, momo_reference, status, created_at")
                .eq("vendor_id", user.id)
                .order("created_at", { ascending: false })
                .limit(30)
            : r
        ),
      supabase
        .from("withdrawal_requests")
        .select("id, amount, momo_network, momo_number, status, admin_note, created_at")
        .eq("vendor_id", user.id)
        .order("created_at", { ascending: false }),
    ]);

    const all: any[] = txns.data ?? [];
    const row = Array.isArray(bal.data) ? bal.data[0] : bal.data;
    if (row) {
      setPurchase(Number(row.purchase) || 0);
      setProfit(Number(row.profit) || 0);
      setTeam(Number(row.team) || 0);
    } else {
      // Older database without my_wallet_balances: add up what we have
      let p = 0;
      let pr = 0;
      let tm = 0;
      all.forEach((t) => {
        if (t.wallet_type === "purchase") p += Number(t.amount);
        if (t.wallet_type === "profit") pr += Number(t.amount);
        if (t.wallet_type === "team") tm += Number(t.amount);
      });
      setPurchase(p);
      setProfit(pr);
      setTeam(tm);
    }
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    setMonthEarned(
      all
        .filter((t) => t.wallet_type !== "purchase" && Number(t.amount) > 0 && new Date(t.created_at).getTime() >= monthStart)
        .reduce((a, t) => a + Number(t.amount), 0)
    );
    setTransactions(all);
    setTopups(tps.data ?? []);
    setWithdrawals(wds.data ?? []);
    setLoading(false);
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 pt-4">
        <div className="h-7 w-32 animate-pulse rounded-lg bg-line" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="h-40 animate-pulse rounded-3xl bg-line/70" />
          <div className="h-40 animate-pulse rounded-3xl bg-line/50" />
        </div>
        <div className="mt-3 h-24 animate-pulse rounded-3xl bg-line/40" />
      </main>
    );
  }

  const pendingOut = withdrawals
    .filter((w) => !["paid", "rejected", "failed"].includes(String(w.status)))
    .reduce((a, w) => a + Number(w.amount), 0);
  const nowMs = Date.now();
  const pendingIn = topups.filter((t) => t.status === "pending" && secondsLeft(t, nowMs) > 0).length;

  // Earnings (profit + team) for each of the last 7 days
  const days: { label: string; total: number }[] = [];
  for (let k = 6; k >= 0; k--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - k);
    const end = d.getTime() + 24 * 3600 * 1000;
    const total = transactions
      .filter((t) => t.wallet_type !== "purchase" && Number(t.amount) > 0)
      .filter((t) => {
        const x = new Date(t.created_at).getTime();
        return x >= d.getTime() && x < end;
      })
      .reduce((a, t) => a + Number(t.amount), 0);
    days.push({ label: k === 0 ? "Today" : d.toLocaleDateString("en-GB", { weekday: "short" }), total });
  }
  const weekTotal = days.reduce((a, d) => a + d.total, 0);
  const peak = Math.max(1, ...days.map((d) => d.total));

  const shown = transactions.filter((t) => filter === "all" || t.wallet_type === filter).slice(0, 80);
  const groups: { day: string; items: any[] }[] = [];
  shown.forEach((t) => {
    const d = dayLabel(t.created_at);
    let g = groups.find((x) => x.day === d);
    if (!g) {
      g = { day: d, items: [] };
      groups.push(g);
    }
    g.items.push(t);
  });

  const tabBtn = (k: Tab, label: string) => (
    <button
      key={k}
      onClick={() => setTab(k)}
      className={
        "rounded-pill py-2.5 text-sm font-extrabold transition " +
        (tab === k ? "bg-ink text-white shadow" : "bg-white text-ink ring-1 ring-line")
      }
    >
      {label}
    </button>
  );

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-4">
      <div className="msp-rise">
        <h1 className="text-2xl font-black text-ink">My Wallet</h1>
        <p className="text-sm text-ink/60">Load money to sell with, and cash out what you earn.</p>
      </div>

      {/* Balances */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="msp-rise" style={{ animationDelay: "60ms" }}>
        <div className="msp-chrome relative h-full overflow-hidden rounded-3xl p-5 text-white shadow-xl">
          <span className="msp-drift pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-gold/25 blur-2xl" />
          <span className="msp-drift-slow pointer-events-none absolute -bottom-14 left-6 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
          <p className="relative flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-red-200">
            <span className="msp-breathe inline-block h-1.5 w-1.5 rounded-full bg-red-300" />
            Purchase wallet
          </p>
          <p className="relative mt-1 text-3xl font-black">
            <CountUp value={purchase} decimals={2} prefix={CED + " "} />
          </p>
          <p className="relative mt-1 text-xs text-white/70">Money to sell with: Buy for Customer, SMS units and USSD packs.</p>
          <div className="relative mt-4 flex gap-2">
            <button
              onClick={() => setTab("load")}
              className="rounded-pill bg-gold px-4 py-2 text-xs font-extrabold text-white shadow"
            >
              + Load wallet
            </button>
            <Link href="/dashboard/wallet-order" className="rounded-pill bg-white/15 px-4 py-2 text-xs font-extrabold text-white">
              Buy for Customer
            </Link>
          </div>
        </div>
        </div>
        <div className="msp-rise" style={{ animationDelay: "140ms" }}>
        <div className="relative h-full overflow-hidden rounded-3xl bg-white p-5 shadow-xl ring-1 ring-line">
          <div className="absolute inset-x-0 top-0 h-1.5 bg-leaf" />
          <span className="msp-drift-slow pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-green-200/40 blur-2xl" />
          <p className="relative text-[11px] font-bold uppercase tracking-[0.16em] text-leaf">Profit wallet</p>
          <p className="relative mt-1 text-3xl font-black text-ink">
            <CountUp value={profit} decimals={2} prefix={CED + " "} />
          </p>
          <p className="relative mt-1 text-xs text-ink/60">Your earnings from sales. Ready to withdraw to Mobile Money.</p>
          <div className="relative mt-4 flex gap-2">
            <button
              onClick={() => setTab("withdraw")}
              className="rounded-pill bg-leaf px-4 py-2 text-xs font-extrabold text-white shadow"
            >
              Withdraw
            </button>
          </div>
        </div>
        </div>
      </section>

      {/* Small figures */}
      <section className="mt-3 grid grid-cols-3 gap-2">
        {[
          { label: "Earned this month", node: <CountUp value={monthEarned} decimals={2} prefix={CED + " "} />, cls: "text-leaf" },
          { label: "Withdrawals waiting", node: <CountUp value={pendingOut} decimals={2} prefix={CED + " "} />, cls: "text-ink" },
          team > 0
            ? { label: "Team wallet", node: <CountUp value={team} decimals={2} prefix={CED + " "} />, cls: "text-ink" }
            : { label: "Top-ups waiting", node: <CountUp value={pendingIn} />, cls: pendingIn > 0 ? "text-amber-600" : "text-ink" },
        ].map((f, i) => (
          <div
            key={f.label}
            className="msp-rise msp-lift rounded-2xl bg-white p-3 ring-1 ring-line"
            style={{ animationDelay: 200 + i * 70 + "ms" }}
          >
            <p className="text-[11px] text-ink/55">{f.label}</p>
            <p className={"text-base font-black " + f.cls}>{f.node}</p>
          </div>
        ))}
      </section>

      {/* Earnings, last 7 days */}
      <section className="msp-rise mt-3 rounded-3xl bg-white p-4 ring-1 ring-line" style={{ animationDelay: "380ms" }}>
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-black text-ink">Earnings, last 7 days</p>
          <p className="text-sm font-black text-leaf">
            <CountUp value={weekTotal} decimals={2} prefix={CED + " "} />
          </p>
        </div>
        <div className="mt-3 flex h-24 items-end gap-2">
          {days.map((d, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div
                className={"msp-grow w-full rounded-t-lg " + (i === 6 ? "bg-leaf" : "bg-leaf/35")}
                style={{ height: Math.max(4, (d.total / peak) * 100) + "%", animationDelay: 450 + i * 60 + "ms" }}
                title={CED + " " + d.total.toFixed(2)}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-2">
          {days.map((d, i) => (
            <p key={i} className={"flex-1 text-center text-[10px] " + (i === 6 ? "font-black text-ink" : "text-ink/50")}>
              {d.label}
            </p>
          ))}
        </div>
      </section>

      {/* Tabs */}
      <section className="mt-5 grid grid-cols-3 gap-2">
        {tabBtn("load", "Load wallet")}
        {tabBtn("withdraw", "Withdraw")}
        {tabBtn("history", "History")}
      </section>

      {tab === "load" && (
        <section className="mt-4">
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-paper p-1.5">
            <button
              onClick={() => setMethod("instant")}
              className={
                "rounded-xl px-3 py-2.5 text-left text-sm font-extrabold " +
                (method === "instant" ? "bg-white text-ink shadow" : "text-ink/60")
              }
            >
              {"\u26A1"} Instant
              <span className="block text-[11px] font-semibold text-ink/55">Pay by MoMo, loads automatically</span>
            </button>
            <button
              onClick={() => setMethod("manual")}
              className={
                "rounded-xl px-3 py-2.5 text-left text-sm font-extrabold " +
                (method === "manual" ? "bg-white text-ink shadow" : "text-ink/60")
              }
            >
              {"\u{1F4E4}"} Send to admin
              <span className="block text-[11px] font-semibold text-ink/55">No charge, admin confirms</span>
            </button>
          </div>
          <div className="mt-3">
            {method === "instant" ? <InstantBox onChange={load} /> : <TopupBox topups={topups} onChange={load} />}
          </div>
        </section>
      )}

      {tab === "withdraw" && (
        <section className="mt-4">
          <WithdrawBox withdrawals={withdrawals} onChange={load} available={profit} />
        </section>
      )}

      {tab === "history" && (
        <section className="mt-4">
          <div className="flex flex-wrap gap-2">
            {(["all", "purchase", "profit", "team"] as Filter[])
              .filter((f) => f !== "team" || transactions.some((t) => t.wallet_type === "team"))
              .map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={
                    "rounded-pill px-3 py-1.5 text-xs font-bold " +
                    (filter === f ? "bg-gold text-white" : "bg-white text-ink ring-1 ring-line")
                  }
                >
                  {f === "all" ? "All" : WALLET_NAME[f]}
                </button>
              ))}
          </div>
          {groups.length === 0 && <p className="mt-4 text-sm text-ink/60">No activity yet.</p>}
          {groups.map((g) => (
            <div key={g.day} className="mt-4">
              <p className="text-xs font-black uppercase tracking-wide text-ink/50">{g.day}</p>
              <div className="mt-1 divide-y divide-line/70 overflow-hidden rounded-2xl bg-white ring-1 ring-line">
                {g.items.map((t: any, i: number) => {
                  const amt = Number(t.amount);
                  const plus = amt >= 0;
                  const k = kindOf(t);
                  return (
                    <div
                      key={t.id}
                      className="msp-rise flex items-center gap-3 px-3 py-3"
                      style={{ animationDelay: Math.min(i, 10) * 40 + "ms" }}
                    >
                      <span
                        className={"flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-black " + k.tint}
                      >
                        {k.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{t.reason}</p>
                        <p className="text-[11px] text-ink/50">
                          {WALLET_NAME[t.wallet_type] || t.wallet_type} wallet |{" "}
                          {new Date(t.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                      <span className={"shrink-0 text-sm font-black " + (plus ? "text-leaf" : "text-red-600")}>
                        {plus ? "+" : "-"}
                        {CED}
                        {Math.abs(amt).toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}

// END OF FILE
