"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

type Cut = {
  created_at: string;
  amount: number;
  order_number: string | null;
  order_status: string | null;
  product_name: string;
  variant_name: string | null;
  seller_name: string | null;
  seller_code: string | null;
  manager_name: string | null;
  manager_code: string | null;
};

const PERIODS = [
  { key: "today", label: "Today", days: 0 },
  { key: "7", label: "7 days", days: 7 },
  { key: "30", label: "30 days", days: 30 },
  { key: "all", label: "All time", days: -1 },
];

function since(key: string): number {
  const p = PERIODS.find((x) => x.key === key);
  if (!p || p.days < 0) return 0;
  if (p.days === 0) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return Date.now() - p.days * 86400000;
}

function group(list: Cut[], keyOf: (c: Cut) => string) {
  const map: Record<string, { name: string; orders: number; earned: number }> = {};
  list.forEach((c) => {
    const k = keyOf(c);
    if (!map[k]) map[k] = { name: k, orders: 0, earned: 0 };
    map[k].orders += 1;
    map[k].earned += Number(c.amount);
  });
  return Object.values(map).sort((a, b) => b.earned - a.earned);
}

// Team leader: what each manager's team earned you, by product
export default function LeaderEarnings() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [cuts, setCuts] = useState<Cut[]>([]);
  const [period, setPeriod] = useState("30");
  const [tab, setTab] = useState<"product" | "manager">("product");

  useEffect(() => {
    (async () => {
      const supabase: any = createClient();
      const { data, error } = await supabase.rpc("team_leader_cuts", { p_limit: 2000 });
      if (error) setErr(error.message);
      else setCuts((data || []).map((c: any) => ({ ...c, amount: Number(c.amount) })));
      setLoading(false);
    })();
  }, []);

  const from = since(period);
  const list = cuts.filter((c) => new Date(c.created_at).getTime() >= from);
  const total = list.reduce((a, c) => a + c.amount, 0);
  const byProduct = group(list, (c) => c.product_name + (c.variant_name ? " - " + c.variant_name : ""));
  const byManager = group(list, (c) => (c.manager_name || "No name") + " (ID " + (c.manager_code || "-") + ")");
  const rowsShown = tab === "product" ? byProduct : byManager;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 text-sm">
      <div>
        <h2 className="font-bold">Team earnings</h2>
        <p className="text-xs text-ink/60">The cut you earned on every sale made in your managers&apos; teams.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            onClick={() => setPeriod(p.key)}
            className={`rounded-pill px-3 py-1.5 text-xs font-bold ${period === p.key ? "bg-indigo text-white" : "bg-paper"}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-ink/60">Loading...</p>
      ) : err ? (
        <p className="text-red-600">{err}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-paper p-3">
              <div className="text-xs text-ink/50">You earned</div>
              <div className="text-xl font-black text-leaf">
                {CED} {total.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-paper p-3">
              <div className="text-xs text-ink/50">Team sales</div>
              <div className="text-xl font-black">{list.length}</div>
            </div>
          </div>

          <div className="flex gap-2">
            {(["product", "manager"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex-1 rounded-xl border-2 py-2 text-xs font-bold ${tab === t ? "border-gold bg-paper" : "border-line"}`}
              >
                {t === "product" ? "By product" : "By manager"}
              </button>
            ))}
          </div>

          {rowsShown.length === 0 ? (
            <p className="text-ink/60">No team sales in this period yet.</p>
          ) : (
            <div className="divide-y divide-line/70">
              {rowsShown.map((r) => (
                <div key={r.name} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{r.name}</span>
                    <span className="text-xs text-ink/50">{r.orders} sale(s)</span>
                  </span>
                  <span className="shrink-0 font-bold text-leaf">
                    {CED} {r.earned.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {list.length > 0 && (
            <details className="rounded-xl bg-paper p-3">
              <summary className="cursor-pointer text-xs font-bold">Latest team sales</summary>
              <div className="mt-2 divide-y divide-line/70">
                {list.slice(0, 30).map((c, i) => (
                  <div key={(c.order_number || "") + i} className="flex justify-between gap-2 py-2 text-xs">
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {c.product_name}
                        {c.variant_name ? " - " + c.variant_name : ""}
                      </span>
                      <span className="text-ink/60">
                        {c.seller_name || "Seller"} via {c.manager_name || "manager"} &middot;{" "}
                        {new Date(c.created_at).toLocaleString()}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold text-leaf">
                      +{CED} {c.amount.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}

// END OF FILE
