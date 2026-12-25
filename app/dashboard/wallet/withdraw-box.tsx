
"use client";

import { useState } from "react";
import MtnOnlyNote from "../mtn-only-note";
import { createClient } from "@/lib/supabase/client";

const MOMO_NETWORKS = ["MTN Mobile Money", "Telecel Cash", "AirtelTigo Money"];
const CEDI = "GH\u20B5";

export default function WithdrawBox(props: { withdrawals: any[]; onChange: () => void; available?: number }) {
  const [wAmount, setWAmount] = useState("");
  const [wNetwork, setWNetwork] = useState(MOMO_NETWORKS[0]);
  const [wNumber, setWNumber] = useState("");
  const [wName, setWName] = useState("");
  const [wSubmitting, setWSubmitting] = useState(false);
  const [wError, setWError] = useState("");
  const [wMessage, setWMessage] = useState("");

  async function submit(e: any) {
    e.preventDefault();
    setWError("");
    setWMessage("");
    const amount = Number(wAmount);
    if (Number.isNaN(amount) || 0 >= amount) {
      setWError("Enter a valid amount.");
      return;
    }
    if (!wNumber.trim()) {
      setWError("Enter your Mobile Money number.");
      return;
    }
    setWSubmitting(true);
    const supabase: any = createClient();
    const { error } = await supabase.rpc("request_withdrawal", {
      p_amount: amount,
      p_momo_network: wNetwork,
      p_momo_number: wNumber.trim(),
      p_account_name: wName.trim() || null,
      p_note: null,
    });
    setWSubmitting(false);
    if (error) {
      setWError(error.message);
      return;
    }
    setWAmount("");
    setWNumber("");
    setWName("");
    setWMessage("Withdrawal requested. Funds are on hold until an admin processes it.");
    props.onChange();
  }

  const box = "mt-1 w-full rounded-xl border-2 border-line bg-white px-3 py-3 text-base font-bold outline-none focus:border-gold";
  const avail = Number(props.available || 0);
  const chip = (st: string) =>
    st === "paid"
      ? "bg-green-100 text-leaf"
      : st === "rejected" || st === "failed"
      ? "bg-red-100 text-red-700"
      : "bg-amber-100 text-amber-800";

  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-line">
      <h2 className="text-lg font-black text-ink">Withdraw profit to Mobile Money</h2>
      <p className="mt-1 text-sm text-ink/60">
        Available: <b className="text-leaf">{CEDI} {avail.toFixed(2)}</b>. The money is held until the admin pays it.
      </p>
      <div className="mt-3">
        <MtnOnlyNote />
      </div>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div>
          <label className="text-sm font-extrabold text-ink">Amount</label>
          <div className="mt-1 flex items-center rounded-2xl border-2 border-ink bg-white px-4 focus-within:border-gold">
            <span className="text-xl font-black text-ink/50">{CEDI}</span>
            <input
              required
              inputMode="decimal"
              placeholder="0.00"
              value={wAmount}
              onChange={(e: any) => setWAmount(e.target.value)}
              className="w-full bg-transparent px-2 py-3 text-2xl font-black text-ink outline-none placeholder:text-ink/30"
            />
            {avail > 0 && (
              <button
                type="button"
                onClick={() => setWAmount((Math.floor(avail * 100) / 100).toFixed(2))}
                className="shrink-0 rounded-pill bg-paper px-3 py-1 text-xs font-bold text-ink ring-1 ring-line"
              >
                All
              </button>
            )}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-sm font-extrabold text-ink">Network</label>
            <select value={wNetwork} onChange={(e: any) => setWNetwork(e.target.value)} className={box}>
              {MOMO_NETWORKS.map((n: string) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-sm font-extrabold text-ink">Mobile Money number</label>
            <input
              required
              inputMode="tel"
              placeholder="e.g. 0241234567"
              value={wNumber}
              onChange={(e: any) => setWNumber(e.target.value)}
              className={box}
            />
          </div>
        </div>
        <div>
          <label className="text-sm font-extrabold text-ink">Account name (optional)</label>
          <input value={wName} onChange={(e: any) => setWName(e.target.value)} className={box} />
        </div>
        {wError && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{wError}</p>}
        {wMessage && <p className="rounded-xl bg-green-50 px-3 py-2 text-sm font-bold text-leaf">{wMessage}</p>}
        <button
          type="submit"
          disabled={wSubmitting}
          className="w-full rounded-pill bg-leaf py-4 text-base font-extrabold text-white shadow disabled:opacity-60"
        >
          {wSubmitting ? "Requesting..." : "Request withdrawal"}
        </button>
      </form>

      {props.withdrawals.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-black uppercase tracking-wide text-ink/50">Your withdrawals</p>
          <div className="mt-1 divide-y divide-line/70 rounded-2xl ring-1 ring-line">
            {props.withdrawals.map((w: any) => (
              <div key={w.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-bold">
                    {CEDI}
                    {Number(w.amount).toFixed(2)}
                  </p>
                  <p className="truncate text-[11px] text-ink/50">
                    {w.momo_network} {w.momo_number} | {new Date(w.created_at).toLocaleDateString("en-GB")}
                  </p>
                  {(w.status === "rejected" || w.status === "failed") && w.admin_note ? (
                    <p className="text-xs font-bold text-red-700">Reason: {w.admin_note}</p>
                  ) : null}
                </div>
                <span className={"shrink-0 rounded-pill px-3 py-1 text-xs font-bold " + chip(String(w.status))}>
                  {w.status === "requested" ? "requested" : String(w.status).replace(/_/g, " ")}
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
