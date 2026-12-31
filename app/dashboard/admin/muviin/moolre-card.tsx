"use client";

// Who delivers Airtime and Instant Data: Muviin or Moolre. Lives on the Instant Data page.
import { useEffect, useState } from "react";

const CED = "GH\u20B5";
const f2 = (n: any) => Number(n || 0).toFixed(2);

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/moolre-sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

const netOf = (n: any) => {
  const s = String(n || "").toLowerCase();
  return s.includes("mtn") ? "mtn" : /telecel|vodafone/.test(s) ? "telecel" : "at";
};

const NET_NAMES: Record<string, string> = { telecel: "Telecel", mtn: "MTN", at: "AT" };

export default function MoolreCard() {
  const [info, setInfo] = useState<any>(null);
  const [bundles, setBundles] = useState<any[]>([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState("");
  const [addNet, setAddNet] = useState(""); // network whose Moolre packages are being chosen
  const [ticks, setTicks] = useState<string[]>([]);

  const say = (text: string, bad = false) => setMsg({ text, bad });

  async function load() {
    const r = await api({ action: "status" });
    if (r.error) say(r.error, true);
    else {
      setInfo(r);
      setPct(String(r.vendorPercent));
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function test() {
    setBusy("test");
    const r = await api({ action: "bundles" });
    setBusy("");
    if (r.error) return say("Moolre said: " + r.error, true);
    setBundles(r.bundles);
    const n = (k: string) => r.bundles.filter((b: any) => b.network === k).length;
    say("Moolre key works. Bundles on sale: MTN " + n("mtn") + ", Telecel " + n("telecel") + ", AT " + n("at") + ".");
  }

  async function match() {
    setBusy("match");
    const r = await api({ action: "match" });
    setBusy("");
    if (r.error) return say(r.error, true);
    setBundles(r.bundles);
    setOpen(true);
    say(
      r.linked + " package(s) linked." + (r.left.length ? " Choose these yourself below: " + r.left.join(", ") + "." : " All packages are linked."),
      r.left.length > 0
    );
    await load();
  }

  async function link(variantId: string, bundle: string) {
    setBusy(variantId);
    const r = await api({ action: "link", variantId, bundle });
    setBusy("");
    say(r.error || "Saved.", !!r.error);
    await load();
  }

  async function setTo(what: "airtime" | "instant", to: "muviin" | "moolre") {
    const label = what === "airtime" ? "Airtime" : "Instant Data";
    const who = to === "moolre" ? "Moolre" : "Muviin";
    const extra =
      what === "instant"
        ? to === "moolre"
          ? " Customers will pay Moolre's exact price plus the payment charge, and vendors earn " + info.vendorPercent + "%. Packages without a Moolre link are switched off."
          : " Your earlier prices and charges come back."
        : to === "moolre"
        ? " Vendors earn " + info.vendorPercent + "%."
        : "";
    if (!window.confirm("Send new " + label + " orders through " + who + "? They are paid from your " + who + " wallet." + extra)) return;
    setBusy(what);
    const r = await api({ action: "set", what, to });
    setBusy("");
    say(
      r.error ||
        label + " orders now go through " + who + "." + (r.off && r.off.length ? " Switched off (no Moolre link): " + r.off.join(", ") + "." : ""),
      !!r.error
    );
    await load();
  }

  async function openAdd(net: string) {
    setTicks([]);
    if (addNet === net) return setAddNet("");
    if (!bundles.length) {
      setBusy("add");
      const r = await api({ action: "bundles" });
      setBusy("");
      if (r.error) return say("Moolre said: " + r.error, true);
      setBundles(r.bundles);
    }
    setMsg(null);
    setAddNet(net);
  }

  async function addTicked() {
    const name = NET_NAMES[addNet];
    if (!window.confirm("Put " + ticks.length + " " + name + " package(s) on sale for all vendors now? Customers pay Moolre's exact price and the orders are paid from your Moolre wallet.")) return;
    setBusy("add");
    const r = await api({ action: "add", network: addNet, bundles: ticks });
    setBusy("");
    say(r.error || r.added + " " + name + " package(s) are now on sale.", !!r.error);
    if (!r.error) {
      setAddNet("");
      setTicks([]);
    }
    await load();
  }

  async function setAuto(on: boolean) {
    setBusy("auto");
    const r = await api({ action: "auto", on });
    setBusy("");
    say(r.error || (on ? "Automatic switch is on." : "Automatic switch is off."), !!r.error);
    await load();
  }

  async function savePct() {
    setBusy("pct");
    const r = await api({ action: "percent", percent: pct });
    setBusy("");
    say(r.error || "Vendor share saved.", !!r.error);
    await load();
  }

  if (!info) return null;
  const row = (what: "airtime" | "instant", label: string) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-sm font-bold text-ink">{label}</span>
      <div className="flex gap-2">
        {(["muviin", "moolre"] as const).map((s) => (
          <button
            key={s}
            disabled={!!busy || info[what] === s}
            onClick={() => setTo(what, s)}
            className={
              "rounded-pill px-4 py-2 text-sm font-bold " + (info[what] === s ? "bg-ink text-white" : "bg-white ring-1 ring-line disabled:opacity-50")
            }
          >
            {(s === "moolre" ? "Moolre" : "Muviin") + (info[what] === s ? " \u2713" : "")}
          </button>
        ))}
      </div>
    </div>
  );
  const sold = new Set(info.packages.filter((p: any) => p.moolre_bundle).map((p: any) => netOf(p.network) + ":" + p.moolre_bundle));
  const fresh = bundles
    .filter((b) => b.network === addNet && b.price > 0 && !sold.has(addNet + ":" + b.bundle))
    .sort((a, b) => a.price - b.price);
  const allMoolre = info.airtime === "moolre" && info.instant === "moolre";
  const linked = info.packages.filter((p: any) => p.moolre_bundle).length;

  return (
    <div className="mt-4 rounded-3xl bg-white p-4 ring-1 ring-line">
      <p className="text-sm font-black text-ink">Who delivers these orders</p>
      <div className="mt-1 divide-y divide-line/70">
        {row("airtime", "Airtime")}
        {row("instant", "Instant Data")}
      </div>

      {!allMoolre && (
        <label className="mt-2 flex items-start gap-3 rounded-xl bg-ink/5 px-3 py-2.5">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5"
            checked={!!info.auto}
            disabled={!!busy}
            onChange={(e) => void setAuto(e.target.checked)}
          />
          <span className="text-xs text-ink/75">
            <span className="block text-sm font-bold text-ink">Move to Moolre when Muviin money finishes</span>
            Happens when Muviin refuses an order for low balance and has less than {CED} 10 left. Orders waiting are then sent through Moolre.
          </span>
        </label>
      )}

      <div className="mt-3 flex items-end gap-2">
        <label className="flex-1 text-xs font-bold text-ink">
          Vendor share on Moolre sales (%)
          <input
            inputMode="decimal"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
            className="mt-1 w-full rounded-lg border border-line p-2 text-sm"
          />
        </label>
        <button disabled={!!busy} onClick={savePct} className="rounded-pill bg-white px-4 py-2 text-sm font-bold ring-1 ring-line disabled:opacity-50">
          Save
        </button>
      </div>
      <p className="mt-1 text-[11px] text-ink/55">Moolre gives you 5% off. Vendors get this share and you keep the rest.</p>

      {info.missing && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">Moolre is not ready: {info.missing}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={!!busy} onClick={test} className="rounded-pill bg-white px-4 py-2 text-sm font-bold ring-1 ring-line disabled:opacity-50">
          {busy === "test" ? "Testing..." : "Test Moolre key"}
        </button>
        <button disabled={!!busy} onClick={match} className="rounded-pill bg-white px-4 py-2 text-sm font-bold ring-1 ring-line disabled:opacity-50">
          {busy === "match" ? "Linking..." : "Link packages to Moolre"}
        </button>
      </div>
      <p className="mt-2 text-[11px] text-ink/55">Testing and linking do not buy anything.</p>
      {msg && (
        <p className={"mt-2 rounded-xl px-3 py-2 text-sm font-semibold " + (msg.bad ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800")}>
          {msg.text}
        </p>
      )}

      <p className="mt-4 text-sm font-black text-ink">Add packages from Moolre</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {["telecel", "mtn", "at"].map((k) => (
          <button
            key={k}
            disabled={!!busy}
            onClick={() => void openAdd(k)}
            className={"rounded-pill px-4 py-2 text-sm font-bold disabled:opacity-50 " + (addNet === k ? "bg-ink text-white" : "bg-white ring-1 ring-line")}
          >
            {NET_NAMES[k]}
          </button>
        ))}
      </div>
      {addNet && (
        <div className="mt-2">
          {fresh.length === 0 && <p className="py-2 text-xs text-ink/60">Moolre has no more {NET_NAMES[addNet]} packages to add.</p>}
          {fresh.length > 0 && (
            <>
              <button
                onClick={() => setTicks(ticks.length === fresh.length ? [] : fresh.map((b) => b.bundle))}
                className="py-1 text-xs font-bold text-gold underline"
              >
                {ticks.length === fresh.length ? "Untick all" : "Tick all " + fresh.length}
              </button>
              <div className="max-h-80 divide-y divide-line/70 overflow-y-auto rounded-xl border border-line px-3">
                {fresh.map((b) => (
                  <label key={b.bundle} className="flex items-center gap-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0"
                      checked={ticks.includes(b.bundle)}
                      onChange={(e) => setTicks(e.target.checked ? [...ticks, b.bundle] : ticks.filter((t) => t !== b.bundle))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-ink">{b.data}</span>
                      <span className="block text-[11px] text-ink/60">{[b.category, b.validity].filter(Boolean).join(", ")}</span>
                    </span>
                    <span className="font-bold text-ink">{CED} {f2(b.price)}</span>
                  </label>
                ))}
              </div>
              <button
                disabled={!!busy || ticks.length === 0}
                onClick={() => void addTicked()}
                className="mt-3 w-full rounded-pill bg-gold px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy === "add" ? "Adding..." : "Put " + ticks.length + " on sale"}
              </button>
            </>
          )}
        </div>
      )}

      <button onClick={() => setOpen(!open)} className="mt-3 text-xs font-bold text-gold underline">
        {open ? "Hide" : "Show"} Moolre links ({linked} of {info.packages.length})
      </button>
      {open && (
        <div className="mt-2 divide-y divide-line/70">
          {info.packages.map((p: any) => {
            const choices = bundles.filter((b) => b.network === netOf(p.network)).sort((a, b) => a.price - b.price);
            const mp = p.moolre_price === null ? null : Number(p.moolre_price);
            return (
              <div key={p.variant_id} className={"py-2.5 text-sm " + (p.active ? "" : "opacity-60")}>
                <p className="font-bold text-ink">
                  {p.name} <span className="font-semibold text-ink/60">({CED} {f2(p.price)})</span>
                </p>
                <p className={"text-xs " + (p.moolre_bundle ? "text-ink/70" : "font-bold text-red-700")}>
                  {p.moolre_bundle
                    ? "Moolre: " + p.moolre_data + ". Customer pays " + CED + " " + f2(mp) + ", vendor earns " + CED + " " + f2((Number(mp) * info.vendorPercent) / 100) + ", you get " + CED + " " + f2((Number(mp) * (5 - info.vendorPercent)) / 100) + " before charges."
                    : "Not linked"}
                </p>
                {choices.length > 0 && (
                  <select
                    aria-label={"Moolre bundle for " + p.name}
                    className="mt-1 w-full rounded-lg border border-line p-2 text-sm"
                    disabled={!!busy}
                    value={p.moolre_bundle || ""}
                    onChange={(e) => void link(p.variant_id, e.target.value)}
                  >
                    <option value="">Not linked</option>
                    {choices.map((b) => (
                      <option key={b.bundle} value={b.bundle}>
                        {CED + " " + f2(b.price) + " - " + b.data + " - " + b.category + " - " + b.validity}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
          {bundles.length === 0 && <p className="py-2 text-xs text-ink/60">Tap &quot;Test Moolre key&quot; to load the bundles you can choose from.</p>}
        </div>
      )}
    </div>
  );
}

// END OF FILE
