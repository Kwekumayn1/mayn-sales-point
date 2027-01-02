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
  started: "working", sent: "sent", back: "refused, back at Justice", failed: "refused by both", review: "needs your check", not_cancelled: "Justice did not cancel", part: "partly sent",
};

type Pack = { net: number; gb: number; price: number };
const MAX_PARTS = 4;
const sum = (list: Pack[], k: "gb" | "price") => Math.round(list.reduce((a, p) => a + p[k], 0) * 100) / 100;

// The most GB that fits within a price, using up to 4 packages (then the cheapest way, in the fewest packages)
function bestFit(packs: Pack[], price: number): Pack[] {
  let best: Pack[] = [];
  const walk = (from: number, got: Pack[]) => {
    const gb = sum(got, "gb");
    const was = sum(best, "gb");
    if (gb > was || (gb === was && sum(got, "price") + got.length / 1000 < sum(best, "price") + best.length / 1000)) best = got;
    if (got.length === MAX_PARTS) return;
    for (let i = from; i < packs.length; i++) if (sum(got, "price") + packs[i].price <= price + 0.001) walk(i, [...got, packs[i]]);
  };
  walk(0, []);
  return [...best].sort((a, b) => b.gb - a.gb);
}

export default function BmiCard() {
  const [d, setD] = useState<any>(null);
  const [rows, setRows] = useState<Record<string, Pack[]>>({});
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
    const m: Record<string, Pack[]> = {};
    (r.settings.scale || []).forEach((x: any) => (m[x.gb] = x.parts.map((p: any) => ({ net: p.net, gb: p.gb, price: p.cost }))));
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
  const packs: Pack[] = d.packages || [];
  const saved = new Map<number, any>((s.scale || []).map((x: any) => [x.gb, x]));
  const ready = (d.waiting || []).filter((w: any) => w.minutes >= s.minutes && saved.has(w.gb));
  const readyCost = ready.reduce((a: number, w: any) => a + Number(saved.get(w.gb).cost), 0);

  function put(next: Record<string, Pack[]>) {
    setRows({ ...rows, ...next });
    setDirty(true);
  }

  function save() {
    const scale = Object.entries(rows)
      .filter(([, list]) => list.length > 0)
      .map(([gb, list]) => ({ gb: Number(gb), parts: list.map((p) => ({ net: p.net, gb: p.gb, cost: p.price })) }));
    void run({ action: "save", scale, minutes, dayLimit: limit, customerSms: sms }, "Saved.");
  }

  function finish(x: any) {
    const unsure = (x.parts || []).some((p: any) => p.state === "unsure");
    const ask = unsure
      ? "One package is NOT SURE. Open Brosoleen and check whether it was sent to this number.\n\nOK = it was NOT sent there, buy it now\nCancel = stop"
      : "Buy only the missing part of " + x.order_number + " from Brosoleen now?";
    if (window.confirm(ask)) void run({ action: "finish", id: x.order_id, unsureToo: unsure }, "Done.");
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
          <p className="text-sm text-ink">
            Add one or more BMI packages for each size until they match the price. A size with no package keeps waiting.
          </p>
          <button
            className={btn + " mt-2"}
            disabled={busy || !packs.length}
            onClick={() => put(Object.fromEntries((d.sizes || []).map((v: any) => [v.gb, bestFit(packs, v.price)])))}
          >
            Fill all sizes for me
          </button>
          <div className="mt-2 space-y-2">
            {(d.sizes || []).map((v: any) => {
              const list = rows[v.gb] || [];
              const cost = sum(list, "price");
              const gap = Math.round((v.price - cost) * 100) / 100;
              return (
                <div key={v.gb} className="rounded-xl border border-line p-2">
                  <p className="text-sm font-semibold text-ink">{v.gb}GB bought (your price {money(v.price)})</p>
                  {list.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {list.map((p, i) => (
                        <button
                          key={i}
                          aria-label={"Remove " + p.gb + "GB"}
                          className="rounded-pill bg-indigo px-3 py-1.5 text-xs font-semibold text-white"
                          onClick={() => put({ [v.gb]: list.filter((_, n) => n !== i) })}
                        >
                          {p.gb}GB - {p.price.toFixed(2)} &times;
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {list.length < MAX_PARTS && (
                      <select
                        aria-label={"Add a package for " + v.gb + "GB"}
                        className={inp + " min-w-0 max-w-full"}
                        value=""
                        onChange={(e) => {
                          const p = packs.find((x) => x.net + ":" + x.gb === e.target.value);
                          if (p) put({ [v.gb]: [...list, p] });
                        }}
                      >
                        <option value="">{list.length ? "+ Add another" : "+ Add a package"}</option>
                        {packs.map((p) => (
                          <option key={p.net + ":" + p.gb} value={p.net + ":" + p.gb}>
                            {p.gb}GB - {money(p.price)}{p.price <= gap + 0.001 ? "" : " (over by " + (p.price - gap).toFixed(2) + ")"}
                          </option>
                        ))}
                      </select>
                    )}
                    <button className={btn} onClick={() => put({ [v.gb]: bestFit(packs, v.price) })}>Best fit</button>
                  </div>
                  <p className={"mt-2 text-xs font-semibold " + (!list.length ? "text-ink/60" : gap < 0 ? "text-red-700" : "text-leaf")}>
                    {!list.length
                      ? "Keeps waiting"
                      : "Customer gets " + sum(list, "gb") + "GB. Cost " + money(cost) + ". " + (gap < 0 ? "You lose " + money(-gap) : "You keep " + money(gap)) + " on each."}
                  </p>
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
              {x.state === "part" && (
                <button className={btn + " ml-2"} disabled={busy} onClick={() => finish(x)}>Send the missing part</button>
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// END OF FILE
