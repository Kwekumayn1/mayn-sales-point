"use client";

import { useEffect, useState } from "react";

// Admin refunds for queued MTN orders.
// When a vendor asks, the order is cancelled at Justice and every profit share on it is taken back
// from the vendors at once (shortfalls come off their pending withdrawals). Here the admin sends the
// money to the payer and taps Money sent. "Pending" only appears when that first step couldn't be
// confirmed: tap Refund to finish it.
const CEDI = "GH\u20B5";
const API = "/api/admin/refunds";

function when(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(t);
      return ok;
    } catch {
      return false;
    }
  }
}

function label(r: any): [string, string] {
  if (r.status === "pending") return ["Pending", "bg-amber-400 text-black"];
  if (r.status === "refunding") return ["Stopped midway", "bg-orange-600 text-white"];
  if (r.status === "sending") return ["Send the money", "bg-blue-700 text-white"];
  if (r.status === "refunded") return ["Refunded", "bg-green-700 text-white"];
  return ["Rejected", "bg-red-700 text-white"];
}

function Card(props: { r: any; onSaved: () => void }) {
  const r = props.r;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState("");
  const amount = CEDI + Number(r.amount).toFixed(2);
  const [lab, cls] = label(r);

  async function act(action: string, extra: any = {}) {
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id: r.id, ...extra }),
      });
      const j: any = await res.json().catch(() => ({}));
      setMsg({ ok: !!j.ok, text: String(j.message || "Something went wrong.") });
      props.onSaved();
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Try again." });
    }
    setBusy(false);
  }

  async function copy(num: string) {
    const ok = await copyText(num);
    setCopied(ok ? num : "");
    if (!ok) setMsg({ ok: false, text: "Could not copy. Press and hold the number to copy it." });
    setTimeout(() => setCopied(""), 2000);
  }

  function NumberRow(p: { title: string; num: string }) {
    return (
      <div className="mt-2">
        <p className="text-sm font-bold uppercase tracking-wide text-black/60">{p.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <span className="select-all text-2xl font-black tracking-wider text-black">{p.num}</span>
          <button
            onClick={() => void copy(p.num)}
            className={"rounded-full px-4 py-2 text-base font-extrabold text-white " + (copied === p.num ? "bg-green-700" : "bg-black")}
          >
            {copied === p.num ? "Copied \u2713" : "Copy number"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-black/15 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-black leading-tight text-black">{r.order_number}</p>
          <p className="mt-0.5 text-sm font-semibold text-black/70">
            {r.profiles?.full_name || "Vendor"} (ID {r.profiles?.vendor_id})
          </p>
          {r.orders?.created_at ? (
            <p className="text-sm font-bold text-black">Bought: {when(r.orders.created_at)}</p>
          ) : null}
          <p className="text-sm font-semibold text-black/70">Refund requested: {when(r.created_at)}</p>
        </div>
        <span className={"shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold " + cls}>{lab}</span>
      </div>

      <p className="mt-3 text-3xl font-black text-black">{amount}</p>
      <p className="mt-1 text-base font-bold text-black">
        {r.kind === "wallet" ? "Buy for Customer order: refunded to the vendor's purchase wallet." : "Refund to the number that paid."}
      </p>
      <p className="mt-1 text-base text-black">
        <span className="font-bold">Reason:</span> {r.reason}
      </p>
      {r.beneficiary ? <p className="text-sm font-semibold text-black/70">Bundle was for {r.beneficiary}</p> : null}

      {r.kind === "momo" && r.status !== "rejected" && (
        <div className="mt-2 rounded-xl bg-black/[0.04] p-3">
          {r.payer_number ? (
            <NumberRow title="Payer (send refund here)" num={r.payer_number} />
          ) : (
            <p className="text-base font-bold text-red-800">
              Payer number unknown. Open Order status, search {r.order_number} and tap Find payer.
            </p>
          )}
        </div>
      )}

      {r.debited_total != null && r.status !== "rejected" ? (
        <p className="mt-2 text-sm font-bold text-black/80">
          {CEDI}
          {Number(r.debited_total).toFixed(2)} in shares taken back from the vendors.
        </p>
      ) : null}
      {r.admin_note ? <p className="mt-2 text-base font-bold text-black">Note: {r.admin_note}</p> : null}

      {r.status === "pending" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Refund " + r.order_number + "?\n\nThis cancels the order at Justice and takes back every profit share paid on it from the vendors. " +
                    (r.kind === "wallet" ? "The money goes back to the vendor's purchase wallet." : "Then you send " + amount + " to the payer.")
                )
              )
                void act("process");
            }}
            className="rounded-xl bg-green-700 py-3 text-base font-extrabold text-white disabled:opacity-60"
          >
            {busy ? "Working..." : "Refund"}
          </button>
          <button
            disabled={busy}
            onClick={() => setRejecting(!rejecting)}
            className="rounded-xl border-2 border-red-700 bg-white py-3 text-base font-extrabold text-red-800"
          >
            Reject
          </button>
        </div>
      )}
      {rejecting && (r.status === "pending" || r.status === "sending") && (
        <div className="mt-3 space-y-2">
          <textarea
            rows={2}
            value={note}
            onChange={(e: any) => setNote(e.target.value)}
            placeholder="Reason (optional). Default: Refund cancelled because of P2P issues."
            className="w-full rounded-xl border-2 border-black/30 p-3 text-base text-black"
          />
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Reject this refund? Nothing else changes: shares already taken back stay taken and the order stays cancelled.")) void act("reject", { note });
            }}
            className="w-full rounded-xl bg-red-700 py-3 text-base font-extrabold text-white disabled:opacity-60"
          >
            Reject request
          </button>
        </div>
      )}
      {r.status === "refunding" && (
        <button
          disabled={busy}
          onClick={() => void act("resume")}
          className="mt-4 w-full rounded-xl bg-orange-600 py-3 text-base font-extrabold text-white disabled:opacity-60"
        >
          {busy ? "Checking..." : "Finish this refund"}
        </button>
      )}
      {r.status === "sending" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Have you sent " + amount + " to " + (r.payer_number || "the customer") + "?")) void act("sent");
            }}
            className="rounded-xl bg-blue-700 py-3 text-base font-extrabold text-white disabled:opacity-60"
          >
            Money sent
          </button>
          <button
            disabled={busy}
            onClick={() => setRejecting(!rejecting)}
            className="rounded-xl border-2 border-red-700 bg-white py-3 text-base font-extrabold text-red-800"
          >
            Reject
          </button>
        </div>
      )}
      {msg && (
        <p className={"mt-3 rounded-xl p-3 text-base font-bold " + (msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800")}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

export default function AdminRefundsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState("todo");
  const [paused, setPaused] = useState(false);
  const [pausing, setPausing] = useState(false);

  async function load() {
    try {
      const res = await fetch(API, { cache: "no-store" });
      const j: any = await res.json();
      if (!j.ok) setErr(String(j.message || "Could not load."));
      else {
        setRows(j.rows || []);
        setPaused(!!j.paused);
      }
    } catch (e) {
      setErr("Could not load. Check your connection.");
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function togglePause() {
    const next = !paused;
    if (!window.confirm(next ? "Pause refunds? Vendors won't be able to request refunds until you turn it back on." : "Open refunds again for vendors?")) return;
    setPausing(true);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pause", on: next }),
      });
      const j: any = await res.json().catch(() => ({}));
      if (j.ok) setPaused(next);
      else setErr(String(j.message || "Could not change it."));
    } catch (e) {
      setErr("Network problem. Try again.");
    }
    setPausing(false);
  }

  const todo = rows.filter((r: any) => ["pending", "refunding", "sending"].includes(r.status));
  const done = rows.filter((r: any) => r.status === "refunded");
  const rejected = rows.filter((r: any) => r.status === "rejected");
  const shown = tab === "done" ? done : tab === "rejected" ? rejected : todo;
  const tabs: [string, string, number][] = [
    ["todo", "To do", todo.length],
    ["done", "Refunded", done.length],
    ["rejected", "Rejected", rejected.length],
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-black">
      <p className="text-sm font-extrabold uppercase tracking-wide text-black/60">Admin</p>
      <h1 className="mt-1 text-3xl font-black">Refunds</h1>
      <p className="mt-2 rounded-xl bg-amber-100 p-3 text-base font-bold text-amber-950">
        When a vendor requests a refund, the order is cancelled at Justice and the vendors&apos; shares are taken back
        straight away (cutting their pending withdrawals if their wallets are short). You only send the money to the
        payer, then tap Money sent.
      </p>
      <p className="mt-2 text-sm font-semibold text-black/70">
        Pending means Justice couldn&apos;t be confirmed at that moment: tap Refund to finish it. Finished requests show
        for 3 days.
      </p>

      <div
        className={
          "mt-4 flex items-center justify-between gap-3 rounded-xl border-2 p-3 " +
          (paused ? "border-red-700 bg-red-50" : "border-green-700 bg-green-50")
        }
      >
        <p className={"text-base font-extrabold " + (paused ? "text-red-800" : "text-green-800")}>
          {paused ? "Refunds are PAUSED. Vendors can't request refunds." : "Refunds are open for vendors."}
        </p>
        <button
          disabled={pausing}
          onClick={() => void togglePause()}
          className={"shrink-0 rounded-full px-4 py-2 text-base font-extrabold text-white disabled:opacity-60 " + (paused ? "bg-green-700" : "bg-red-700")}
        >
          {paused ? "Open refunds" : "Pause refunds"}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {tabs.map((t: any) => (
          <button
            key={t[0]}
            onClick={() => setTab(t[0])}
            className={"rounded-xl py-3 text-base font-extrabold " + (tab === t[0] ? "bg-black text-white" : "border-2 border-black/25 bg-white")}
          >
            {t[1]} ({t[2]})
          </button>
        ))}
      </div>

      {err && <p className="mt-4 rounded-xl bg-red-50 p-3 text-base font-bold text-red-800">{err}</p>}
      {loading && <p className="mt-6 text-lg font-semibold">Loading...</p>}
      <div className="mt-5 space-y-4">
        {!loading && shown.length === 0 && (
          <p className="rounded-2xl border-2 border-dashed border-black/20 p-6 text-center text-lg font-bold text-black/70">
            {tab === "todo" ? "No refunds waiting." : "Nothing here."}
          </p>
        )}
        {shown.map((r: any) => (
          <Card key={r.id} r={r} onSaved={() => void load()} />
        ))}
      </div>
    </main>
  );
}

// END OF FILE
