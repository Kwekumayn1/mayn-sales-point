"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

type Row = {
  kind: string;
  item_id: string;
  product_name: string;
  variant_name: string | null;
  cost: number;
  mgr_min: number;
  mgr_max: number;
  my_price: number;
  custom: boolean;
};

export default function TeamPricesPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");

  async function load() {
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("team_my_prices");
    if (error) setErr(error.message);
    else {
      const list = (data || []).map((r: any) => ({
        ...r,
        cost: Number(r.cost),
        mgr_min: Number(r.mgr_min),
        mgr_max: Number(r.mgr_max),
        my_price: Number(r.my_price),
      }));
      setRows(list);
      const e: Record<string, string> = {};
      list.forEach((r: Row) => (e[r.kind + r.item_id] = r.my_price.toFixed(2)));
      setEdit(e);
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(r: Row) {
    const k = r.kind + r.item_id;
    setBusy(k);
    setNote({ ...note, [k]: "" });
    const supabase: any = createClient();
    const { error } = await supabase.rpc("team_set_my_price", {
      p_kind: r.kind,
      p_item: r.item_id,
      p_price: Number(edit[k]),
    });
    setBusy("");
    setNote({ ...note, [k]: error ? "x" + error.message : "Saved" });
    if (!error) void load();
  }

  if (loading) return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink/60">Loading...</main>;
  if (err) return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-red-600">{err}</main>;

  const shown = rows.filter((r) =>
    (r.product_name + " " + (r.variant_name || "")).toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/50">Team manager</p>
        <h1 className="text-2xl font-bold">Team prices</h1>
        <p className="mt-1 text-sm text-ink/60">
          Your price is what your sellers buy at. You earn your price minus your cost on every sale your sellers make.
        </p>
        <p className="mt-2 rounded-xl border-2 border-gold bg-paper p-3 text-sm">
          <b>You start at the top of the range</b> on every package, so you earn the full profit even if you never set a
          price. You can lower or raise it here, as long as it stays inside the range the admin allows.
        </p>
      </div>

      <input
        className="w-full rounded-xl border border-line bg-white p-3 text-sm"
        placeholder="Search products"
        value={q}
        onChange={(e: any) => setQ(e.target.value)}
      />

      <div className="flex flex-col gap-3">
        {shown.length === 0 && <p className="text-sm text-ink/60">No products found.</p>}
        {shown.map((r) => {
          const k = r.kind + r.item_id;
          const val = Number(edit[k]);
          const earn = isFinite(val) ? val - r.cost : 0;
          const fixed = r.mgr_min === r.mgr_max;
          const n = note[k] || "";
          return (
            <div key={k} className="rounded-2xl border border-line bg-white p-4 text-sm">
              <div className="font-semibold">
                {r.product_name}
                {r.variant_name ? " - " + r.variant_name : ""}
              </div>
              <div className="mt-1 text-xs text-ink/60">
                Your cost {CED} {r.cost.toFixed(2)} &middot; Allowed {CED} {r.mgr_min.toFixed(2)} to {CED}{" "}
                {r.mgr_max.toFixed(2)}
              </div>
              {fixed ? (
                <p className="mt-2 text-xs text-ink/60">
                  Fixed at {CED} {r.my_price.toFixed(2)} by the admin.
                </p>
              ) : (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    inputMode="decimal"
                    className="w-28 rounded-lg border border-line p-2"
                    value={edit[k] ?? ""}
                    onChange={(e: any) => setEdit({ ...edit, [k]: e.target.value })}
                  />
                  <button
                    disabled={busy === k}
                    onClick={() => save(r)}
                    className="rounded-pill bg-gold px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {busy === k ? "Saving..." : "Save"}
                  </button>
                  <span className={`text-xs ${earn > 0 ? "text-leaf" : "text-ink/50"}`}>
                    You earn {CED} {earn.toFixed(2)}
                  </span>
                </div>
              )}
              {n && (
                <p className={`mt-1 text-xs ${n.charAt(0) === "x" ? "text-red-600" : "text-leaf"}`}>
                  {n.charAt(0) === "x" ? n.slice(1) : n}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}

// END OF FILE
         
