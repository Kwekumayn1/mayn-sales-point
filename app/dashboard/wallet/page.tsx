"use client";

// My Wallet: two clear balances (money to sell with, and earnings), then
// three tabs: Load wallet, Withdraw profit, History.
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import TopupBox from "./topup-box";
import InstantBox from "./instant-box";
import WithdrawBox from "./withdraw-box";

const CED = "GH\u20B5";
const money = (n: number) => CED + " " + Number(n || 0).toFixed(2);

type Tab = "load" | "withdraw" | "history";
type Filter = "all" | "purchase" | "profit" | "team";

const WALLET_NAME: Record<string, string> = { purchase: "Purchase", profit: "Profit", team: "Team" };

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
        .select("id, amount, momo_reference, status, created_at")
        .eq("vendor_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("withdrawal_requests")
        .select("id, amount, momo_network, momo_number, status, created_at")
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
    return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink/60">Loading your wallet...</main>;
  }

  const pendingOut = withdrawals
    .filter((w) => !["paid", "rejected", "failed"].includes(String(w.status)))
    .reduce((a, w) => a + Number(w.amount), 0);
  const pendingIn = topups.filter((t) => t.status === "pending").length;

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
      <h1 className="text-2xl font-black text-ink">My Wallet</h1>
      <p className="text-sm text-ink/60">Load money to sell with, and cash out what you earn.</p>

      {/* Balances */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="msp-chrome relative overflow-hidden rounded-3xl p-5 text-white shadow-xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-red-200">Purchase wallet</p>
          <p className="mt-1 text-3xl font-black">{money(purchase)}</p>
          <p className="mt-1 text-xs text-white/70">Money to sell with: Buy for Customer, SMS units and USSD packs.</p>
          <div className="mt-4 flex gap-2">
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
        <div className="relative overflow-hidden rounded-3xl bg-white p-5 shadow-xl ring-1 ring-line">
          <div className="absolute inset-x-0 top-0 h-1.5 bg-leaf" />
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-leaf">Profit wallet</p>
          <p className="mt-1 text-3xl font-black text-ink">{money(profit)}</p>
          <p className="mt-1 text-xs text-ink/60">Your earnings from sales. Ready to withdraw to Mobile Money.</p>
          <div className="mt-4 flex gap-2">
            <button
              onClick={() => setTab("withdraw")}
              className="rounded-pill bg-leaf px-4 py-2 text-xs font-extrabold text-white shadow"
            >
              Withdraw
            </button>
          </div>
        </div>
      </section>

      {/* Small figures */}
      <section className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
          <p className="text-[11px] text-ink/55">Earned this month</p>
          <p className="text-base font-black text-leaf">{money(monthEarned)}</p>
        </div>
        <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
          <p className="text-[11px] text-ink/55">Withdrawals waiting</p>
          <p className="text-base font-black text-ink">{money(pendingOut)}</p>
        </div>
        <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
          <p className="text-[11px] text-ink/55">{team > 0 ? "Team wallet" : "Top-ups waiting"}</p>
          <p className="text-base font-black text-ink">{team > 0 ? money(team) : pendingIn}</p>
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
                {g.items.map((t: any) => {
                  const amt = Number(t.amount);
                  const plus = amt >= 0;
                  return (
                    <div key={t.id} className="flex items-center gap-3 px-3 py-3">
                      <span
                        className={
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-black " +
                          (plus ? "bg-green-50 text-leaf" : "bg-red-50 text-red-600")
                        }
                      >
                        {plus ? "\u2193" : "\u2191"}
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
