"use client";

// Instant MTN packages (BMI) from Brosoleen for orders queued too long at Justice:
// the admin's scale (bought size -> instant package), waiting time, daily limit and on/off switch.
import { useEffect, useState } from "react";

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/bmi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

const money = (n: any) => "GHS " + Number(n || 0).toFixed(2);
const STATE: Record<string, string> = {
  started: "working", sent: "sent", back: "refused, back at Justice", failed: "refused by both", review: "needs your check", not_cancelled: "Justice did not cancel",
};

export default function BmiCard() {
  const [d, setD] = useState<any>(null);
  const [rows, setRows] = useState<Record<string, { key: string; cost: string }>>({});
  const [minutes, setMinutes] = useState("60");
  const [limit, setLimit] = useState("200");
  const [sms, setSms] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [order, setOrder] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);

  function fill(r: any, keepForm: boolean) {
    setD(r);
    if (keepForm) return;
    const m: Record<string, { key: string; cost: string }> = {};
    (r.settings.scale || []).forEach((x: any) => (m[x.gb] = { key: x.net + ":" + x.send, cost: String(x.cost) }));
    setRows(m);
    setMinutes(String(r.settings.minutes));
    setLimit(String(r.settings.dayLimit));
    setSms(!!r.settings.customerSms);
    setDirty(false);
  }

  async function run(body: any, done: string) {
    setBusy(true);
    setMsg("");
    const r = await api(body);
    setBusy(false);
    if (r.error) return setMsg("Error: " + r.error);
    fill(r, dirty && body.action !== "save");
    setMsg(r.note || done);
  }

  useEffect(() => {
    void api({ action: "status" }).then((r) => (r.error ? setMsg("Error: " + r.error) : fill(r, false)));
  }, []);

  if (!d) return msg ? <p className="mt-3 text-sm text-red-700">{msg}</p> : null;
  const s = d.settings;
  const btn = "rounded-pill border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-50";
  const inp = "rounded-xl border border-line bg-white px-2 py-1.5 text-sm";
  const packs: any[] = d.packages || [];
  const nets = Array.from(new Set(packs.map((p) => p.name))) as string[];
  const saved = new Map<number, any>((s.scale || []).map((x: any) => [x.gb, x]));
  const ready = (d.waiting || []).filter((w: any) => w.minutes >= s.minutes && saved.has(w.gb));
  const readyCost = ready.reduce((a: number, w: any) => a + Number(saved.get(w.gb).cost), 0);

  function pick(gb: number, key: string) {
    const p = packs.find((x) => x.net + ":" + x.gb === key);
    setRows({ ...rows, [gb]: { key, cost: p ? String(p.price) : "" } });
    setDirty(true);
  }

  function save() {
    const scale = Object.entries(rows)
      .filter(([, r]) => r.key)
      .map(([gb, r]) => ({ gb: Number(gb), net: Number(r.key.split(":")[0]), send: Number(r.key.split(":")[1]), cost: Number(r.cost) }));
    if (scale.some((r) => !(r.cost > 0))) return setMsg("Error: Enter the cost for every package you chose.");
    void run({ action: "save", scale, minutes, dayLimit: limit, customerSms: sms }, "Saved.");
  }

  function toggle() {
    if (s.on) return void run({ action: "switch", on: false }, "Instant packages are off.");
    if (!window.confirm("Turn ON instant packages? MTN orders sent from now on that stay queued for " + s.minutes + " minutes are cancelled at Justice and bought from Brosoleen, up to " + money(s.dayLimit) + " a day.")) return;
    const old = ready.length > 0 && window.confirm(
      ready.length + " order(s) already waiting have a package in your table (about " + money(readyCost) + " at Brosoleen).\n\nOK = serve them too\nCancel = only new orders"
    );
    void run({ action: "switch", on: true, old }, "Instant packages are on.");
  }

  function one() {
    const no = order.trim().toUpperCase();
    if (!no) return setMsg("Error: Type an order number first.");
    if (window.confirm("Cancel " + no + " at Justice now and buy its instant package from Brosoleen? This spends your Brosoleen money.")) {
      void run({ action: "one", order: no }, "Done.");
    }
  }

  return (
    <div className="mt-3 rounded-2xl border border-line bg-white p-4">
      <p className="text-xs text-ink/50">Instant MTN packages for orders queued too long</p>
      <p className={"mt-1 text-xl font-semibold " + (s.on ? "text-leaf" : "text-red-600")}>Automatic: {s.on ? "ON" : "OFF"}</p>
      <p className="mt-1 text-sm text-ink">
        Spent today: {money(d.spent)} of {money(s.dayLimit)}. Brosoleen balance: {d.balance.ok ? money(d.balance.cedis) : "could not be read"}.
      </p>
      <p className="text-sm text-ink">
        Queued now: {(d.waiting || []).length}. Past {s.minutes} minutes with a package set: {ready.length}.
      </p>
      {s.note ? <p className="mt-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-900">{s.on ? "Waiting" : "Stopped"}: {s.note}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={btn} disabled={busy || (!s.on && dirty)} onClick={toggle}>{s.on ? "Turn off" : "Turn on"}</button>
        <button className={btn} disabled={busy} onClick={() => run({ action: "vendor", on: !s.vendor }, s.vendor ? "Vendors can no longer send BMI." : "Vendors can send BMI from My Orders.")}>
          Vendors can send BMI: {s.vendor ? "ON" : "OFF"}
        </button>
        <button className={btn} onClick={() => setOpen(!open)}>{open ? "Hide table" : "Set packages"}</button>
      </div>

      {open && (
        <div className="mt-4">
          <p className="text-sm text-ink">Choose what to send for each size. A size left on &quot;Keep waiting&quot; is never touched.</p>
          <div className="mt-2 space-y-2">
            {(d.sizes || []).map((v: any) => {
              const r = rows[v.gb] || { key: "", cost: "" };
              const gap = Math.round((v.price - Number(r.cost || 0)) * 100) / 100;
              return (
                <div key={v.gb} className="rounded-xl border border-line p-2">
                  <p className="text-sm font-semibold text-ink">{v.gb}GB bought (your price {money(v.price)})</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <select aria-label={"Instant package for " + v.gb + "GB"} className={inp + " min-w-0 max-w-full"} value={r.key} onChange={(e) => pick(v.gb, e.target.value)}>
                      <option value="">Keep waiting</option>
                      {r.key && !packs.some((p) => p.net + ":" + p.gb === r.key) && <option value={r.key}>{r.key.split(":")[1]}GB (saved)</option>}
                      {nets.map((n) => (
                        <optgroup key={n} label={n}>
                          {packs.filter((p) => p.name === n).map((p) => (
                            <option key={p.net + ":" + p.gb} value={p.net + ":" + p.gb}>{p.gb}GB - {money(p.price)}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {r.key && (
                      <label className="text-xs text-ink/60">
                        Cost{" "}
                        <input className={inp + " w-20"} inputMode="decimal" value={r.cost} onChange={(e) => { setRows({ ...rows, [v.gb]: { ...r, cost: e.target.value } }); setDirty(true); }} />
                      </label>
                    )}
                  </div>
                  {r.key && Number(r.cost) > 0 && (
                    <p className={"mt-1 text-xs font-semibold " + (gap < 0 ? "text-red-700" : "text-leaf")}>
                      {gap < 0 ? "You lose " + money(-gap) + " on each" : "You keep " + money(gap) + " on each"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink">
            <label>Wait (minutes) <input className={inp + " w-20"} inputMode="numeric" value={minutes} onChange={(e) => { setMinutes(e.target.value); setDirty(true); }} /></label>
            <label>Daily limit (GHS) <input className={inp + " w-24"} inputMode="decimal" value={limit} onChange={(e) => { setLimit(e.target.value); setDirty(true); }} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={sms} onChange={(e) => { setSms(e.target.checked); setDirty(true); }} /> SMS the customer what was sent (1 SMS each)</label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} disabled={busy} onClick={save}>Save</button>
            <button className={btn} disabled={busy} onClick={() => run({ action: "prices" }, "Brosoleen prices are up to date.")}>Get latest prices</button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input aria-label="Order number" className={inp} placeholder="MSP-ORD-000000" value={order} onChange={(e) => setOrder(e.target.value)} />
            <button className={btn} disabled={busy || dirty} onClick={one}>Serve this order now</button>
          </div>
          {dirty && <p className="mt-1 text-xs text-amber-800">Tap Save first. Your changes are not saved yet.</p>}
        </div>
      )}
      {msg && <p className={"mt-2 text-sm " + (msg.startsWith("Error") ? "text-red-700" : "text-ink")}>{msg}</p>}
      {(d.last || []).length > 0 && (
        <div className="mt-3 space-y-1 text-xs text-ink/70">
          {d.last.map((x: any) => (
            <p key={x.order_number}>
              {x.order_number}: {Number(x.from_gb)}GB to {Number(x.to_gb)}GB, {money(x.cost)}, {STATE[x.state] || x.state}{x.note ? " (" + x.note + ")" : ""}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// END OF FILE
