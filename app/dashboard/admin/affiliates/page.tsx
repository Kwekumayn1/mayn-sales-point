"use client";

// Admin: Affiliate prices.
// Recruiter cut = what a seller (or affiliate) earns on each package their
// affiliates sell. Affiliate cost = Manage products price + recruiter cut.
// Add-on = starting markup new affiliates get, so they can sell at once.
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH\u20B5";

type Row = {
  kind: string;
  item_id: string;
  product_name: string;
  variant_name: string | null;
  base: number;
  cut: string;
  add_on: string;
  is_set: boolean;
};

const f2 = (n: any) => Number(n || 0).toFixed(2);

export default function AdminAffiliatePricesPage() {
  const supabase: any = createClient();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"amount" | "percent">("amount");
  const [bulkCut, setBulkCut] = useState("");
  const [bulkAdd, setBulkAdd] = useState("");
  const [overwrite, setOverwrite] = useState(false);

  async function load() {
    const { data, error } = await supabase.rpc("aff_admin_sheet");
    if (error) {
      setErr(error.message);
      return;
    }
    setRows(
      ((data || []) as any[]).map((r) => ({
        ...r,
        base: Number(r.base),
        cut: r.is_set ? f2(r.cut) : "",
        add_on: r.is_set ? f2(r.add_on) : "",
      }))
    );
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const name = (r: Row) => r.product_name + (r.variant_name ? " " + r.variant_name : "");

  async function saveRow(r: Row, clear?: boolean) {
    setBusy(r.kind + r.item_id);
    setMsg("");
    const { error } = await supabase.rpc("aff_admin_save", {
      p_items: [{ kind: r.kind, id: r.item_id, cut: clear ? "" : r.cut, add_on: clear ? "" : r.add_on }],
    });
    setBusy("");
    setMsg(error ? "Error: " + error.message : (clear ? "Cleared " : "Saved ") + name(r) + ".");
    if (!error) await load();
  }

  async function fillAll() {
    const ask =
      "Set recruiter cut " +
      (bulkCut || "0") +
      (mode === "percent" ? "%" : " GHS") +
      " and add-on " +
      (bulkAdd || "0") +
      (mode === "percent" ? "%" : " GHS") +
      " on " +
      (overwrite ? "ALL packages (replacing what is set)" : "packages not set yet") +
      "?";
    if (!window.confirm(ask)) return;
    setBusy("fill");
    const { data, error } = await supabase.rpc("aff_admin_fill", {
      p_mode: mode,
      p_cut: Number(bulkCut || 0),
      p_add: Number(bulkAdd || 0),
      p_overwrite: overwrite,
    });
    setBusy("");
    setMsg(error ? "Error: " + error.message : "Saved " + data.saved + " package(s)" + (data.kept ? ", kept " + data.kept + " already set." : "."));
    if (!error) await load();
  }

  async function startPrices() {
    if (!window.confirm("Give starting selling prices (cost + add-on) to every affiliate who is missing some?")) return;
    setBusy("start");
    const { data, error } = await supabase.rpc("aff_fill_all");
    setBusy("");
    setMsg(error ? "Error: " + error.message : "Added " + data + " starting price(s) for affiliates.");
  }

  const search = q.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !search || name(r).toLowerCase().indexOf(search) !== -1);
  const box = "w-full rounded-lg border border-line p-2 text-sm";

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-4">
      <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
      <h1 className="text-2xl font-black text-ink">Affiliate prices</h1>
      <p className="mt-1 text-sm text-ink/60">
        Team sellers (and their affiliates) recruit affiliates with their own link. <b>Recruiter cut</b> is what the
        recruiter earns on each package their affiliates sell. Affiliates buy at <b>your Manage products price + recruiter cut</b> at
        every level, so customer prices do not climb. <b>Add-on</b> is the starting profit new affiliates get so they can
        sell at once. Leaders and managers earn nothing on affiliate sales.
      </p>

      <div className="mt-4 rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-extrabold">Set many at once</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            onClick={() => setMode("amount")}
            className={"rounded-pill py-2 text-xs font-bold " + (mode === "amount" ? "bg-ink text-white" : "bg-paper")}
          >
            Fixed {CED}
          </button>
          <button
            onClick={() => setMode("percent")}
            className={"rounded-pill py-2 text-xs font-bold " + (mode === "percent" ? "bg-ink text-white" : "bg-paper")}
          >
            % of your price
          </button>
          <label className="text-xs text-ink/60">
            Recruiter cut {mode === "percent" ? "(%)" : "(" + CED + ")"}
            <input className={box} inputMode="decimal" value={bulkCut} onChange={(e) => setBulkCut(e.target.value)} />
          </label>
          <label className="text-xs text-ink/60">
            Add-on {mode === "percent" ? "(%)" : "(" + CED + ")"}
            <input className={box} inputMode="decimal" value={bulkAdd} onChange={(e) => setBulkAdd(e.target.value)} />
          </label>
        </div>
        <label className="mt-2 flex items-center gap-2 text-xs text-ink/70">
          <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          Also replace packages already set
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={!!busy} onClick={fillAll} className="rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy === "fill" ? "Saving..." : "Apply"}
          </button>
          <button
            disabled={!!busy}
            onClick={startPrices}
            className="rounded-pill bg-white px-4 py-2 text-sm font-bold text-ink ring-1 ring-line disabled:opacity-50"
          >
            {busy === "start" ? "Working..." : "Give starting prices to all affiliates"}
          </button>
        </div>
      </div>

      {msg && <p className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm font-semibold">{msg}</p>}
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}

      <input className="mt-4 w-full rounded-xl border border-line bg-white p-3 text-sm" placeholder="Search packages" value={q} onChange={(e) => setQ(e.target.value)} />

      {!rows && !err && <p className="mt-4 text-sm text-ink/60">Loading...</p>}
      <div className="mt-3 flex flex-col gap-3">
        {shown.map((r, idx) => {
          const k = r.kind + r.item_id;
          const cost = r.base + Number(r.cut || 0);
          return (
            <div key={k} className="rounded-2xl border border-line bg-white p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{name(r)}</span>
                <span className={"text-xs font-bold " + (r.is_set ? "text-leaf" : "text-ink/40")}>{r.is_set ? "set" : "not set"}</span>
              </div>
              <div className="mt-1 text-xs text-ink/60">
                Your price {CED} {f2(r.base)} &middot; Affiliate cost {CED} {f2(cost)} &middot; Starting price {CED}{" "}
                {f2(cost + Number(r.add_on || 0))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-xs text-ink/60">
                  Recruiter cut ({CED})
                  <input
                    className={box}
                    inputMode="decimal"
                    value={r.cut}
                    onChange={(e) => setRows((rows || []).map((x) => (x === shown[idx] ? { ...x, cut: e.target.value } : x)))}
                  />
                </label>
                <label className="text-xs text-ink/60">
                  Add-on ({CED})
                  <input
                    className={box}
                    inputMode="decimal"
                    value={r.add_on}
                    onChange={(e) => setRows((rows || []).map((x) => (x === shown[idx] ? { ...x, add_on: e.target.value } : x)))}
                  />
                </label>
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  disabled={busy === k}
                  onClick={() => saveRow(r)}
                  className="rounded-pill bg-gold px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {busy === k ? "Saving..." : "Save"}
                </button>
                {r.is_set && (
                  <button disabled={busy === k} onClick={() => saveRow(r, true)} className="rounded-pill px-3 py-2 text-xs font-bold text-ink/60 ring-1 ring-line">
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
  
