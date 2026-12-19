"use client";

// Manual top-up: the vendor gets a reference, sends MoMo to the admin, and the
// admin confirms. A request not confirmed within 20 minutes expires and disappears.
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const PAY_NUMBER = "0247205450";
const PAY_NAME = "JO FORD VENTURES";
const CEDI = "GH\u20B5";
export const TOPUP_MINUTES = 20;

function startOf(t: any): number {
  return new Date(t.restored_at || t.created_at).getTime();
}

// Seconds left before a waiting request expires (0 or less = time is up)
export function secondsLeft(t: any, now: number): number {
  return Math.floor((startOf(t) + TOPUP_MINUTES * 60 * 1000 - now) / 1000);
}

function clock(sec: number): string {
  const s = Math.max(0, sec);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

export default function TopupBox(props: { topups: any[]; onChange: () => void }) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState("");

  // Ticks every second for the countdowns
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function request(e: any) {
    e.preventDefault();
    setError("");
    const value = Number(amount);
    if (Number.isNaN(value) || 0 >= value) {
      setError("Enter a valid amount.");
      return;
    }
    const supabase: any = createClient();
    setBusy(true);
    const { error: err } = await supabase.rpc("vendor_request_topup", { p_amount: value });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setAmount("");
    props.onChange();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  // Waiting requests still inside their 20 minutes (expired ones vanish)
  const waiting = props.topups.filter((t: any) => t.status === "pending" && secondsLeft(t, now) > 0);
  const done = props.topups.filter((t: any) => t.status === "confirmed" || t.status === "rejected").slice(0, 8);

  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-line">
      <h2 className="text-lg font-black text-ink">Send to the admin by MoMo</h2>
      <ol className="mt-2 space-y-1 text-sm text-ink/70">
        <li>
          <b>1.</b> Enter the amount and tap <b>Get my reference</b>.
        </li>
        <li>
          <b>2.</b> Send exactly that amount to {PAY_NUMBER} ({PAY_NAME}) with the reference.
        </li>
        <li>
          <b>3.</b> The admin confirms it within {TOPUP_MINUTES} minutes, or the request expires.
        </li>
      </ol>

      <form onSubmit={request} className="mt-4">
        <label className="text-sm font-extrabold text-ink">Amount</label>
        <div className="mt-1 flex items-center rounded-2xl border-2 border-ink bg-white px-4 focus-within:border-gold">
          <span className="text-xl font-black text-ink/50">{CEDI}</span>
          <input
            required
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(e: any) => setAmount(e.target.value)}
            className="w-full bg-transparent px-2 py-3 text-2xl font-black text-ink outline-none placeholder:text-ink/30"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="mt-3 w-full rounded-pill bg-ink py-4 text-base font-extrabold text-white disabled:opacity-60"
        >
          {busy ? "Please wait..." : "Get my reference"}
        </button>
      </form>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>}

      {waiting.map((t: any, i: number) => {
        const left = secondsLeft(t, now);
        const pct = Math.max(0, Math.min(100, (left / (TOPUP_MINUTES * 60)) * 100));
        const urgent = left < 5 * 60;
        return (
          <div key={t.id} className="msp-rise mt-4" style={{ animationDelay: i * 80 + "ms" }}>
          <div className="msp-chrome rounded-2xl p-4 text-sm text-white">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-red-200">
                <span className="msp-breathe inline-block h-2 w-2 rounded-full bg-amber-300" />
                Waiting for your MoMo
              </p>
              <p className={"text-sm font-black tabular-nums " + (urgent ? "text-amber-300" : "text-white")}>
                {clock(left)}
              </p>
            </div>
            <p className="mt-2">
              Send <b className="text-lg">{CEDI}{Number(t.amount).toFixed(2)}</b> to <b>{PAY_NUMBER}</b>
            </p>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-white/70">Reference</span>
              <b className="rounded bg-white/15 px-2 py-0.5 text-xl tracking-wider">{t.momo_reference}</b>
              <button
                type="button"
                onClick={() => copy(String(t.momo_reference))}
                className="rounded-pill bg-white/15 px-3 py-1 text-xs font-bold"
              >
                {copied === t.momo_reference ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15">
              <div
                className={"h-full rounded-full transition-all duration-1000 " + (urgent ? "bg-amber-300" : "bg-white/80")}
                style={{ width: pct + "%" }}
              />
            </div>
            <p className="mt-1 text-[11px] text-white/65">Expires in {clock(left)} if not confirmed.</p>
          </div>
          </div>
        );
      })}

      {done.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-black uppercase tracking-wide text-ink/50">Recent requests</p>
          <div className="mt-1 divide-y divide-line/70 rounded-2xl ring-1 ring-line">
            {done.map((t: any) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <div>
                  <p className="font-bold">
                    {CEDI}
                    {Number(t.amount).toFixed(2)}
                  </p>
                  <p className="text-[11px] text-ink/50">
                    {t.momo_reference} |{" "}
                    {new Date(t.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                <span
                  className={
                    "rounded-pill px-3 py-1 text-xs font-bold " +
                    (t.status === "confirmed" ? "bg-green-100 text-leaf" : "bg-red-100 text-red-700")
                  }
                >
                  {t.status === "confirmed" ? "Loaded" : "Rejected"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// END OF FILE
