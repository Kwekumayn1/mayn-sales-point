"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CEDI = "GH\u20B5";

export default function InstantBox(props: { onChange: () => void }) {
  const [cfg, setCfg] = useState<any>({ fee_percent: 2, moolre_percent: 1, moolre_min: 0.5, min: 5, max: 10000 });
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [list, setList] = useState<any[]>([]);

  async function loadList() {
    const supabase: any = createClient();
    const { data } = await supabase
      .from("online_topups")
      .select("id, reference, amount, total, status, created_at")
      .order("created_at", { ascending: false })
      .limit(10);
    setList(data || []);
  }

  async function check(reference: string): Promise<string> {
    try {
      const res = await fetch("/api/wallet/online-topup/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      const j: any = await res.json().catch(() => ({}));
      return String(j.status || "pending");
    } catch (e) {
      return "pending";
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/wallet/online-topup", { cache: "no-store" });
        const j: any = await r.json();
        if (j && typeof j.min === "number") setCfg(j);
      } catch (e) {
        // Keep the defaults.
      }
      await loadList();
      // Coming back from the payment page: confirm the payment, trying a few times.
      const ref = new URLSearchParams(window.location.search).get("topup");
      if (ref) {
        setNote("Checking your payment...");
        let st = "pending";
        for (let i = 0; i < 6 && st === "pending"; i++) {
          st = await check(ref);
          if (st === "pending") await new Promise((res) => setTimeout(res, 3000));
        }
        if (st === "credited") setNote("Payment received. Your wallet has been loaded.");
        else if (st === "mismatch") setNote("The amount paid did not match. Please contact the admin with reference " + ref + ".");
        else setNote("We have not seen the payment yet. If you paid, tap Check payment below in a minute.");
        await loadList();
        props.onChange();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = Number(amount);
  const valid = /^[0-9]+(\.[0-9]{1,2})?$/.test(amount.trim()) && value >= cfg.min && value <= cfg.max;
  const fee = valid
    ? Math.round((Math.max((value * cfg.moolre_percent) / 100, cfg.moolre_min) + (value * cfg.fee_percent) / 100) * 100) / 100
    : 0;
  const total = valid ? Math.round((value + fee) * 100) / 100 : 0;

  async function start(e: any) {
    e.preventDefault();
    setError("");
    setNote("");
    setBusy(true);
    try {
      const res = await fetch("/api/wallet/online-topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amount.trim() }),
      });
      const j: any = await res.json().catch(() => ({}));
      if (!res.ok || !j.authorizationUrl) {
        setError(j.error || "Could not start the payment.");
        setBusy(false);
        return;
      }
      window.location.href = j.authorizationUrl;
    } catch (err) {
      setError("Could not start the payment.");
      setBusy(false);
    }
  }

  async function recheck(ref: string) {
    setNote("Checking...");
    const st = await check(ref);
    setNote(st === "credited" ? "Payment received. Your wallet has been loaded." : "Not paid yet.");
    await loadList();
    props.onChange();
  }

  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-line">
      <h2 className="text-lg font-black text-ink">Load instantly with Mobile Money</h2>
      <p className="mt-1 text-sm text-ink/60">
        Enter an amount, approve the payment, and your wallet is loaded automatically. {CEDI}
        {cfg.min} to {CEDI}
        {cfg.max} each time.
      </p>
      <form onSubmit={start} className="mt-4">
        <label className="text-sm font-extrabold text-ink">Amount to load</label>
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
        <div className="mt-2 flex flex-wrap gap-2">
          {[20, 50, 100, 200, 500].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setAmount(String(v))}
              className="rounded-pill bg-paper px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-line"
            >
              {v}
            </button>
          ))}
        </div>

        {valid && (
          <div className="mt-3 space-y-1 rounded-2xl bg-paper p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-ink/70">Wallet receives</span>
              <b>
                {CEDI}
                {value.toFixed(2)}
              </b>
            </div>
            <div className="flex justify-between">
              <span className="text-ink/70">Service charge</span>
              <span>
                {CEDI}
                {fee.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between border-t border-line pt-1 text-base font-black">
              <span>You pay</span>
              <span>
                {CEDI}
                {total.toFixed(2)}
              </span>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !valid}
          className="mt-4 w-full rounded-pill bg-gold py-4 text-base font-extrabold text-white shadow disabled:opacity-50"
        >
          {busy ? "Please wait..." : valid ? "Pay " + CEDI + total.toFixed(2) + " with Mobile Money" : "Enter an amount"}
        </button>
      </form>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>}
      {note && <p className="mt-3 rounded-xl bg-green-50 px-3 py-2 text-sm font-bold text-leaf">{note}</p>}

      {list.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-black uppercase tracking-wide text-ink/50">Recent instant loads</p>
          <div className="mt-1 divide-y divide-line/70 rounded-2xl ring-1 ring-line">
            {list.map((t: any) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-bold">
                    {CEDI}
                    {Number(t.amount).toFixed(2)}
                  </p>
                  <p className="truncate text-[11px] text-ink/50">{t.reference}</p>
                </div>
                {t.status === "pending_payment" ? (
                  <button
                    onClick={() => recheck(t.reference)}
                    className="rounded-pill bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800"
                  >
                    Check payment
                  </button>
                ) : t.status === "credited" || t.status === "paid" ? (
                  <span className="rounded-pill bg-green-100 px-3 py-1 text-xs font-bold text-leaf">Loaded</span>
                ) : (
                  <span className="rounded-pill bg-gray-100 px-3 py-1 text-xs font-bold text-ink/60">
                    {String(t.status).replace(/_/g, " ")}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// END OF FILE
