"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

type Row = {
  order_id: string;
  order_number: string;
  created_at: string;
  seller_name: string | null;
  seller_code: string | null;
  seller_level: number;
  via: string;
  product_name: string;
  variant_name: string | null;
  unit_price: number;
  status: string;
  supplier_status: string | null;
  beneficiary: string;
  my_profit: number;
};

const DONE = ["paid", "processed", "delivered", "completed"];
const STATUS_LABEL: Record<string, string> = {
  pending: "Not paid",
  paid: "Paid",
  processed: "Processing",
  delivered: "Delivered",
  completed: "Delivered",
  failed: "Failed",
  cancelled: "Cancelled",
};

function badge(s: string) {
  if (s === "delivered" || s === "completed") return "bg-green-100 text-green-800";
  if (s === "paid" || s === "processed") return "bg-amber-100 text-amber-800";
  if (s === "failed" || s === "cancelled") return "bg-red-100 text-red-700";
  return "bg-paper text-ink/60";
}

export default function DownlineOrdersPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [show, setShow] = useState<"done" | "all">("done");
  const [who, setWho] = useState("");
  const [q, setQ] = useState("");
  const [members, setMembers] = useState<{ label: string; paid: number; all: number }[]>([]);

  useEffect(() => {
    (async () => {
      const supabase: any = createClient();
      const { data, error } = await supabase.rpc("my_downline_orders", { p_limit: 500 });
      // Everyone under me, including those with no orders yet
      const mem: any = await supabase.rpc("my_downline_members");
      if (mem && !mem.error && Array.isArray(mem.data)) {
        setMembers(
          mem.data.map((m: any) => ({
            label: (m.seller_name || "No name") + " (ID " + (m.seller_code || "-") + ")",
            paid: Number(m.paid_orders) || 0,
            all: Number(m.all_orders) || 0,
          }))
        );
      }
      if (error) setErr(error.message);
      else
        setRows(
          (data || []).map((r: any) => ({ ...r, unit_price: Number(r.unit_price), my_profit: Number(r.my_profit) }))
        );
      setLoading(false);
    })();
  }, []);

  if (loading) return <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-ink/60">Loading...</main>;
  if (err) return <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-red-600">{err}</main>;

  // Filter list: everyone under me (from the members list), plus anyone seen in orders
  const sellerList: { label: string; paid: number; all: number }[] = members.slice();
  rows.forEach((r) => {
    const label = (r.seller_name || "No name") + " (ID " + (r.seller_code || "-") + ")";
    if (!sellerList.some((m) => m.label === label)) sellerList.push({ label, paid: -1, all: -1 });
  });
  const inactive = sellerList.filter((m) => m.all === 0).length;
  const search = q.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (show === "done" && DONE.indexOf(r.status) === -1) return false;
    const label = (r.seller_name || "No name") + " (ID " + (r.seller_code || "-") + ")";
    if (who && label !== who) return false;
    if (search) {
      const hay = (r.order_number + " " + r.product_name + " " + (r.variant_name || "") + " " + label).toLowerCase();
      if (hay.indexOf(search) === -1) return false;
    }
    return true;
  });
  const paid = shown.filter((r) => DONE.indexOf(r.status) !== -1);
  const sales = paid.reduce((a, r) => a + r.unit_price, 0);
  const profit = shown.reduce((a, r) => a + r.my_profit, 0);
  const today = new Date().toDateString();
  const profitToday = shown
    .filter((r) => new Date(r.created_at).toDateString() === today)
    .reduce((a, r) => a + r.my_profit, 0);
  const box = "w-full rounded-xl border border-line bg-white p-2.5 text-sm";

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/50">My network</p>
        <h1 className="text-2xl font-bold">Sub-vendor sales</h1>
        <p className="mt-1 text-sm text-ink/60">
          Orders made by the vendors under you (your sub-vendors and your team), their status, and what you earned on
          each one.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="text-xs text-ink/50">Paid orders</div>
          <div className="text-2xl font-black">{paid.length}</div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="text-xs text-ink/50">Their sales</div>
          <div className="text-2xl font-black">
            {CED} {sales.toFixed(2)}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="text-xs text-ink/50">You earned</div>
          <div className="text-2xl font-black text-leaf">
            {CED} {profit.toFixed(2)}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <div className="text-xs text-ink/50">Earned today</div>
          <div className="text-2xl font-black text-leaf">
            {CED} {profitToday.toFixed(2)}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-4 text-sm">
        <div className="flex gap-2">
          {(["done", "all"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setShow(k)}
              className={`rounded-pill px-4 py-1.5 text-xs font-bold ${show === k ? "bg-indigo text-white" : "bg-paper"}`}
            >
              {k === "done" ? "Paid orders" : "All, incl. not paid"}
            </button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={box} value={who} onChange={(e: any) => setWho(e.target.value)}>
            <option value="">All vendors under me ({sellerList.length})</option>
            {sellerList.map((m) => (
              <option key={m.label} value={m.label}>
                {m.label}
                {m.all === 0 ? " - 0 orders" : m.paid >= 0 ? " - " + m.paid + " paid" : ""}
              </option>
            ))}
          </select>
          <input
            className={box}
            placeholder="Search order no. or product"
            value={q}
            onChange={(e: any) => setQ(e.target.value)}
          />
        </div>
        <p className="text-xs text-ink/50">
          Showing {shown.length} of the latest {rows.length} orders. Totals follow your filters.
          {inactive > 0 ? " " + inactive + " of your vendors have no orders yet." : ""}
        </p>
      </section>

      <section className="flex flex-col gap-2">
        {shown.length === 0 && (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-ink/60">
            {who ? "No orders yet from this vendor." : "No orders yet from vendors under you."}
          </p>
        )}
        {shown.map((r) => (
          <div key={r.order_id} className="rounded-2xl border border-line bg-white p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold">
                  {r.product_name}
                  {r.variant_name ? " - " + r.variant_name : ""}
                </div>
                <div className="text-xs text-ink/60">
                  {r.seller_name || "No name"} (ID {r.seller_code || "-"}) &middot;{" "}
                  {r.via === "team" ? (r.seller_level > 1 ? "team seller" : "team member") : "level " + (r.seller_level + 1) + " sub-vendor"}
                </div>
              </div>
              <span className={`shrink-0 rounded-pill px-2.5 py-1 text-xs font-bold ${badge(r.status)}`}>
                {STATUS_LABEL[r.status] || r.status}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink/60">
              <span>
                {r.order_number} &middot; {new Date(r.created_at).toLocaleString()}
                {r.beneficiary ? " · to " + r.beneficiary : ""}
                {r.supplier_status ? " · supplier: " + r.supplier_status : ""}
              </span>
              <span className="text-sm">
                Sold {CED} {r.unit_price.toFixed(2)} &middot;{" "}
                <b className={r.my_profit > 0 ? "text-leaf" : "text-ink/50"}>
                  You earned {CED} {r.my_profit.toFixed(2)}
                </b>
              </span>
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}

// END OF FILE
  
