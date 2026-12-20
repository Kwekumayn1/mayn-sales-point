"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function label(s: string): string {
  if (s === "paid") return "Paid successfully";
  if (s === "processed") return "Processed";
  if (s === "delivered") return "Delivered";
  if (s === "pending_payment") return "Awaiting payment";
  if (s === "completed") return "Completed";
  if (s === "cancelled") return "Cancelled";
  if (s === "refunded") return "Refunded";
  if (s === "failed") return "Failed";
  return s;
}

function badge(s: string): string {
  if (s === "delivered" || s === "completed") return "bg-green-100 text-green-800";
  if (s === "processed") return "bg-blue-100 text-blue-800";
  if (s === "paid") return "bg-emerald-100 text-emerald-800";
  if (s === "pending_payment") return "bg-yellow-100 text-yellow-800";
  return "bg-gray-100 text-gray-700";
}

function delivery(r: any): any {
  const s = String(r.supplier_status || "");
  if (!s) return null;
  if (s === "sending") return { text: "Sending to the network...", cls: "text-ink/60" };
  if (s === "replacing") return { text: "Replacing the number... refresh in a minute.", cls: "text-ink/60" };
  if (s === "sent") return { text: "Sent. Waiting for the network to confirm.", cls: "text-blue-700" };
  if (s === "completed") return { text: "Network confirmed delivery.", cls: "text-green-700" };
  if (s === "failed") return { text: "Delivery failed. The admin is looking into it.", cls: "text-red-700" };
  if (s === "review") return { text: "Needs a check by the admin.", cls: "text-amber-700" };
  return null;
}

// Justice says "QUEUED" while MTN verifies a number that is new to MTN UP2U
function isQueuedMtn(r: any, notes: Record<string, any>): boolean {
  const n = notes[r.order_id];
  if (!n) return false;
  const msg = String(n.supplier_message || "").toUpperCase();
  const supplier = String(n.supplier || "justice").toLowerCase();
  const done = r.supplier_status === "completed" || r.supplier_status === "failed" || r.supplier_status === "replacing";
  return !done && supplier !== "xpres" && msg.indexOf("QUEUE") !== -1 && /mtn/i.test(String(r.product || ""));
}

function when(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      timeZone: "Africa/Accra",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (e) {
    return String(iso);
  }
}

// Queued MTN order: the vendor can give a new MTN number instead of waiting.
// The queued order is cancelled at the network and the same order is resent.
function ReplaceBox(props: { orderNumber: string; needsCode: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeOk, setCodeOk] = useState(false);
  const unlocked = !props.needsCode || codeOk;
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function post(body: any) {
    const res = await fetch("/api/orders/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_number: props.orderNumber, ...body }),
    });
    return res.json().catch(() => ({}));
  }

  async function unlock() {
    setMsg(null);
    if (code.replace(/\D/g, "").length !== 6) return setMsg({ ok: false, text: "Enter the 6-digit code from the customer's payment SMS." });
    setBusy(true);
    try {
      const j: any = await post({ action: "check_code", code });
      if (j.ok) setCodeOk(true);
      else setMsg({ ok: false, text: String(j.message || "Wrong code.") });
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    }
    setBusy(false);
  }

  async function go() {
    setMsg(null);
    const da = a.replace(/\D/g, "");
    if (da.length !== 10) return setMsg({ ok: false, text: "Enter the new 10-digit MTN number, e.g. 0241234567." });
    if (da !== b.replace(/\D/g, "")) return setMsg({ ok: false, text: "The two numbers do not match. Please re-enter them." });
    if (!window.confirm("Replace this order's number with " + da + "? The queued order will be cancelled and resent to " + da + ".")) return;
    setBusy(true);
    try {
      const j: any = await post({ phone: a, phone2: b, code });
      setMsg({ ok: !!j.ok, text: String(j.message || "Something went wrong. Please try again.") });
      if (j.ok) {
        setA("");
        setB("");
        props.onDone();
      }
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-2 rounded-pill bg-amber-500 px-4 py-2 text-xs font-extrabold text-white"
      >
        Replace number
      </button>
    );
  }
  if (!unlocked) {
    return (
      <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-ink">
        <p className="text-xs font-bold">Customer&apos;s code</p>
        <p className="text-xs text-ink/70">
          Ask the customer for the 6-digit code in their payment SMS. It is only sent to the customer.
        </p>
        <input
          inputMode="numeric"
          maxLength={6}
          value={code}
          onChange={(e: any) => setCode(e.target.value)}
          placeholder="6-digit code"
          className="w-full rounded-lg border border-line p-2 text-base tracking-widest"
        />
        {msg && <p className="text-xs font-semibold text-red-700">{msg.text}</p>}
        <div className="flex gap-2">
          <button
            onClick={() => void unlock()}
            disabled={busy}
            className="rounded-pill bg-amber-500 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60"
          >
            {busy ? "Checking..." : "Continue"}
          </button>
          <button onClick={() => setOpen(false)} disabled={busy} className="rounded-pill border border-line px-4 py-2 text-xs">
            Close
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-ink">
      <p className="text-xs font-bold">New MTN number for this order</p>
      <input
        inputMode="numeric"
        value={a}
        onChange={(e: any) => setA(e.target.value)}
        placeholder="New MTN number"
        className="w-full rounded-lg border border-line p-2 text-base"
      />
      <input
        inputMode="numeric"
        value={b}
        onChange={(e: any) => setB(e.target.value)}
        placeholder="Enter the number again"
        className="w-full rounded-lg border border-line p-2 text-base"
      />
      {msg && <p className={"text-xs font-semibold " + (msg.ok ? "text-green-700" : "text-red-700")}>{msg.text}</p>}
      <div className="flex gap-2">
        <button
          onClick={() => void go()}
          disabled={busy}
          className="rounded-pill bg-amber-500 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60"
        >
          {busy ? "Replacing..." : "Replace now"}
        </button>
        <button onClick={() => setOpen(false)} disabled={busy} className="rounded-pill border border-line px-4 py-2 text-xs">
          Close
        </button>
      </div>
    </div>
  );
}

