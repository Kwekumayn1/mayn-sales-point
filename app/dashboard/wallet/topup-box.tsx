"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const PAY_NUMBER = "0247205450";
const PAY_NAME = "JO FORD VENTURES";
const CEDI = "GH\u20B5";

export default function TopupBox(props: { topups: any[]; onChange: () => void }) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<any>(null);

  async function request(e: any) {
    e.preventDefault();
    setError("");
    setFresh(null);
    const value = Number(amount);
    if (Number.isNaN(value) || 0 >= value) {
      setError("Enter a valid amount.");
      return;
    }
    const supabase: any = createClient();
    setBusy(true);
    const { data, error: err } = await supabase.rpc("vendor_request_topup", {
      p_amount: value,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setFresh({ code: data, amount: value });
    setAmount("");
    props.onChange();
  }

  const pending = props.topups.filter((t: any) => t.status === "pending");

  const chip = (st: string) =>
    st === "confirmed"
      ? "bg-green-100 text-leaf"
      : st === "rejected"
      ? "bg-red-100 text-red-700"
      : "bg-amber-100 text-amber-800";

  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-line">
      <h2 className="text-lg font-black text-ink">Send to the admin by MoMo</h2>
      <ol className="mt-2 space-y-1 text-sm text-ink/70">
        <li>
          <b>1.</b> Enter the amount and tap <b>Get my reference</b>.
        </li>
        <li>
          <b>2.</b> Send exactly that amount to {PAY_NUMBER} ({PAY_NAME}) and type the reference.
        </li>
        <li>
          <b>3.</b> Your wallet is loaded as soon as the admin confirms it.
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

      {fresh && (
        <div className="msp-chrome mt-4 rounded-2xl p-4 text-sm text-white">
          <p className="text-xs font-bold uppercase tracking-wide text-red-200">Now send the money</p>
          <p className="mt-2">
            Amount: <b className="text-lg">{CEDI}{Number(fresh.amount).toFixed(2)}</b> (exactly this)
          </p>
          <p>
            To: <b className="text-lg">{PAY_NUMBER}</b> ({PAY_NAME})
          </p>
          <p>
            Reference: <b className="rounded bg-white/15 px-2 py-0.5 text-xl tracking-wider">{fresh.code}</b>
          </p>
          <p className="mt-2 text-xs text-white/70">Type the reference exactly as shown.</p>
        </div>
      )}

      {pending.length > 0 && !fresh && (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm ring-1 ring-amber-200">
          <p className="font-extrabold text-amber-900">Waiting for your payment</p>
          {pending.map((t: any) => (
            <p key={t.id} className="mt-1">
              Send <b>{CEDI}{Number(t.amount).toFixed(2)}</b> to <b>{PAY_NUMBER}</b> ({PAY_NAME}) with reference{" "}
              <b>{t.momo_reference}</b>
            </p>
          ))}
        </div>
      )}

      {props.topups.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-black uppercase tracking-wide text-ink/50">Your requests</p>
          <div className="mt-1 divide-y divide-line/70 rounded-2xl ring-1 ring-line">
            {props.topups.map((t: any) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <div>
                  <p className="font-bold">
                    {CEDI}
                    {Number(t.amount).toFixed(2)}
                  </p>
                  <p className="text-[11px] text-ink/50">{t.momo_reference}</p>
                </div>
                <span className={"rounded-pill px-3 py-1 text-xs font-bold " + chip(String(t.status))}>{t.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// END OF FILE
