"use client";

// Admin: manual wallet top-ups. Each waiting request shows a 20-minute
// countdown; when it runs out the request expires and leaves this list.
// Late money? Use "Expired" below to bring a request back, then confirm it.
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import CountUp from "../../count-up";
import SmsBox from "./sms-box";
import ManualCredit from "./manual-credit";

const CED = "GH\u20B5";
const MINUTES = 20;

function startOf(r: any): number {
  return new Date(r.restored_at || r.created_at).getTime();
}
function secondsLeft(r: any, now: number): number {
  return Math.floor((startOf(r) + MINUTES * 60 * 1000 - now) / 1000);
}
function clock(sec: number): string {
  const s = Math.max(0, sec);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
function ago(t: string, now: number): string {
  const m = Math.max(0, Math.round((now - new Date(t).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  const h = Math.floor(m / 60);
  return h + " h ago";
}
const who = (r: any) =>
  (r.profiles && r.profiles.full_name ? r.profiles.full_name : "Vendor") +
  (r.profiles && r.profiles.vendor_id ? " (" + r.profiles.vendor_id + ")" : "");

const FIELDS = "id, vendor_id, amount, momo_reference, status, created_at";

export default function AdminWalletsPage() {
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [pending, setPending] = useState<any[]>([]);
  const [expired, setExpired] = useState<any[]>([]);
  const [today, setToday] = useState({ n: 0, total: 0 });
  const [processingId, setProcessingId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [note, setNote] = useState("");
  const [showExpired, setShowExpired] = useState(false);
  const [now, setNow] = useState(Date.now());
  // True once the top-up SQL step is in (requests then expire after 20 minutes)
  const [expiryOn, setExpiryOn] = useState(false);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 20000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tries with vendor names and restore times; falls back so requests never hide
  async function fetchRows(supabase: any, status: string, since?: string) {
    const tries = [
      FIELDS + ", restored_at, profiles!vendor_id(full_name, vendor_id)",
      FIELDS + ", profiles!vendor_id(full_name, vendor_id)",
      FIELDS,
    ];
    let lastErr = "";
    for (const f of tries) {
      let q = supabase.from("topup_requests").select(f).eq("status", status);
      if (since) q = q.gte("created_at", since);
      const r = await q.order("created_at", { ascending: status === "pending" }).limit(50);
      if (!r.error) return { rows: r.data ?? [], error: "" };
      lastErr = r.error.message;
    }
    return { rows: [], error: lastErr };
  }

  async function load() {
    const supabase: any = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";
    setAllowed(isAdmin);
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    // Expire requests older than 20 minutes first (needs the top-up SQL step)
    const ex = await supabase.rpc("msp_expire_topups");
    setExpiryOn(!ex.error);

    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const [p, e, c] = await Promise.all([
      fetchRows(supabase, "pending"),
      fetchRows(supabase, "expired", since),
      supabase.from("topup_requests").select("amount").eq("status", "confirmed").gte("created_at", dayStart.toISOString()),
    ]);
    setLoadError(p.error);
    setPending(p.rows);
    setExpired(e.rows);
    const conf: any[] = (c && c.data) || [];
    setToday({ n: conf.length, total: conf.reduce((a, r) => a + Number(r.amount || 0), 0) });
    setNow(Date.now());
    setLoading(false);
  }

  async function act(id: string, fn: string, args: any, doneText: string) {
    setProcessingId(id);
    setNote("");
    const supabase: any = createClient();
    const { error } = await supabase.rpc(fn, args);
    setProcessingId("");
    if (error) {
      setNote("Error: " + error.message);
      return;
    }
    setNote(doneText);
    void load();
  }

  function confirmOne(r: any) {
    if (!window.confirm("Load " + CED + Number(r.amount).toFixed(2) + " into " + who(r) + "'s wallet?\n\nReference " + r.momo_reference)) return;
    void act(r.id, "confirm_topup", { p_request_id: r.id }, "Loaded " + CED + Number(r.amount).toFixed(2) + " for " + who(r) + ".");
  }
  function rejectOne(r: any) {
    if (!window.confirm("Reject " + who(r) + "'s request of " + CED + Number(r.amount).toFixed(2) + "?")) return;
    void act(r.id, "reject_topup", { p_request_id: r.id, p_note: "Rejected by admin" }, "Rejected.");
  }
  function restoreOne(r: any) {
    void act(r.id, "msp_restore_topup", { p_request_id: r.id }, "Brought back for 20 more minutes. Confirm it above.");
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-6">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-line" />
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="h-28 animate-pulse rounded-3xl bg-line/70" />
          <div className="h-28 animate-pulse rounded-3xl bg-line/50" />
        </div>
      </main>
    );
  }
  if (!allowed) {
    return <main className="mx-auto max-w-4xl px-6 py-16 text-sm text-ink/60">You do not have access to this page.</main>;
  }

  // Hide the moment the countdown ends, even before the next refresh
  // (Without the SQL step nothing expires, so every waiting request stays listed.)
  const live = expiryOn ? pending.filter((r) => secondsLeft(r, now) > 0) : pending;
  const waitingTotal = live.reduce((a, r) => a + Number(r.amount || 0), 0);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-4">
      <div className="msp-rise">
        <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
        <h1 className="text-2xl font-black text-ink">Wallet top-ups</h1>
        <p className="text-sm text-ink/60">
          Requests expire after {MINUTES} minutes without a confirmation. This page refreshes by itself.
        </p>
      </div>

      <section className="mt-4 grid grid-cols-2 gap-3">
        <div className="msp-rise" style={{ animationDelay: "60ms" }}>
          <div className="msp-chrome relative h-full overflow-hidden rounded-3xl p-4 text-white">
            <span className="msp-drift pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-red-500/25 blur-2xl" />
            <p className="relative flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-red-200">
              {live.length > 0 && <span className="msp-breathe inline-block h-2 w-2 rounded-full bg-amber-300" />}
              Waiting now
            </p>
            <p className="relative mt-1 text-3xl font-black">
              <CountUp value={live.length} />
            </p>
            <p className="relative text-xs text-white/70">
              <CountUp value={waitingTotal} decimals={2} prefix={CED + " "} /> to check
            </p>
          </div>
        </div>
        <div className="msp-rise" style={{ animationDelay: "130ms" }}>
          <div className="relative h-full overflow-hidden rounded-3xl bg-white p-4 ring-1 ring-line">
            <div className="absolute inset-x-0 top-0 h-1.5 bg-leaf" />
            <p className="text-[11px] font-bold uppercase tracking-wide text-leaf">Loaded today</p>
            <p className="mt-1 text-3xl font-black text-ink">
              <CountUp value={today.n} />
            </p>
            <p className="text-xs text-ink/60">
              <CountUp value={today.total} decimals={2} prefix={CED + " "} /> confirmed
            </p>
          </div>
        </div>
      </section>

      {note && (
        <p className="msp-rise mt-4 rounded-xl bg-paper px-3 py-2 text-sm font-semibold text-ink">{note}</p>
      )}

      <h2 className="mt-6 text-lg font-black text-ink">Waiting requests</h2>
      {loadError && <p className="mt-2 text-sm text-red-600">Could not load the requests: {loadError}</p>}
      {!loadError && live.length === 0 && (
        <div className="msp-rise mt-3 rounded-2xl border border-dashed border-line p-6 text-center">
          <p className="msp-float text-2xl">{"\u2728"}</p>
          <p className="mt-1 text-sm font-bold text-ink">All clear</p>
          <p className="text-xs text-ink/60">New requests appear here by themselves.</p>
        </div>
      )}
      <div className="mt-3 flex flex-col gap-3">
        {live.map((r: any, i: number) => {
          const left = secondsLeft(r, now);
          const pct = Math.max(0, Math.min(100, (left / (MINUTES * 60)) * 100));
          const urgent = left < 5 * 60;
          return (
            <div
              key={r.id}
              className={"msp-rise rounded-2xl bg-white p-4 ring-1 " + (urgent ? "ring-amber-300" : "ring-line")}
              style={{ animationDelay: i * 70 + "ms" }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-ink">{who(r)}</p>
                  <p className="text-[11px] text-ink/55">
                    Ref <b className="tracking-wider text-ink">{r.momo_reference}</b> | {ago(r.created_at, now)}
                    {r.restored_at ? " | brought back" : ""}
                  </p>
                </div>
                <p className="shrink-0 text-xl font-black text-ink">
                  {CED}
                  {Number(r.amount).toFixed(2)}
                </p>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/60">
                  <div
                    className={"h-full rounded-full transition-all duration-1000 " + (urgent ? "bg-amber-400" : "bg-leaf")}
                    style={{ width: pct + "%" }}
                  />
                </div>
                <span className={"text-xs font-black tabular-nums " + (urgent ? "text-amber-600" : "text-ink/60")}>
                  {expiryOn ? clock(left) : "no expiry"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  onClick={() => confirmOne(r)}
                  disabled={processingId === r.id}
                  className="msp-lift rounded-pill bg-leaf py-2.5 text-sm font-extrabold text-white disabled:opacity-60"
                >
                  {processingId === r.id ? "Working..." : "Confirm"}
                </button>
                <button
                  onClick={() => rejectOne(r)}
                  disabled={processingId === r.id}
                  className="msp-lift rounded-pill bg-white py-2.5 text-sm font-bold text-ink ring-1 ring-line disabled:opacity-60"
                >
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <SmsBox pending={live} onDone={load} />

      <div className="mt-6">
        <button
          onClick={() => setShowExpired(!showExpired)}
          className="flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-bold text-ink ring-1 ring-line"
        >
          <span>Expired in the last 24 hours ({expired.length})</span>
          <span className="text-ink/50">{showExpired ? "Hide" : "Show"}</span>
        </button>
        {showExpired && (
          <div className="msp-rise mt-2 divide-y divide-line/70 rounded-2xl bg-white ring-1 ring-line">
            {expired.length === 0 && <p className="px-4 py-3 text-sm text-ink/60">None.</p>}
            {expired.map((r: any) => (
              <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink">
                    {who(r)} | {CED}
                    {Number(r.amount).toFixed(2)}
                  </p>
                  <p className="text-[11px] text-ink/55">
                    Ref {r.momo_reference} | asked {ago(r.created_at, now)}
                  </p>
                </div>
                <button
                  onClick={() => restoreOne(r)}
                  disabled={processingId === r.id}
                  className="shrink-0 rounded-pill bg-paper px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-line disabled:opacity-60"
                >
                  Bring back
                </button>
              </div>
            ))}
            <p className="px-4 py-2 text-[11px] text-ink/50">
              Money arrived after a request expired? Bring it back, then confirm it in Waiting requests.
            </p>
          </div>
        )}
      </div>

      <ManualCredit />
    </main>
  );
}

// END OF FILE
