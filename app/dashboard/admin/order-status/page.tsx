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

// 0XXXXXXXXX when the text looks like a Ghana number, "" otherwise
function localNumber(raw: any): string {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.indexOf("233") === 0 && d.length === 12) return "0" + d.slice(3);
  if (d.length === 10 && d.charAt(0) === "0") return d;
  if (d.length === 9) return "0" + d;
  return "";
}

function sourceLabel(s: string): string {
  if (s === "ussd") return "USSD";
  if (s === "wallet") return "Vendor wallet";
  return "Mobile Money";
}

// How the order was paid, shown as a small tag on each order
function channelTag(source: string): { text: string; cls: string } | null {
  if (source === "wallet") return { text: "Wallet purchase", cls: "bg-purple-100 text-purple-800" };
  if (source === "ussd") return { text: "USSD MoMo", cls: "bg-sky-100 text-sky-800" };
  if (source) return { text: "Website MoMo", cls: "bg-orange-100 text-orange-800" };
  return null;
}

const API = "/api/admin/order-payers";

export default function AdminOrderStatusPage() {
  const [rows, setRows] = useState<any>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [payers, setPayers] = useState<any>({});
  const [looking, setLooking] = useState("");
  const [lookupErr, setLookupErr] = useState<any>({});
  const [copied, setCopied] = useState("");
  // Search goes to the server and covers ALL orders, not only the newest 400 loaded below
  const [found, setFound] = useState<any[] | null>(null);
  // Resend the customer's private code SMS (to the payer only)
  const [codeBusy, setCodeBusy] = useState("");
  const [codeMsg, setCodeMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  async function resendCode(orderNumber: string, payerNumber: string) {
    if (!window.confirm("Send the private code for " + orderNumber + " by SMS to " + payerNumber + " (the number that paid)?")) return;
    setCodeBusy(orderNumber);
    try {
      const res = await fetch("/api/admin/order-code-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_number: orderNumber }),
      });
      const j: any = await res.json().catch(() => ({}));
      setCodeMsg((m: any) => ({ ...m, [orderNumber]: { ok: !!j.ok, text: String(j.message || "Something went wrong.") } }));
    } catch (e) {
      setCodeMsg((m: any) => ({ ...m, [orderNumber]: { ok: false, text: "Network problem. Try again." } }));
    }
    setCodeBusy("");
  }
  const [searching, setSearching] = useState(false);

  async function loadPayers(list: any[]) {
    const nums: string[] = list
      .map((r: any) => String(r.order_number || ""))
      .filter((x: string) => x.length > 0);
    const found: any = {};
    for (let i = 0; i < nums.length; i += 250) {
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orders: nums.slice(i, i + 250) }),
        });
        const json: any = await res.json().catch(() => null);
        if (json && json.ok && json.payers) {
          Object.assign(found, json.payers);
        }
      } catch (e) {
        // payer numbers are optional, the page still works without them
      }
    }
    setPayers((prev: any) => ({ ...prev, ...found }));
  }

  async function load() {
    const supabase: any = createClient();
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_all_orders", {
      p_status: null,
      p_limit: 400,
    });
    setLoading(false);
    if (error) {
      setErr(error.message);
      return;
    }
    const list = data || [];
    setRows(list);
    void loadPayers(list);
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const term = search.trim();
    if (term.length < 3) {
      setFound(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let stop = false;
    const t = setTimeout(async () => {
      const supabase: any = createClient();
      const { data, error } = await supabase.rpc("admin_search_orders", { p_q: term, p_limit: 200 });
      if (stop) return;
      setSearching(false);
      if (error) {
        setErr(error.message);
        return;
      }
      const list = data || [];
      setFound(list);
      void loadPayers(list);
    }, 450);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [search]);

  const processedCount = rows.filter((r: any) => r.status === "processed").length;

  async function markDelivered() {
    if (processedCount === 0) return;
    const ask =
      "Mark all " + processedCount + " processed orders as delivered? Vendors will see them as Delivered.";
    if (!window.confirm(ask)) return;
    const supabase: any = createClient();
    setBusy(true);
    setErr("");
    setMsg("");
    const { data, error } = await supabase.rpc("admin_mark_processed_delivered");
    setBusy(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setMsg(String(data) + " orders marked as delivered.");
    load();
  }

  async function findPayer(orderNumber: string) {
    setLooking(orderNumber);
    setLookupErr((prev: any) => ({ ...prev, [orderNumber]: "" }));
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lookup", orderNumber: orderNumber }),
      });
      const json: any = await res.json().catch(() => null);
      if (json && json.ok && json.number) {
        setPayers((prev: any) => ({
          ...prev,
          [orderNumber]: { number: json.number, source: json.source || "moolre", name: json.name, vid: json.vid },
        }));
      } else {
        setLookupErr((prev: any) => ({
          ...prev,
          [orderNumber]: (json && json.error) || "Could not find the payer.",
        }));
      }
    } catch (e) {
      setLookupErr((prev: any) => ({
        ...prev,
        [orderNumber]: "Network problem. Try again.",
      }));
    }
    setLooking("");
  }

  async function copyNumber(orderNumber: string, number: string) {
    try {
      await navigator.clipboard.writeText(number);
      setCopied(orderNumber);
      setTimeout(() => setCopied(""), 1800);
    } catch (e) {
      window.prompt("Copy this number:", number);
    }
  }

  const q = search.trim().toLowerCase();
  // 3+ letters: results from all orders (server). Shorter: filter the newest 400 on the page.
  const base: any[] = found && q.length >= 3 ? found : rows;
  const shown = base.filter((r: any) => {
    const payer = payers[String(r.order_number)];
    if (filter === "wallet") {
      if (!payer || payer.source !== "wallet") return false;
    } else if (filter !== "all" && r.status !== filter) return false;
    if (!q || (found && q.length >= 3)) return true;
    const hay = [
      r.order_number,
      r.phone,
      r.product,
      r.item,
      r.vendor,
      payer ? payer.number : "",
      payer && payer.source === "wallet" ? "wallet " + (payer.name || "") + " id " + (payer.vid || "") : "",
    ]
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
    ["wallet", "Wallet purchases"],
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
      <h1 className="text-2xl text-indigo">Order status</h1>
      <p className="mt-1 text-sm text-ink/60">
        New paid orders show as Paid successfully. Exported orders become Processed.
        Use the button to turn all processed orders into Delivered.
      </p>
      <p className="mt-1 text-xs text-ink/50">
        Each order shows the number that paid, so a refund goes to the right person. Payer numbers are saved
        automatically for new payments. For older orders, tap Find payer.
      </p>

      <div className="mt-4 rounded-xl border border-line bg-white p-4">
        <div className="text-sm">
          Processed orders waiting: <b>{processedCount}</b>
        </div>
        <button
          disabled={busy || processedCount === 0}
          onClick={markDelivered}
          className="mt-3 rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          Mark all processed as delivered
        </button>
      </div>

      {err && <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {msg && <div className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">{msg}</div>}

      <input
        value={search}
        onChange={(e: any) => setSearch(e.target.value)}
        placeholder="Search order number, phone, payer, product or vendor"
        className="mt-4 w-full rounded-xl border border-line bg-white p-3 text-base"
      />
      <p className="mt-1 text-xs text-ink/60">
        {searching
          ? "Searching all orders..."
          : found && q.length >= 3
          ? "Showing matches from all orders (" + found.length + (found.length >= 200 ? "+, type more to narrow" : "") + ")."
          : "Showing the newest 400 orders. Type 3 or more characters to search all orders."}
      </p>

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

      {loading && <p className="mt-6 text-sm text-ink/60">Loading...</p>}

      <div className="mt-4 space-y-3">
        {shown.map((r: any) => {
          const on = String(r.order_number);
          const payer = payers[on];
          const payerNumber = payer ? String(payer.number) : "";
          const beneficiary = localNumber(r.phone);
          const differs = payerNumber !== "" && beneficiary !== "" && beneficiary !== payerNumber;
          const notPaidYet = r.status === "pending_payment";
          const isWallet = !!payer && payer.source === "wallet";
          const tag = channelTag(payer ? String(payer.source || "") : "");
          return (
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
                  {tag && (
                    <span className={"mt-1 inline-block rounded-pill px-2 py-0.5 text-[11px] font-bold " + tag.cls}>
                      {tag.text}
                    </span>
                  )}
                </div>
                <span className={"shrink-0 rounded-pill px-3 py-1 text-xs font-semibold " + badge(r.status)}>
                  {label(r.status)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 text-sm">
                {r.phone ? <span>To: {r.phone}</span> : null}
                <span>GH&#8373; {Number(r.price).toFixed(2)}</span>
                {r.vendor ? <span>Vendor: {r.vendor}</span> : null}
              </div>

              {/* Who paid */}
              <div className="mt-2 rounded-lg bg-paper px-3 py-2 text-sm">
                {isWallet ? (
                  <div>
                    <div>
                      Paid from wallet: <b>{payer.name || "Vendor"}</b>
                      {payer.vid ? " (ID " + payer.vid + ")" : ""}
                      {payerNumber ? " | " + payerNumber : ""}
                    </div>
                    <p className="mt-1 text-xs text-purple-800">
                      Bought with the vendor&apos;s purchase wallet (Buy for Customer). No MoMo payment: a refund goes
                      back to the vendor&apos;s wallet.
                    </p>
                  </div>
                ) : payerNumber ? (
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        Paid by: <b>{payerNumber}</b>
                      </span>
                      <span className="text-xs text-ink/50">({sourceLabel(String(payer.source))})</span>
                      <button
                        onClick={() => copyNumber(on, payerNumber)}
                        className="rounded-pill border border-line bg-white px-3 py-1 text-xs font-semibold"
                      >
                        {copied === on ? "Copied" : "Copy"}
                      </button>
                      <button
                        onClick={() => void resendCode(on, payerNumber)}
                        disabled={codeBusy !== ""}
                        className="rounded-pill bg-ink px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {codeBusy === on ? "Sending..." : "Resend code SMS"}
                      </button>
                    </div>
                    {codeMsg[on] && (
                      <p className={"mt-1 text-xs font-semibold " + (codeMsg[on].ok ? "text-green-700" : "text-red-700")}>
                        {codeMsg[on].text}
                      </p>
                    )}
                    {differs && (
                      <p className="mt-1 text-xs text-amber-800">
                        This is not the number receiving the data ({beneficiary}). Refund the payer.
                      </p>
                    )}
                  </div>
                ) : notPaidYet ? (
                  <span className="text-xs text-ink/50">Not paid yet, so there is no payer.</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-ink/60">Payer number not saved.</span>
                    <button
                      onClick={() => findPayer(on)}
                      disabled={looking !== ""}
                      className="rounded-pill bg-indigo px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {looking === on ? "Looking..." : "Find payer"}
                    </button>
                    {lookupErr[on] ? (
                      <span className="w-full text-xs text-red-700">{lookupErr[on]}</span>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {!loading && shown.length === 0 && (
          <p className="py-8 text-center text-sm text-ink/50">No orders found.</p>
        )}
      </div>
    </main>
  );
}

// END OF FILE
