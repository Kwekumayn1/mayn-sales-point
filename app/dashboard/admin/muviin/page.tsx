"use client";

// Admin: Instant Data (Muviin).
// 1) Pick a network and load Muviin's bundles with their prices.
// 2) Tick bundles, set the customer price and vendor profit, tap "Add to my
//    products": this creates "<Network> Instant Data", linked to Muviin.
//    Every vendor is equal (like the Results Checker): same customer price,
//    same vendor profit, no team or affiliate shares.
// 3) Paid Instant Data orders are sent to Muviin automatically.
import { useEffect, useState } from "react";
import MoolreCard from "./moolre-card";

const CED = "GH\u20B5";
const f2 = (n: any) => Number(n || 0).toFixed(2);

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/muviin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

type Row = {
  bundleId: number;
  bundle: string;
  type: string;
  validity: string;
  cost: number;
  popular: boolean;
  on: boolean;
  price: string;
  vp: string;
};

export default function InstantDataAdminPage() {
  const [info, setInfo] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [net, setNet] = useState<any>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [productName, setProductName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [margin, setMargin] = useState("0.50");
  const [vendorCut, setVendorCut] = useState("0.50");
  const [mode, setMode] = useState<"amount" | "percent">("amount");
  const [editPrice, setEditPrice] = useState<Record<string, string>>({});
  const [editVp, setEditVp] = useState<Record<string, string>>({});
  const [air, setAir] = useState<{ enabled: boolean; percent: string } | null>(null);

  async function load() {
    const r = await api({ action: "status" });
    if (r.error) setMsg("Error: " + r.error);
    else setInfo(r);
  }
  async function loadAirtime() {
    const r = await api({ action: "airtime_get" });
    if (r.airtime) setAir({ enabled: !!r.airtime.enabled, percent: String(r.airtime.percent ?? 0) });
  }

  async function saveAirtime(enabled: boolean) {
    if (!air) return;
    setBusy("airtime");
    const r = await api({ action: "airtime_set", enabled, percent: Number(air.percent) });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : "Airtime is " + (enabled ? "ON" : "OFF") + ". Vendor profit: " + Number(air.percent) + "%.");
    await loadAirtime();
  }

  useEffect(() => {
    void load();
    void loadAirtime();
  }, []);

  // Customer price = Muviin price + your profit + vendor profit
  const priceFor = (cost: number) => {
    const m = Number(margin || 0);
    const yours = mode === "percent" ? (cost * m) / 100 : m;
    return f2(cost + yours + Number(vendorCut || 0));
  };

  async function openNetwork(n: any) {
    setNet(n);
    setRows([]);
    setMsg("");
    setProductName(n.name + " Instant Data");
    setBusy("bundles");
    const r = await api({ action: "bundles", networkId: n.networkId });
    setBusy("");
    if (r.error) {
      setMsg("Error: " + r.error);
      return;
    }
    const linked = new Set((info?.links || []).filter((l: any) => l.network_id === n.networkId).map((l: any) => l.bundle_id));
    setRows(
      (r.bundles || [])
        .filter((b: any) => b.available && !b.isFlexi)
        .sort((a: any, b: any) => a.price - b.price)
        .map((b: any) => ({
          bundleId: b.bundleId,
          bundle: b.bundle,
          type: b.type,
          validity: b.validity,
          cost: Number(b.price),
          popular: b.popular,
          on: !linked.has(b.bundleId),
          price: priceFor(Number(b.price)),
          vp: f2(vendorCut),
        }))
    );
  }

  function applyMargin() {
    setRows(rows.map((r) => ({ ...r, price: priceFor(r.cost), vp: f2(vendorCut) })));
  }

  async function importNow() {
    const items = rows
      .filter((r) => r.on)
      .map((r) => ({
        bundleId: r.bundleId,
        bundle: r.bundle,
        type: r.type,
        validity: r.validity,
        cost: r.cost,
        price: Number(r.price),
        vendorProfit: Number(r.vp),
      }));
    if (!window.confirm("Add or update " + items.length + " package(s) in \"" + productName + "\"?")) return;
    setBusy("import");
    const r = await api({ action: "import", networkId: net.networkId, networkName: net.name, productName, categoryId: categoryId || null, items });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : r.text);
    await load();
  }

  async function savePrice(l: any) {
    setBusy(l.variant_id);
    const r = await api({
      action: "price",
      variantId: l.variant_id,
      price: editPrice[l.variant_id] ?? l.price,
      vendorProfit: editVp[l.variant_id] ?? l.vendor_profit,
    });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : "Saved " + l.variant_name + ".");
    await load();
  }

  async function toggle(l: any) {
    setBusy(l.variant_id);
    const r = await api({ action: "active", variantId: l.variant_id, on: !l.active });
    setBusy("");
    if (r.error) setMsg("Error: " + r.error);
    await load();
  }

  async function fill() {
    setBusy("fill");
    const r = await api({ action: "fill" });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : r.text);
  }

  const btn = "rounded-pill px-4 py-2 text-sm font-bold disabled:opacity-50";
  const box = "w-full rounded-lg border border-line p-2 text-sm";
  const ticked = rows.filter((r) => r.on).length;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-4">
      <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
      <h1 className="text-2xl font-black text-ink">Instant Data &amp; Airtime</h1>
      <p className="mt-1 text-sm text-ink/60">
        Create Instant Data products from Muviin&apos;s bundles. Paid orders are sent automatically to
        the supplier you choose below. Every vendor is treated the same, like the Results Checker: one customer price and one vendor
        profit per package, no team or affiliate shares.
      </p>

      {!info && <p className="mt-4 text-sm text-ink/60">Loading...</p>}

      {info && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="msp-chrome rounded-3xl p-4 text-white">
              <p className="text-[11px] font-bold uppercase tracking-wide text-red-200">Muviin balance</p>
              <p className="mt-1 text-2xl font-black">{info.balance !== null ? CED + " " + f2(info.balance) : "-"}</p>
              {info.balanceError && <p className="mt-1 text-[11px] text-white/70">{info.balanceError}</p>}
            </div>
            <div className="rounded-3xl bg-white p-4 ring-1 ring-line">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50">Linked packages</p>
              <p className="mt-1 text-2xl font-black text-ink">{info.links.length}</p>
              <button disabled={!!busy} onClick={fill} className="mt-1 text-xs font-bold text-gold underline">
                {busy === "fill" ? "Working..." : "Update all vendors to my prices"}
              </button>
            </div>
          </div>

          {!info.ready && (
            <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
              Add MUVIIN_DATA_API_KEY in Vercel (Production), then redeploy.
            </p>
          )}

          <MoolreCard />

          {air && (
            <div className="mt-4 rounded-3xl bg-white p-4 ring-1 ring-line">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-black text-ink">Airtime (any amount, GH&#8373;1 to 500)</p>
                  <p className="text-xs text-ink/60">
                    Shows on every store link and in Buy for Customer. Paid from the wallet of the supplier chosen above.
                  </p>
                </div>
                <span
                  className={
                    "shrink-0 rounded-pill px-3 py-1 text-xs font-black " + (air.enabled ? "bg-green-100 text-leaf" : "bg-paper text-ink/60")
                  }
                >
                  {air.enabled ? "ON" : "OFF"}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="text-xs text-ink/60">
                  Vendor profit (% of airtime, same for every vendor)
                  <input
                    className={box + " w-28"}
                    inputMode="decimal"
                    value={air.percent}
                    onChange={(e) => setAir({ ...air, percent: e.target.value })}
                  />
                </label>
                <button disabled={!!busy} onClick={() => saveAirtime(air.enabled)} className={btn + " bg-white ring-1 ring-line"}>
                  Save %
                </button>
                <button
                  disabled={!!busy}
                  onClick={() => saveAirtime(!air.enabled)}
                  className={btn + " " + (air.enabled ? "bg-paper text-ink ring-1 ring-line" : "bg-gold text-white")}
                >
                  {busy === "airtime" ? "Saving..." : air.enabled ? "Turn airtime off" : "Turn airtime on"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-ink/55">
                Example at {Number(air.percent) || 0}%: GH&#8373;10 airtime gives the vendor GH&#8373;
                {((Number(air.percent) || 0) / 10).toFixed(2)}. Set it no higher than the discount your supplier gives you.
              </p>
            </div>
          )}

          <h2 className="mt-6 text-lg font-black">1. Pick a network</h2>
          {info.networksError && <p className="mt-1 text-sm text-red-600">{info.networksError}</p>}
          {info.ready && !info.networksError && info.networks.length === 0 && (
            <p className="mt-1 break-all text-xs text-ink/60">
              Muviin sent no networks. Their answer: {info.networksRaw || "(empty)"}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {info.networks.map((n: any) => (
              <button
                key={n.networkId}
                onClick={() => openNetwork(n)}
                className={btn + " " + (net && net.networkId === n.networkId ? "bg-ink text-white" : "bg-white ring-1 ring-line")}
              >
                {n.name}
              </button>
            ))}
          </div>

          {busy === "bundles" && <p className="mt-3 text-sm text-ink/60">Loading bundles...</p>}

          {net && rows.length > 0 && (
            <>
              <h2 className="mt-6 text-lg font-black">2. Choose bundles and prices</h2>
              <div className="mt-2 rounded-2xl bg-white p-4 ring-1 ring-line">
                <label className="text-xs text-ink/60">
                  Product name (must contain &quot;Instant Data&quot;)
                  <input className={box} value={productName} onChange={(e) => setProductName(e.target.value)} />
                </label>
                <label className="mt-2 block text-xs text-ink/60">
                  Category (decides where it shows on USSD)
                  <select className={box} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    <option value="">No category</option>
                    {info.categories.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="text-xs text-ink/60">
                    Your profit
                    <input className={box + " w-24"} inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
                  </label>
                  <button onClick={() => setMode("amount")} className={btn + " " + (mode === "amount" ? "bg-ink text-white" : "bg-paper")}>
                    {CED}
                  </button>
                  <button onClick={() => setMode("percent")} className={btn + " " + (mode === "percent" ? "bg-ink text-white" : "bg-paper")}>
                    %
                  </button>
                  <label className="text-xs text-ink/60">
                    Vendor profit ({CED})
                    <input className={box + " w-24"} inputMode="decimal" value={vendorCut} onChange={(e) => setVendorCut(e.target.value)} />
                  </label>
                  <button onClick={applyMargin} className={btn + " bg-gold text-white"}>
                    Apply to all
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-ink/55">
                  Customer price = Muviin price + your profit + vendor profit. Every vendor sells at the customer price and
                  earns the vendor profit.
                </p>
              </div>

              <div className="mt-3 divide-y divide-line/70 rounded-2xl bg-white ring-1 ring-line">
                {rows.map((r, i) => (
                  <div key={r.bundleId} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={r.on}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))}
                      className="h-5 w-5"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {r.bundle} {r.popular && <span className="text-[10px] font-black text-gold">POPULAR</span>}
                      </p>
                      <p className="text-[11px] text-ink/55">
                        {r.type} | {r.validity} | Muviin {CED} {f2(r.cost)}
                      </p>
                    </div>
                    <label className="text-[10px] text-ink/50">
                      Customer
                      <input
                        className="block w-20 rounded-lg border border-line p-2 text-right text-sm font-bold"
                        inputMode="decimal"
                        value={r.price}
                        onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                      />
                    </label>
                    <label className="text-[10px] text-ink/50">
                      Vendor
                      <input
                        className="block w-16 rounded-lg border border-line p-2 text-right text-sm font-bold"
                        inputMode="decimal"
                        value={r.vp}
                        onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, vp: e.target.value } : x)))}
                      />
                    </label>
                  </div>
                ))}
              </div>
              <button
                disabled={!!busy || ticked === 0}
                onClick={importNow}
                className="mt-3 w-full rounded-pill bg-gold py-4 text-base font-extrabold text-white disabled:opacity-50"
              >
                {busy === "import" ? "Saving..." : "Add " + ticked + " package(s) to my products"}
              </button>
              <p className="mt-1 text-xs text-ink/55">
                Bundles already linked start unticked. Tick them again to update their price. Flexi bundles are not listed.
              </p>
            </>
          )}

          {msg && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-paper px-3 py-2 text-sm font-semibold">{msg}</p>}

          <h2 className="mt-8 text-lg font-black">Your Instant Data packages</h2>
          {info.links.length === 0 && <p className="mt-2 text-sm text-ink/60">None yet.</p>}
          <div className="mt-2 flex flex-col gap-2">
            {info.links.map((l: any) => {
              const p = editPrice[l.variant_id] ?? f2(l.price);
              const vp = editVp[l.variant_id] ?? f2(l.vendor_profit);
              const profit = Number(p) - Number(vp) - Number(l.cost);
              return (
                <div key={l.variant_id} className={"rounded-2xl bg-white p-3 ring-1 ring-line " + (l.active ? "" : "opacity-60")}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-bold">
                      {l.product_name} - {l.variant_name}
                    </span>
                    <button disabled={busy === l.variant_id} onClick={() => toggle(l)} className="text-xs font-bold text-gold underline">
                      {l.active ? "Turn off" : "Turn on"}
                    </button>
                  </div>
                  <p className="text-[11px] text-ink/55">
                    {Number(l.bundle_id) === 0
                      ? "Moolre bundle " + l.bundle + ". Customer pays " + CED + " " + f2(l.price) + ", vendor earns " + CED + " " + f2(l.vendor_profit) + ". The price follows Moolre."
                      : "Muviin bundle " + l.bundle + " " + (l.bundle_type || "") + " (#" + l.bundle_id + ") | Muviin price " + CED + " " + f2(l.cost)}
                  </p>
                  <div className={"mt-2 flex-wrap items-end gap-2 " + (Number(l.bundle_id) === 0 ? "hidden" : "flex")}>
                    <label className="text-[10px] text-ink/50">
                      Customer price
                      <input
                        className="block w-24 rounded-lg border border-line p-2 text-right text-sm font-bold"
                        inputMode="decimal"
                        value={p}
                        onChange={(e) => setEditPrice({ ...editPrice, [l.variant_id]: e.target.value })}
                      />
                    </label>
                    <label className="text-[10px] text-ink/50">
                      Vendor profit
                      <input
                        className="block w-20 rounded-lg border border-line p-2 text-right text-sm font-bold"
                        inputMode="decimal"
                        value={vp}
                        onChange={(e) => setEditVp({ ...editVp, [l.variant_id]: e.target.value })}
                      />
                    </label>
                    <button disabled={busy === l.variant_id} onClick={() => savePrice(l)} className={btn + " bg-gold text-white"}>
                      Save
                    </button>
                    <span className={"text-xs font-bold " + (profit > 0 ? "text-leaf" : "text-red-600")}>
                      You make {CED} {f2(profit)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </main>
  );
}

// END OF FILE