export default function MyOrdersPage() {
  const [rows, setRows] = useState<any>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [refreshing, setRefreshing] = useState(false);
  const [notes, setNotes] = useState<Record<string, any>>({});
  const [replaced, setReplaced] = useState<Record<string, any>>({});
  const [needsCode, setNeedsCode] = useState<Record<string, boolean>>({});

  async function loadRows() {
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("my_orders", { p_limit: 300 });
    setLoading(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setRows(data || []);
    // Orders whose number was replaced (shown as "Number replaced", never "Cancelled")
    const all = (data || []).map((r: any) => r.order_id);
    if (all.length) {
      const rr: any = await supabase.rpc("my_order_replacements", { p_ids: all });
      const m: Record<string, any> = {};
      (rr && rr.data ? rr.data : []).forEach((x: any) => (m[x.order_id] = x));
      setReplaced(m);
      const nc: any = await supabase.rpc("my_orders_needing_code", { p_ids: all });
      const k: Record<string, boolean> = {};
      (nc && nc.data ? nc.data : []).forEach((x: any) => (k[x.order_id] = true));
      setNeedsCode(k);
    }
    // Supplier status words (e.g. QUEUED) for orders still on their way
    const ids = (data || [])
      .filter((r: any) => r.supplier_status && r.supplier_status !== "completed")
      .map((r: any) => r.order_id);
    if (ids.length) {
      const res: any = await supabase.rpc("my_orders_supplier_notes", { p_ids: ids });
      const map: Record<string, any> = {};
      (res && res.data ? res.data : []).forEach((n: any) => (map[n.order_id] = n));
      setNotes(map);
    } else setNotes({});
  }

  async function syncAndReload() {
    setRefreshing(true);
    try {
      await fetch("/api/orders/sync", { method: "POST" });
    } catch (e) {
      // Show what we already have.
    }
    await loadRows();
    setRefreshing(false);
  }

  useEffect(() => {
    void loadRows().then(() => syncAndReload());
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void syncAndReload();
    }, 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = search.trim().toLowerCase();
  const queuedCount = rows.filter((r: any) => isQueuedMtn(r, notes)).length;
  const shown = rows.filter((r: any) => {
    if (filter === "queued") {
      if (!isQueuedMtn(r, notes)) return false;
    } else if (filter !== "all" && r.status !== filter) return false;
    if (!q) return true;
    const hay = [r.order_number, r.phone, r.product, r.item, r.customer]
      .map((x: any) => String(x || "").toLowerCase())
      .join(" ");
    return hay.includes(q);
  });
  const tabs = [
    ["all", "All"],
    ["paid", "Paid"],
    ["processed", "Processed"],
    ["delivered", "Delivered"],
    ["pending_payment", "Awaiting payment"],
  ];
  if (queuedCount > 0) tabs.splice(1, 0, ["queued", "MTN verification (" + queuedCount + ")"]);

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <h1 className="text-2xl text-indigo">My Orders</h1>
      <p className="mt-1 text-sm text-ink/60">
        Orders placed through your account. Delivery updates come from the network and refresh by themselves.
      </p>
      <button
        onClick={() => void syncAndReload()}
        disabled={refreshing}
        className="mt-2 rounded-pill border border-line bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
      >
        {refreshing ? "Checking..." : "Refresh now"}
      </button>

      <input
        value={search}
        onChange={(e: any) => setSearch(e.target.value)}
        placeholder="Search order number, phone or product"
        className="mt-4 w-full rounded-xl border border-line bg-white p-3 text-base"
      />

      <div className="mt-3 flex flex-wrap gap-2">
        {tabs.map((t: any) => (
          <button
            key={t[0]}
            onClick={() => setFilter(t[0])}
            className={
              filter === t[0]
                ? "rounded-pill bg-indigo px-3 py-1.5 text-xs font-bold text-white"
                : "rounded-pill border border-line bg-white px-3 py-1.5 text-xs"
            }
          >
            {t[1]}
          </button>
        ))}
      </div>

      {queuedCount > 0 && filter !== "queued" && (
        <button
          onClick={() => setFilter("queued")}
          className="mt-3 w-full rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-left text-sm font-semibold text-amber-900"
        >
          {queuedCount} order(s) waiting for MTN number verification. Tap to see them.
        </button>
      )}

      {err && <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {loading && <p className="mt-6 text-sm text-ink/60">Loading...</p>}

      <div className="mt-4 space-y-3">
        {shown.map((r: any) => (
          <div key={r.order_id} className="rounded-xl border border-line bg-white p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold">
                  {r.product}
                  {r.item ? " - " + r.item : ""}
                </div>
                <div className="mt-0.5 text-xs text-ink/60">
                  {r.order_number} &middot; {when(r.created_at)}
                </div>
              </div>
              <span className={"shrink-0 rounded-pill px-3 py-1 text-xs font-semibold " + badge(r.status)}>
                {label(r.status)}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 text-sm">
              {r.phone ? <span>To: {r.phone}</span> : null}
              <span>GH&#8373; {Number(r.price).toFixed(2)}</span>
            </div>
            {replaced[r.order_id] ? (
              <div className="mt-1 text-xs font-semibold text-amber-800">
                Number replaced: {replaced[r.order_id].old_phone} &rarr; {replaced[r.order_id].new_phone}
              </div>
            ) : null}
            {isQueuedMtn(r, notes) ? (
              <div className="mt-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="text-sm font-extrabold">Queued: MTN number verification</div>
                <p className="mt-1">
                  This number is being verified to be added as a new MTN UP2U customer. After verification the data
                  will be sent, and future purchases to this number are usually delivered faster.
                </p>
                <p className="mt-1 font-semibold">
                  Please ask your customer to be patient during the verification period, or speak to the admin about
                  this order.
                </p>
                <p className="mt-1 font-semibold">
                  Customer can&apos;t wait? You can replace the number with another MTN number. The queued order is
                  cancelled and the same order is resent to the new number.
                </p>
                <ReplaceBox
                  orderNumber={r.order_number}
                  needsCode={!!needsCode[r.order_id]}
                  onDone={() => void syncAndReload()}
                />
              </div>
            ) : delivery(r) && (
              <div className={"mt-1 text-xs font-medium " + delivery(r).cls}>
                Delivery: {delivery(r).text}
                {r.supplier_sent_at ? " (sent " + when(r.supplier_sent_at) + ")" : ""}
              </div>
            )}
          </div>
        ))}
        {!loading && shown.length === 0 && !err && (
          <p className="py-8 text-center text-sm text-ink/50">No orders found.</p>
        )}
      </div>
    </main>
  );
}

// END OF FILE
