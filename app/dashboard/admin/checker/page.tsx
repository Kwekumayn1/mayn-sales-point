"use client";

import { useEffect, useState } from "react";

type Svc = {
  key: string;
  kind: string;
  label: string;
  price: string;
  vendor_profit: string;
  active: boolean;
};

const CED = "GH₵";

async function api(body: any) {
  const res = await fetch("/api/admin/checker", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || "Failed (" + res.status + ")");
  return j;
}

function badge(status: string) {
  if (status === "complete") return "bg-green-100 text-green-800";
  if (status === "failed") return "bg-red-100 text-red-700";
  if (status === "needs_input") return "bg-amber-100 text-amber-800";
  return "bg-paper text-ink/70";
}

export default function AdminCheckerPage() {
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [services, setServices] = useState<Svc[]>([]);
  const [costs, setCosts] = useState<Record<string, number | null>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [sms, setSms] = useState(false);
  const [ussd, setUssd] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setErr("");
    try {
      const j = await api({ action: "load" });
      setReady(!!j.ready);
      setServices(
        (j.services || []).map((s: any) => ({
          key: s.key,
          kind: s.kind,
          label: s.label,
          price: String(Number(s.price)),
          vendor_profit: String(Number(s.vendor_profit)),
          active: !!s.active,
        }))
      );
      setCosts(j.costs || {});
      setNotes(j.notes || {});
      setSms(!!(j.settings && j.settings.sms));
      setUssd(!j.settings || j.settings.ussd !== false);
      setOrders(j.orders || []);
    } catch (e: any) {
      setErr(e.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function edit(key: string, patch: Partial<Svc>) {
    setServices((list: Svc[]) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  async function save() {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      await api({ action: "save", services, settings: { sms, ussd } });
      setMsg("Saved.");
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }

  async function sync(reference?: string) {
    setBusy(true);
    setMsg("");
    setErr("");
    try {
      const j = reference ? await api({ action: "check", reference }) : await api({ action: "sync" });
      setMsg(reference ? "Checked " + reference + "." : "Checked " + (j.checked || 0) + " open order(s).");
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }

  if (loading) return <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-ink/60">Loading...</main>;

  const done = orders.filter((o) => o.status === "complete");
  const sales = done.reduce((a, o) => a + Number(o.price), 0);
  const profits = done.reduce((a, o) => a + Number(o.vendor_profit), 0);
  const input = "w-24 rounded-lg border border-line bg-white p-2 text-sm";

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">Results Checker</h1>
        <p className="mt-1 text-sm text-ink/60">
          Powered by CheckerPort. Set one customer price and one vendor profit per service. Every vendor sells at the
          same price; the vendor who sells gets the profit in their profit wallet. No sub-vendor sharing.
        </p>
      </div>

      {!ready && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          CHECKERPORT_API_KEY is not set in Vercel yet. Add it, then redeploy.
        </div>
      )}

      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="mb-3 font-bold">Prices</h2>
        <div className="flex flex-col divide-y divide-line">
          {services.map((s) => {
            const cost = costs[s.key];
            const left =
              cost === null || cost === undefined ? null : (Number(s.price) || 0) - cost - (Number(s.vendor_profit) || 0);
            return (
              <div key={s.key} className="flex flex-col gap-2 py-3">
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" checked={s.active} onChange={(e: any) => edit(s.key, { active: e.target.checked })} />
                  {s.label}
                </label>
                <div className="flex flex-wrap items-end gap-3 text-xs text-ink/60">
                  <label>
                    Customer price
                    <input
                      className={input + " block"}
                      inputMode="decimal"
                      value={s.price}
                      onChange={(e: any) => edit(s.key, { price: e.target.value })}
                    />
                  </label>
                  <label>
                    Vendor profit
                    <input
                      className={input + " block"}
                      inputMode="decimal"
                      value={s.vendor_profit}
                      onChange={(e: any) => edit(s.key, { vendor_profit: e.target.value })}
                    />
                  </label>
                  <div>
                    CheckerPort cost
                    <div className="py-2 text-sm font-semibold text-ink">
                      {cost === null || cost === undefined ? "unknown" : CED + " " + cost.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    You keep
                    <div className={`py-2 text-sm font-semibold ${left !== null && left < 0 ? "text-red-600" : "text-ink"}`}>
                      {left === null ? "-" : CED + " " + left.toFixed(2)}
                    </div>
                  </div>
                </div>
                {notes[s.key] && (
                  <p className="break-words text-xs text-amber-700">CheckerPort replied: {notes[s.key]}</p>
                )}
                {left !== null && left < 0 && s.active && (
                  <p className="text-xs text-red-600">Price is below cost + vendor profit. You would lose money.</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="font-bold">Settings</h2>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={ussd} onChange={(e: any) => setUssd(e.target.checked)} />
          <span>Show vouchers on USSD (menu option 4). Needs SMS below to be on, because USSD buyers get the voucher by SMS.</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={sms} onChange={(e: any) => setSms(e.target.checked)} />
          <span>
            Text the customer when done (voucher serial + PIN, or a link to the result). Uses your SMS units: about 1
            SMS per sale.
          </span>
        </label>
      </section>

      <button
        disabled={busy}
        onClick={save}
        className="rounded-pill bg-gold py-3 font-bold text-white shadow disabled:opacity-50"
      >
        {busy ? "Working..." : "Save prices and settings"}
      </button>
      {msg && <p className="text-sm text-green-700">{msg}</p>}
      {err && <p className="text-sm text-red-600">{err}</p>}

      <section className="rounded-2xl border border-line bg-white p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-bold">Recent sales</h2>
          <button disabled={busy} onClick={() => sync()} className="rounded-pill bg-paper px-3 py-1.5 text-xs font-semibold">
            Check open orders
          </button>
        </div>
        <p className="mb-3 text-xs text-ink/60">
          Last {orders.length}: {done.length} completed, {CED} {sales.toFixed(2)} sales, {CED} {profits.toFixed(2)} paid
          to vendors.
        </p>
        <div className="flex flex-col divide-y divide-line text-sm">
          {orders.length === 0 && <p className="py-4 text-center text-ink/60">No sales yet.</p>}
          {orders.map((o) => (
            <div key={o.reference} className="flex flex-col gap-1 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{o.reference}</span>
                <span className={`rounded-pill px-2 py-0.5 text-xs ${badge(o.status)}`}>{o.status}</span>
              </div>
              <div className="text-xs text-ink/60">
                {o.service_key} - {CED} {Number(o.price).toFixed(2)} - {o.phone}
                {o.index_number ? " - " + o.index_number : ""} - {o.channel} - {o.vendor_name}
              </div>
              <div className="text-xs text-ink/60">
                {new Date(o.created_at).toLocaleString()}
                {o.status === "complete" ? (o.profit_credited ? " - profit paid" : " - profit NOT paid yet") : ""}
                {o.sms_sent ? " - SMS sent" : ""}
                {o.message && o.status !== "complete" ? " - " + o.message : ""}
              </div>
              {(o.status === "pending" || o.status === "needs_input" || (o.status === "complete" && !o.profit_credited)) && (
                <button
                  disabled={busy}
                  onClick={() => sync(o.reference)}
                  className="self-start rounded-pill bg-paper px-3 py-1 text-xs font-semibold"
                >
                  Check now
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

// END OF FILE
    
