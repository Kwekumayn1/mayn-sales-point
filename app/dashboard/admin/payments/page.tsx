"use client";

import { useEffect, useState } from "react";

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

function Tick({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className={"flex items-center gap-2 text-sm font-semibold " + (ok ? "text-leaf" : "text-red-600")}>
      <span>{ok ? "✓" : "✗"}</span>
      <span>{label}</span>
    </li>
  );
}

export default function PaymentProviderPage() {
  const [info, setInfo] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const r = await api({ action: "get" });
    if (r.error) setMsg("Error: " + r.error);
    else setInfo(r);
  }

  useEffect(() => {
    void load();
  }, []);

  async function choose(provider: "moolre" | "payswitch") {
    const ask =
      provider === "payswitch"
        ? "Switch ALL new payments to PaySwitch? Website checkout, wallet top-ups, own products, USSD session packs and USSD MoMo prompts will use PaySwitch from now on. Payments already started on Moolre still finish on Moolre."
        : "Switch ALL new payments back to Moolre? Payments already started on PaySwitch still finish on PaySwitch.";
    if (!window.confirm(ask)) return;
    setBusy("set");
    const r = await api({ action: "set", provider });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : "Done. New payments now go to " + (provider === "payswitch" ? "PaySwitch" : "Moolre") + ".");
    await load();
  }

  async function test() {
    setBusy("test");
    const r = await api({ action: "test" });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : (r.ok ? "✓ " : "✗ ") + r.text);
  }

  async function sweep() {
    setBusy("sweep");
    const r = await api({ action: "sweep" });
    setBusy("");
    if (r.error) setMsg("Error: " + r.error);
    else setMsg("Checked " + r.checked + " PaySwitch payment(s)." + (r.results && r.results.length ? "\n" + r.results.join("\n") : ""));
    await load();
  }

  const btn = "rounded-pill px-4 py-2 text-sm font-bold disabled:opacity-50";
  const active = info ? info.active : "";
  const s = info ? info.setup : {};

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-black text-ink">Payment provider</h1>
      <p className="mt-1 text-sm text-ink/60">
        Choose who collects Mobile Money for every new payment on the site and on USSD.
      </p>

      {!info && <p className="mt-6 text-sm text-ink/60">Loading...</p>}

      {info && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className={"rounded-2xl border-2 bg-white p-4 " + (active === "moolre" ? "border-leaf" : "border-line")}>
              <p className="text-xs text-ink/50">Provider</p>
              <p className="text-xl font-black">Moolre</p>
              <p className={"mt-1 text-sm font-bold " + (active === "moolre" ? "text-leaf" : "text-ink/40")}>
                {active === "moolre" ? "ACTIVE" : "Not active"}
              </p>
              {active !== "moolre" && (
                <button className={btn + " mt-3 bg-ink text-white"} disabled={!!busy} onClick={() => choose("moolre")}>
                  Use Moolre
                </button>
              )}
            </div>
            <div className={"rounded-2xl border-2 bg-white p-4 " + (active === "payswitch" ? "border-leaf" : "border-line")}>
              <p className="text-xs text-ink/50">Provider</p>
              <p className="text-xl font-black">PaySwitch</p>
              <p className={"mt-1 text-sm font-bold " + (active === "payswitch" ? "text-leaf" : "text-ink/40")}>
                {active === "payswitch" ? "ACTIVE" : "Not active"}
              </p>
              {active !== "payswitch" && (
                <button className={btn + " mt-3 bg-gold text-white"} disabled={!!busy || !info.ready} onClick={() => choose("payswitch")}>
                  Use PaySwitch
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-line bg-white p-4">
            <p className="text-sm font-bold text-ink">PaySwitch setup in Vercel</p>
            <ul className="mt-2 space-y-1">
              <Tick ok={!!s.merchant} label="PAYSWITCH_MERCHANT_ID" />
              <Tick ok={!!s.user} label="PAYSWITCH_API_USER" />
              <Tick ok={!!s.key} label="PAYSWITCH_API_KEY" />
              <Tick ok={!!s.site} label="SITE_URL" />
            </ul>
            <p className="mt-2 text-xs text-ink/60">
              Mode: {s.test ? "TEST (test.theteller.net)" : "LIVE"}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={btn + " bg-white ring-1 ring-line"} disabled={!!busy || !info.ready} onClick={test}>
                {busy === "test" ? "Testing..." : "Test PaySwitch keys"}
              </button>
              <button className={btn + " bg-white ring-1 ring-line"} disabled={!!busy} onClick={sweep}>
                {busy === "sweep" ? "Checking..." : "Re-check pending PaySwitch payments"}
              </button>
            </div>
          </div>

          {msg && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-paper px-3 py-2 text-sm font-semibold text-ink">{msg}</p>}

          <div className="mt-5 rounded-2xl border border-line bg-white p-4">
            <p className="text-sm font-bold text-ink">Latest PaySwitch payments</p>
            {info.recent.length === 0 && <p className="mt-2 text-sm text-ink/50">None yet.</p>}
            <ul className="mt-2 divide-y divide-line">
              {info.recent.map((r: any) => (
                <li key={r.transaction_id} className="py-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="font-bold">{r.reference}</span>
                    <span
                      className={
                        "font-bold " + (r.status === "approved" ? "text-leaf" : r.status === "failed" ? "text-red-600" : "text-amber-600")
                      }
                    >
                      {r.status === "approved" ? "Paid" : r.status === "failed" ? "Failed" : "Waiting"}
                    </span>
                  </div>
                  <div className="text-xs text-ink/60">
                    GHS {Number(r.amount).toFixed(2)} | {r.kind === "prompt" ? "USSD prompt" : "Payment page"}
                    {r.payer ? " | " + r.payer : ""} | {new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Africa/Accra" })}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

// END OF FILE
  
