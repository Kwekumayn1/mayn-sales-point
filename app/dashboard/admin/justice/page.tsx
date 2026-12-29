"use client";

import { useEffect, useState } from "react";
import TelecelCard from "./telecel-card";

const money = (n: number) => "GHS " + Number(n).toFixed(2);

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/justice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

function phoneOf(o: any) {
  const v = o && o.custom_field_values;
  if (v && typeof v === "object") {
    const k = Object.keys(v).find((x) => /benef|recipient|phone|number/i.test(x));
    if (k) return String(v[k]);
  }
  return "";
}

// Muviin accepted this order, so it already took the money for it
function muviinCharged(o: any): boolean {
  return o.supplier === "muviin" && !!o.supplier_order_id;
}

// Which supplier an order goes to: Instant Data and airtime -> Muviin, ATishare -> XpresPortal, MTN -> Justice
function supplierOf(o: any): string {
  if (o.supplier === "muviin") return "Muviin";
  if (o.supplier === "moolre") return "Moolre";
  if (o.supplier === "xpres") return "XpresPortal";
  if (o.supplier === "justice") return "Justice";
  if (o.supplier === "brosoleen") return "Brosoleen";
  const p = String(o.product_name || "");
  if (/instant data|^\s*airtime/i.test(p)) return "Muviin";
  if (!/big\s*time/i.test(p) && (/ishare|airtel/i.test(p) || /^\s*at\b/i.test(p))) return "XpresPortal";
  if (/telecel/i.test(p)) return "Brosoleen";
  return "Justice";
}

function chip(o: any) {
  const s = o.supplier_status;
  if (!s) return { text: "Paid, not sent", cls: "bg-amber-100 text-amber-800" };
  if (s === "sent") return { text: "Sent to " + supplierOf(o), cls: "bg-blue-100 text-blue-800" };
  if (s === "completed") return { text: "Delivered", cls: "bg-green-100 text-green-800" };
  if (s === "failed") return { text: "Failed", cls: "bg-red-100 text-red-800" };
  if (s === "review") return { text: "Needs your check", cls: "bg-red-100 text-red-800" };
  if (s === "replacing") return { text: "Vendor replacing number", cls: "bg-amber-100 text-amber-800" };
  if (s === "refunding") return { text: "Refund in progress", cls: "bg-amber-100 text-amber-800" };
  if (s === "cancelled") return { text: "Cancelled", cls: "bg-gray-100 text-gray-700" };
  return { text: s, cls: "bg-gray-100 text-gray-800" };
}

const CATS: [string, string][] = [
  ["all", "All products"],
  ["mtn", "MTN Data"],
  ["instant", "Instant Data"],
  ["airtime", "Airtime"],
  ["ishare", "AT iShare"],
  ["bigtime", "AT BigTime"],
  ["telecel", "Telecel Data"],
  ["other", "Other"],
];
const STATES: [string, string][] = [
  ["all", "All"],
  ["attention", "Needs attention"],
  ["sent", "At supplier / queued"],
  ["delivered", "Delivered"],
  ["replacing", "Replacing / refunding"],
  ["cancelled", "Cancelled"],
];
const SIZES = [30, 50, 100, 200, 400];
const catName = (k: string) => (CATS.find((c) => c[0] === k) || ["", "Other"])[1];

