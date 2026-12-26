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
  const [origin, setOrigin] = useState("");

  async function load() {
    const r = await api({ action: "get" });
    if (r.error) setMsg("Error: " + r.error);
    else setInfo(r);
  }

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, []);

  type P = "moolre" | "payswitch" | "paystack" | "yebeck";
  const label = (p: P) => (p === "payswitch" ? "PaySwitch" : p === "paystack" ? "Paystack" : p === "yebeck" ? "Yebeck" : "Moolre");
  const asP = (v: any): P => (v === "payswitch" ? "payswitch" : v === "paystack" ? "paystack" : v === "yebeck" ? "yebeck" : "moolre");
  const canUse = (p: P) => (p === "payswitch" ? !!info.ready : p === "paystack" ? !!info.paystackReady : p === "yebeck" ? !!info.yebeckReady : true);

  // Change one or both channels. Payments already started finish where they started.
  async function choose(web: P, ussd: P) {
    const ask =
      "Set new payments to:\n\nWebsite payments: " +
      label(web) +
      "\n(store checkout, wallet top-ups, own products, USSD session packs)\n\nUSSD MoMo prompts: " +
      label(ussd) +
      "\n\nPayments already started finish with the provider they started on.";
    if (!window.confirm(ask)) return;
    setBusy("set");
    const r = await api({ action: "set", web, ussd });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : "Done. Website: " + label(r.web) + " | USSD: " + label(r.ussd) + ".");
    await load();
  }

  async function test() {
    setBusy("test");
    const r = await api({ action: "test" });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : (r.ok ? "✓ " : "✗ ") + r.text);
  }

  async function testPaystack() {
    setBusy("test_paystack");
    const r = await api({ action: "test_paystack" });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : (r.ok ? "\u2713 " : "\u2717 ") + r.text);
  }

  async function testYebeck() {
    setBusy("test_yebeck");
    const r = await api({ action: "test_yebeck" });
    setBusy("");
    setMsg(r.error ? "Error: " + r.error : (r.ok ? "\u2713 " : "\u2717 ") + r.text);
  }

  async function sweep() {
    setBusy("sweep");
    const r = await api({ action: "sweep" });
    setBusy("");
    if (r.error) setMsg("Error: " + r.error);
    else setMsg("Checked " + r.checked + " payment(s)." + (r.results && r.results.length ? "\n" + r.results.join("\n") : ""));
    await load();
  }

  const btn = "rounded-pill px-4 py-2 text-sm font-bold disabled:opacity-50";
  const web: P = asP(info && info.web);
  const ussd: P = asP(info && info.ussd);
  const presets: { web: P; ussd: P; text: string }[] = [
    { web: "moolre", ussd: "moolre", text: "Moolre for all" },
    { web: "payswitch", ussd: "payswitch", text: "PaySwitch for all" },
    { web: "paystack", ussd: "paystack", text: "Paystack for all" },
    { web: "yebeck", ussd: "yebeck", text: "Yebeck for all" },
    { web: "yebeck", ussd: "payswitch", text: "Yebeck website + PaySwitch USSD" },
    { web: "payswitch", ussd: "yebeck", text: "PaySwitch website + Yebeck USSD" },
    { web: "payswitch", ussd: "moolre", text: "PaySwitch website + Moolre USSD" },
    { web: "paystack", ussd: "moolre", text: "Paystack website + Moolre USSD" },
    { web: "payswitch", ussd: "paystack", text: "PaySwitch website + Paystack USSD" },
    { web: "moolre", ussd: "payswitch", text: "Moolre website + PaySwitch USSD" },
    { web: "moolre", ussd: "paystack", text: "Moolre website + Paystack USSD" },
  ];
  const s = info ? info.setup : {};

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-black text-ink">Payment provider</h1>
      <p className="mt-1 text-sm text-ink/60">
        Choose who collects Mobile Money: one provider for website payments and one for USSD prompts, or the same for both.
      </p>

      {!info && <p className="mt-6 text-sm text-ink/60">Loading...</p>}

      {info && (
        <>
          <div className="mt-5 flex flex-col gap-3">
            {(
              [
                ["web", "Website payments", "Store checkout, wallet top-ups, own products, USSD session packs"],
                ["ussd", "USSD MoMo prompts", "The payment prompt customers get after buying on USSD"],
              ] as const
            ).map(([ch, title, sub]) => {
              const now: P = ch === "web" ? web : ussd;
              return (
                <div key={ch} className="rounded-2xl border border-line bg-white p-4">
                  <p className="text-base font-black text-ink">{title}</p>
                  <p className="text-xs text-ink/55">{sub}</p>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(["moolre", "payswitch", "paystack", "yebeck"] as const).map((pv) => {
                      const on = now === pv;
                      return (
                        <button
                          key={pv}
                          disabled={!!busy || on || !canUse(pv)}
                          onClick={() => (ch === "web" ? choose(pv, ussd) : choose(web, pv))}
                          className={
                            "rounded-2xl border-2 py-3 text-sm font-extrabold disabled:cursor-default " +
                            (on ? "border-leaf bg-paper text-leaf" : "border-line bg-white text-ink disabled:opacity-50")
                          }
                        >
                          {label(pv)}
                          <span className="block text-[11px] font-bold">{on ? "ACTIVE" : "Tap to use"}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-sm font-bold text-ink">Quick choices</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {presets.map((pr) => {
                  const on = pr.web === web && pr.ussd === ussd;
                  return (
                    <button
                      key={pr.text}
                      disabled={!!busy || on || !canUse(pr.web) || !canUse(pr.ussd)}
                      onClick={() => choose(pr.web, pr.ussd)}
                      className={
                        "rounded-pill px-3 py-2 text-xs font-extrabold " +
                        (on ? "bg-leaf text-white" : "bg-paper text-ink ring-1 ring-line disabled:opacity-50")
                      }
                    >
                      {on ? "\u2713 " : ""}
                      {pr.text}
                    </button>
                  );
                })}
              </div>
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
                {busy === "sweep" ? "Checking..." : "Re-check pending payments"}
              </button>
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-line bg-white p-4">
            <p className="text-sm font-bold text-ink">Paystack setup in Vercel</p>
            <ul className="mt-2 space-y-1">
              <Tick ok={!!s.paystackKey} label="PAYSTACK_SECRET_KEY (or PAYSTACK_LIVE_SECRET_KEY)" />
              <Tick ok={!!s.site} label="SITE_URL" />
            </ul>
            <p className="mt-2 text-xs text-ink/60">
              Mode: {s.paystackMode === "live" ? "LIVE" : s.paystackMode === "test" ? "TEST (sk_test key)" : "-"}
            </p>
            <p className="mt-2 break-all text-xs text-ink/60">
              Webhook URL to paste in Paystack (Settings &gt; API Keys &amp; Webhooks):{" "}
              <span className="font-bold text-ink">
                {origin}/api/paystack/webhook
              </span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={btn + " bg-white ring-1 ring-line"} disabled={!!busy || !info.paystackReady} onClick={testPaystack}>
                {busy === "test_paystack" ? "Testing..." : "Test Paystack key"}
              </button>
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-line bg-white p-4">
            <p className="text-sm font-bold text-ink">Yebeck setup in Vercel</p>
            <ul className="mt-2 space-y-1">
              <Tick ok={s.yebeckMode === "live"} label="YEBECK_SECRET_KEY (live key, starts with ybk_live_)" />
              <Tick ok={!!s.yebeckWebhook} label="YEBECK_WEBHOOK_SECRET" />
              <Tick ok={!!s.site} label="SITE_URL" />
            </ul>
            <p className="mt-2 text-xs text-ink/60">
              Mode: {s.yebeckMode === "live" ? "LIVE" : s.yebeckMode === "test" ? "TEST key (cannot be switched on for customers)" : "-"}
            </p>
            <p className="mt-2 break-all text-xs text-ink/60">
              Webhook URL to paste in Yebeck (Settings &gt; Webhook endpoint):{" "}
              <span className="font-bold text-ink">{origin}/api/yebeck/webhook</span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={btn + " bg-white ring-1 ring-line"} disabled={!!busy || !s.yebeckMode} onClick={testYebeck}>
                {busy === "test_yebeck" ? "Testing..." : "Test Yebeck key"}
              </button>
            </div>
          </div>

          {msg && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-paper px-3 py-2 text-sm font-semibold text-ink">{msg}</p>}

          <div className="mt-5 rounded-2xl border border-line bg-white p-4">
            <p className="text-sm font-bold text-ink">Latest PaySwitch, Paystack and Yebeck payments</p>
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
                    {String(r.transaction_id).indexOf("PSK-") === 0 ? "Paystack" : String(r.transaction_id).indexOf("YBK-") === 0 ? "Yebeck" : "PaySwitch"} | GHS {Number(r.amount).toFixed(2)} |{" "}
                    {r.kind === "prompt" ? "USSD prompt" : "Payment page"}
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
  
