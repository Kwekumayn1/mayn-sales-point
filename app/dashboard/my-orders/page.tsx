"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import QueuedActions from "./queued-actions";
import AudioGuides from "./audio-guides";
import { parseSizeGb } from "@/lib/suppliers/justice";
import { mtnNoticeFor, type MtnNotice } from "./mtn-notice";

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
  if (s === "refunding") return { text: "Refund in progress... refresh in a minute.", cls: "text-ink/60" };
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
  const done = r.supplier_status === "completed" || r.supplier_status === "failed" || r.supplier_status === "replacing" || r.supplier_status === "refunding";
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

export default function MyOrdersPage() {
  const [rows, setRows] = useState<any>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [refreshing, setRefreshing] = useState(false);
  const [notes, setNotes] = useState<Record<string, any>>({});
  const [guides, setGuides] = useState<any[]>([]); // audio the admin attached to queued orders
  const [bmi, setBmi] = useState<any>(null); // BMI sizes vendors may send now
  const [instant, setInstant] = useState<Record<string, any>>({}); // queued too long: served with an instant package
  const [replaced, setReplaced] = useState<Record<string, any>>({});
  const [needsCode, setNeedsCode] = useState<Record<string, boolean>>({});
  const [qinfo, setQinfo] = useState<Record<string, any>>({});
  const [mtnNotice, setMtnNotice] = useState<MtnNotice>(null);

  async function loadRows() {
    const supabase: any = createClient();
    const [{ data, error }, mn]: any = await Promise.all([
      supabase.rpc("my_orders", { p_limit: 300 }),
      supabase.rpc("mtn_delivery_notice"),
    ]);
    setMtnNotice(mn && !mn.error && mn.data ? mn.data : null);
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
      // When each order was queued, and any refund request on it
      const qi: any = await supabase.rpc("my_orders_queue_info", { p_ids: all });
      const qm: Record<string, any> = {};
      (qi && qi.data ? qi.data : []).forEach((x: any) => (qm[x.order_id] = x));
      setQinfo(qm);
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
      if (Object.values(map).some((n: any) => /QUEUE/i.test(String(n.supplier_message || "")))) {
        const [g, b]: any[] = await Promise.all([
          supabase.from("audio_guides").select("id, title, language, url").eq("active", true).order("sort_order").order("created_at"),
          fetch("/api/orders/bmi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "offer" }) })
            .then((x) => x.json())
            .catch(() => null),
        ]);
        setGuides((g && g.data) || []);
        setBmi(b && b.packs ? b : null);
      }
    } else setNotes({});
    // Orders served with an instant package of another size
    if (all.length) {
      const bi: any = await supabase.rpc("my_orders_bmi", { p_ids: all });
      const bm: Record<string, any> = {};
      (bi && bi.data ? bi.data : []).forEach((x: any) => (bm[x.order_id] = x));
      setInstant(bm);
    }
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
            {instant[r.order_id] ? (
              <div className="mt-1 text-xs font-semibold text-amber-800">
                Queued too long, so {Number(instant[r.order_id].to_gb)}GB instant data was sent in place of {Number(instant[r.order_id].from_gb)}GB.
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
                <AudioGuides guides={guides} />
                <QueuedActions
                  orderNumber={r.order_number}
                  needsCode={!!needsCode[r.order_id]}
                  queuedAt={(qinfo[r.order_id] && qinfo[r.order_id].queued_at) || r.supplier_sent_at || r.created_at}
                  refundStatus={qinfo[r.order_id] ? qinfo[r.order_id].refund_status : null}
                  refundNote={qinfo[r.order_id] ? qinfo[r.order_id].refund_note : null}
                  deliveredBefore={!!(qinfo[r.order_id] && qinfo[r.order_id].delivered_before)}
                  size={parseSizeGb(r.item) || 0}
                  bmi={bmi}
                  onDone={() => void syncAndReload()}
                />
              </div>
            ) : mtnNoticeFor(r, mtnNotice, false) ? (
              <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
                {mtnNoticeFor(r, mtnNotice, false)}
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
