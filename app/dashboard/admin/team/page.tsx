"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

type Row = {
  kind: string;
  item_id: string;
  product_name: string;
  variant_name: string | null;
  base: number;
  is_set: boolean;
  leader_cut: string;
  mgr_min: string;
  mgr_max: string;
  seller_add: string;
};

const num = (s: string) => (s === "" || s === null || s === undefined ? NaN : Number(s));
const f2 = (x: any) => (x === null || x === undefined ? "" : Number(x).toFixed(2));

export default function AdminTeamPage() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [bulk, setBulk] = useState({ mode: "percent", cut: "5", low: "0", high: "10", seller: "5", overwrite: false });

  async function load() {
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("team_admin_sheet");
    if (error) setErr(error.message);
    else
      setRows(
        (data || []).map((r: any) => ({
          kind: r.kind,
          item_id: r.item_id,
          product_name: r.product_name,
          variant_name: r.variant_name,
          base: Number(r.base || 0),
          is_set: !!r.is_set,
          leader_cut: f2(r.leader_cut),
          mgr_min: f2(r.mgr_min),
          mgr_max: f2(r.mgr_max),
          seller_add: f2(r.seller_add),
        }))
      );
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  function edit(r: Row, patch: Partial<Row>) {
    setRows((list: Row[]) => list.map((x) => (x.kind === r.kind && x.item_id === r.item_id ? { ...x, ...patch } : x)));
  }

  async function run(key: string, fn: () => Promise<any>, okText: (d: any) => string) {
    setBusy(key);
    setErr("");
    setMsg("");
    const { data, error } = await fn();
    setBusy("");
    if (error) setErr(error.message);
    else {
      setMsg(okText(data));
      await load();
    }
  }

  function name(r: Row) {
    return r.product_name + (r.variant_name ? " - " + r.variant_name : "");
  }

  function saveRow(r: Row, clear: boolean) {
    const supabase: any = createClient();
    const item: any = { kind: r.kind, id: r.item_id, name: name(r) };
    if (clear) item.clear = "true";
    else {
      item.leader_cut = num(r.leader_cut) || 0;
      item.mgr_min = num(r.mgr_min);
      item.mgr_max = num(r.mgr_max);
      item.seller_add = num(r.seller_add) || 0;
    }
    void run(
      r.kind + r.item_id,
      () => supabase.rpc("team_admin_save", { p_items: [item] }),
      (d) => (clear ? "Cleared " : "Saved ") + name(r) + (d && d.raised ? ". Raised " + d.raised + " seller price(s) to the new minimum." : ".")
    );
  }

  function fillAll() {
    const supabase: any = createClient();
    void run(
      "bulk",
      () =>
        supabase.rpc("team_admin_fill", {
          p_mode: bulk.mode,
          p_cut: Number(bulk.cut) || 0,
          p_low: Number(bulk.low) || 0,
          p_high: Number(bulk.high) || 0,
          p_seller: Number(bulk.seller) || 0,
          p_overwrite: bulk.overwrite,
        }),
      (d) => "Set " + (d?.saved || 0) + " item(s), kept " + (d?.kept || 0) + " already set."
    );
  }

  function fillSellers() {
    const supabase: any = createClient();
    void run("sellers", () => supabase.rpc("team_fill_all_sellers"), (d) => "Added " + (d || 0) + " missing seller price(s).");
  }

  if (loading) return <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-ink/60">Loading...</main>;

  const unit = bulk.mode === "percent" ? "%" : "GHS";
  const setCount = rows.filter((r) => r.is_set).length;
  const shown = rows.filter((r) => name(r).toLowerCase().includes(q.trim().toLowerCase()));
  const box = "w-full rounded-lg border border-line bg-white p-2 text-sm";

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
      <div>
        <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
        <h1 className="text-2xl font-bold">Team prices</h1>
        <p className="mt-1 text-sm text-ink/60">
          For team sales only (Team Leader &rarr; Manager &rarr; Seller). Your price stays yours. Per item you set the
          Leader&apos;s cut and the price range Managers may choose. Sellers buy at their Manager&apos;s price and may add
          on top. Items not set up sell at your price with no cuts. Normal vendors and sub-vendors are not affected.
        </p>
        <p className="mt-2 text-sm font-semibold">
          {setCount} of {rows.length} items set up.
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="font-bold">Set many items at once</h2>
        <div className="flex gap-2">
          {["percent", "amount"].map((m) => (
            <button
              key={m}
              onClick={() => setBulk({ ...bulk, mode: m })}
              className={`rounded-pill px-4 py-1.5 text-xs font-semibold ${bulk.mode === m ? "bg-indigo text-white" : "bg-paper"}`}
            >
              {m === "percent" ? "% of your price" : "GHS amounts"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="text-xs text-ink/60">
            Leader cut ({unit})
            <input className={box} inputMode="decimal" value={bulk.cut} onChange={(e: any) => setBulk({ ...bulk, cut: e.target.value })} />
          </label>
          <label className="text-xs text-ink/60">
            Manager extra from ({unit})
            <input className={box} inputMode="decimal" value={bulk.low} onChange={(e: any) => setBulk({ ...bulk, low: e.target.value })} />
          </label>
          <label className="text-xs text-ink/60">
            Manager extra up to ({unit})
            <input className={box} inputMode="decimal" value={bulk.high} onChange={(e: any) => setBulk({ ...bulk, high: e.target.value })} />
          </label>
          <label className="text-xs text-ink/60">
            New seller adds ({unit})
            <input className={box} inputMode="decimal" value={bulk.seller} onChange={(e: any) => setBulk({ ...bulk, seller: e.target.value })} />
          </label>
        </div>
        <p className="text-xs text-ink/60">
          Example with a {CED} 20.00 item and the numbers above in %: leader gets {CED} 1.00, manager may pick {CED} 21.00 to{" "}
          {CED} 23.00, a new seller starts at the manager&apos;s price + {CED} 1.00.
        </p>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={bulk.overwrite} onChange={(e: any) => setBulk({ ...bulk, overwrite: e.target.checked })} />
          Also replace items already set up
        </label>
        <button
          disabled={busy !== ""}
          onClick={fillAll}
          className="rounded-pill bg-gold py-3 font-bold text-white disabled:opacity-50"
        >
          {busy === "bulk" ? "Working..." : "Apply to all items"}
        </button>
        <button
          disabled={busy !== ""}
          onClick={fillSellers}
          className="rounded-pill border border-line py-2 text-xs font-semibold disabled:opacity-50"
        >
          {busy === "sellers" ? "Working..." : "Give sellers starting prices for any items they are missing"}
        </button>
      </section>

      {msg && <p className="text-sm text-green-700">{msg}</p>}
      {err && <p className="text-sm text-red-600">{err}</p>}

      <input
        className="w-full rounded-xl border border-line bg-white p-3 text-sm"
        placeholder="Search products"
        value={q}
        onChange={(e: any) => setQ(e.target.value)}
      />

      <div className="flex flex-col gap-3">
        {shown.map((r) => {
          const k = r.kind + r.item_id;
          const minAllowed = r.base + (num(r.leader_cut) || 0);
          return (
            <div key={k} className="rounded-2xl border border-line bg-white p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{name(r)}</span>
                <span className={`rounded-pill px-2 py-0.5 text-xs ${r.is_set ? "bg-green-100 text-green-800" : "bg-paper text-ink/60"}`}>
                  {r.is_set ? "set" : "not set"}
                </span>
              </div>
              <div className="mt-1 text-xs text-ink/60">
                Your price {CED} {r.base.toFixed(2)}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="text-xs text-ink/60">
                  Leader cut
                  <input className={box} inputMode="decimal" value={r.leader_cut} onChange={(e: any) => edit(r, { leader_cut: e.target.value })} />
                </label>
                <label className="text-xs text-ink/60">
                  Manager min
                  <input className={box} inputMode="decimal" value={r.mgr_min} onChange={(e: any) => edit(r, { mgr_min: e.target.value })} />
                </label>
                <label className="text-xs text-ink/60">
                  Manager max
                  <input className={box} inputMode="decimal" value={r.mgr_max} onChange={(e: any) => edit(r, { mgr_max: e.target.value })} />
                </label>
                <label className="text-xs text-ink/60">
                  New seller adds
                  <input className={box} inputMode="decimal" value={r.seller_add} onChange={(e: any) => edit(r, { seller_add: e.target.value })} />
                </label>
              </div>
              {num(r.mgr_min) < minAllowed && (
                <p className="mt-1 text-xs text-red-600">
                  Manager min must be at least {CED} {minAllowed.toFixed(2)} (your price + leader cut).
                </p>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  disabled={busy !== ""}
                  onClick={() => saveRow(r, false)}
                  className="rounded-pill bg-gold px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {busy === k ? "Saving..." : "Save"}
                </button>
                {r.is_set && (
                  <button
                    disabled={busy !== ""}
                    onClick={() => saveRow(r, true)}
                    className="rounded-pill border border-line px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    Clear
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