export default function JusticePage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState<string>("...");
  const [xBalance, setXBalance] = useState<string>("...");
  const [autoOn, setAutoOn] = useState(false);
  const [alertsOn, setAlertsOn] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [cat, setCat] = useState("all");
  const [state, setState] = useState("all");
  const [size, setSize] = useState(30);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("new");
  const [total, setTotal] = useState(0);
  const [cats, setCats] = useState<Record<string, number>>({});
  const [states, setStates] = useState<Record<string, number>>({});

  async function loadRows() {
    setLoading(true);
    const r = await api({ action: "list", cat, state, size, page, sort });
    if (r.error) setMsg("Error: " + r.error);
    setRows(r.rows || []);
    setTotal(Number(r.total) || 0);
    setCats(r.cats || {});
    setStates(r.states || {});
    setLoading(false);
  }

  // Reload the list whenever a filter or the page changes
  useEffect(() => {
    void loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, state, size, page, sort]);

  const pages = Math.max(1, Math.ceil(total / size));
  const sumOf = (m: Record<string, number>) => Object.values(m).reduce((a: number, b: number) => a + Number(b || 0), 0);
  function pick(set: (v: any) => void, v: any) {
    set(v);
    setPage(1);
  }

  async function loadBalance() {
    setBalance("...");
    const r = await api({ action: "balance" });
    setBalance(r.ok ? money(r.cedis) : "Error: " + (r.message || r.error || "unknown"));
    setXBalance("...");
    const x = await api({ action: "balance_xpres" });
    setXBalance(x.ok ? money(x.cedis) : "Error: " + (x.message || x.error || "unknown"));
  }

  useEffect(() => {
    void loadBalance();
    (async () => {
      const r = await api({ action: "setting_get" });
      setAutoOn(!!r.on);
      const a = await api({ action: "alerts_get" });
      setAlertsOn(!!a.on);
    })();
  }, []);

  async function run(label: string, body: any) {
    setBusy(label);
    setMsg("");
    const r = await api(body);
    setBusy("");
    if (r.error) setMsg("Error: " + r.error);
    else setMsg(label + " done: " + JSON.stringify(r));
    await loadRows();
    return r;
  }

  async function sendPaid() {
    if (!window.confirm("Send waiting paid orders now?")) return;
    setBusy("Send paid orders");
    setMsg("");
    const r = await api({ action: "sweep" });
    setBusy("");
    if (r.error) {
      setMsg("Error: " + r.error);
    } else {
      const lines = [
        "Sent: " + (r.sent || 0) + " | Re-sent after low balance: " + (r.retried || 0),
        (r.lowBalance || []).length
          ? "Low balance at " + r.lowBalance.join(", ") + ": top up; orders then go out within about a minute."
          : "",
        (r.unreachable || []).length
          ? r.unreachable.join(", ") + " unreachable: orders go out by themselves when it is back."
          : "",
        r.left ? r.left + " order(s) still waiting: tap again." : "",
        r.stuck ? r.stuck + " order(s) had stopped half-way and now need your check." : "",
        (r.check || []).length ? "Skipped for you to check:\n- " + r.check.join("\n- ") : "",
      ].filter(Boolean);
      setMsg(lines.join("\n"));
    }
    await loadRows();
  }

  async function toggleAuto() {
    const next = !autoOn;
    if (next && !window.confirm("Turn ON auto-send? Paid MTN orders will go to Justice and ATishare orders to XpresPortal automatically.")) return;
    const r = await api({ action: "setting_set", on: next });
    if (r.error) setMsg("Error: " + r.error);
    else setAutoOn(!!r.on);
  }

  async function toggleAlerts() {
    const next = !alertsOn;
    const ask = next
      ? "Turn ON vendor SMS alerts? Each vendor gets one SMS when a sale is delivered, and one when an MTN order is queued. Each SMS uses your SMS balance."
      : "Turn OFF vendor SMS alerts? Vendors will stop getting delivered and queued SMS.";
    if (!window.confirm(ask)) return;
    const r = await api({ action: "alerts_set", on: next });
    if (r.error) setMsg("Error: " + r.error);
    else setAlertsOn(!!r.on);
  }

  const btn = "rounded-pill border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-50";
  const btnMain = "rounded-pill bg-indigo px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="font-display text-2xl text-indigo">Supplier orders</h1>
      <p className="mt-1 text-sm text-ink/60">
        MTN data goes to Justice Data Shop. ATishare data goes to XpresPortal. Telecel data goes to Brosoleen.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-ink/50">Justice balance (MTN)</p>
          <p className="mt-1 text-xl font-semibold text-ink">{balance}</p>
          <button className={btn + " mt-2"} onClick={loadBalance}>
            Refresh balances
          </button>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-ink/50">XpresPortal balance (ATishare)</p>
          <p className="mt-1 text-xl font-semibold text-ink">{xBalance}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-ink/50">Auto-send after payment</p>
          <p className={"mt-1 text-xl font-semibold " + (autoOn ? "text-leaf" : "text-red-600")}>
            {autoOn ? "ON" : "OFF"}
          </p>
          <button className={btn + " mt-2"} onClick={toggleAuto}>
            {autoOn ? "Turn off" : "Turn on"}
          </button>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-ink/50">Vendor SMS alerts (delivered / queued)</p>
          <p className={"mt-1 text-xl font-semibold " + (alertsOn ? "text-leaf" : "text-red-600")}>
            {alertsOn ? "ON" : "OFF"}
          </p>
          <button className={btn + " mt-2"} onClick={toggleAlerts}>
            {alertsOn ? "Turn off" : "Turn on"}
          </button>
        </div>
      </div>

      <TelecelCard />

      <div className="mt-4 flex flex-wrap gap-2">
        <button className={btnMain} disabled={!!busy} onClick={sendPaid}>
          {busy === "Send paid orders" ? "Sending..." : "Send paid orders now"}
        </button>
        <button className={btnMain} disabled={!!busy} onClick={() => run("Refresh statuses", { action: "refresh" })}>
          {busy === "Refresh statuses" ? "Checking..." : "Refresh statuses"}
        </button>
      </div>
      <p className="mt-2 text-xs text-ink/50">
        Sends paid orders not sent yet, and re-sends ones that failed for low supplier balance or Justice being
        unreachable. With auto-send ON it also checks every minute. Wrong numbers and unclear answers are skipped for
        you to check. Each order is locked, so none goes out twice.
      </p>

      {msg && <p className="mt-3 whitespace-pre-line break-words rounded-xl bg-paper p-3 text-sm text-ink">{msg}</p>}

      <div className="sticky top-[60px] z-10 -mx-4 mt-5 md:top-0 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
        <div className="flex gap-2 overflow-x-auto whitespace-nowrap pb-1 md:flex-wrap">
          {STATES.map(([k, label]) => {
            const n = k === "all" ? sumOf(states) : Number(states[k] || 0);
            const on = state === k;
            const red = k === "attention" && n > 0;
            return (
              <button
                key={k}
                onClick={() => pick(setState, k)}
                className={
                  "shrink-0 rounded-pill border px-3 py-1.5 text-sm font-semibold " +
                  (on ? "border-indigo bg-indigo text-white" : red ? "border-red-300 bg-red-50 text-red-700" : "border-line bg-white text-ink")
                }
              >
                {label} ({n})
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 text-sm md:flex-wrap">
          <select className="rounded-xl border border-line bg-white px-2 py-1.5" value={cat} onChange={(e) => pick(setCat, e.target.value)}>
            {CATS.map(([k, label]) => (
              <option key={k} value={k}>
                {label} ({k === "all" ? sumOf(cats) : Number(cats[k] || 0)})
              </option>
            ))}
          </select>
          <select className="rounded-xl border border-line bg-white px-2 py-1.5" value={size} onChange={(e) => pick(setSize, Number(e.target.value))}>
            {SIZES.map((n) => (
              <option key={n} value={n}>
                {n} per page
              </option>
            ))}
          </select>
          <select className="rounded-xl border border-line bg-white px-2 py-1.5" value={page} onChange={(e) => setPage(Number(e.target.value))}>
            {Array.from({ length: pages }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {total === 0 ? "0" : i * size + 1 + "-" + Math.min(total, (i + 1) * size)} of {total}
              </option>
            ))}
          </select>
          <select className="rounded-xl border border-line bg-white px-2 py-1.5" value={sort} onChange={(e) => pick(setSort, e.target.value)}>
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
          </select>
          <button className={btn} disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
            Prev
          </button>
          <button className={btn} disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      </div>

      {loading && <p className="mt-6 text-sm text-ink/60">Loading...</p>}
      {!loading && rows.length === 0 && <p className="mt-6 text-sm text-ink/60">No orders match these filters.</p>}

      <div className="divide-y divide-line">
        {rows.map((o) => {
          const c = chip(o);
          return (
            <div key={o.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">
                    {o.order_number} <span className="font-normal text-ink/60">| {o.product_name} {o.variant_name}</span>
                  </p>
                  <span className="mt-0.5 inline-block rounded-full bg-indigo/10 px-2 py-0.5 text-[11px] font-semibold text-indigo">
                    {catName(o.cat)}
                  </span>
                  <p className="text-xs text-ink/60">
                    {phoneOf(o)} | {new Date(o.created_at).toLocaleString("en-GB", { timeZone: "Africa/Accra" })}
                  </p>
                </div>
                <span className={"rounded-full px-3 py-1 text-xs font-semibold " + c.cls}>{c.text}</span>
              </div>
              {o.supplier_message && (
                <p className="mt-1 text-xs text-ink/60">
                  {supplierOf(o)}: {o.supplier_message}
                </p>
              )}
              {o.supplier_status === "failed" && muviinCharged(o) && (
                <p className="mt-1 text-xs font-semibold text-amber-800">
                  Muviin accepted this order, then failed it. It cannot be sent again, because that would charge you twice. Ask
                  Muviin to return the money.
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {!o.supplier_status && (
                  <button className={btn} disabled={!!busy} onClick={() => run("Send now", { action: "send_one", id: o.id })}>
                    Send now
                  </button>
                )}
                {o.supplier_status === "sent" && (
                  <button className={btn} disabled={!!busy} onClick={() => run("Check now", { action: "refresh", id: o.id })}>
                    Check now
                  </button>
                )}
                {o.supplier_status === "failed" && !muviinCharged(o) && (
                  <button className={btn} disabled={!!busy} onClick={() => run("Retry", { action: "retry", id: o.id })}>
                    Retry
                  </button>
                )}
                {(o.supplier_status === "review" || o.supplier_status === "failed") && (
                  <button
                    className={btn}
                    disabled={!!busy}
                    onClick={() => {
                      if (window.confirm("Only tap this if " + supplierOf(o) + " shows this order as delivered. Continue?"))
                        void run("Mark delivered", { action: "mark_delivered", id: o.id });
                    }}
                  >
                    I checked: it was delivered
                  </button>
                )}
                {o.supplier_status === "review" && (
                  <button
                    className={btn}
                    disabled={!!busy}
                    onClick={() => {
                      if (window.confirm("Only tap this if " + supplierOf(o) + " has NO record of this order. Continue?"))
                        void run("Mark not sent", { action: "mark_not_sent", id: o.id });
                    }}
                  >
                    I checked: it was NOT sent
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}

// END OF FILE
