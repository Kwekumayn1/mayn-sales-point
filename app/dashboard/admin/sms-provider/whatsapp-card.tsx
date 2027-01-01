"use client";

// WhatsApp through Moolre: is it connected, which templates are approved, test, and the paid-order switch
import { useCallback, useEffect, useState } from "react";

const input = "w-full rounded-xl border border-line bg-white px-3 py-3 text-base";
const btn = "rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white disabled:opacity-50";

export default function WhatsappCard() {
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [pick, setPick] = useState("");
  const [vals, setVals] = useState<string[]>([]);
  const [phone, setPhone] = useState("");

  const act = useCallback(async (name: string, body: any, good: string) => {
    setBusy(name);
    setMsg(null);
    let j: any = { error: "Could not reach the server." };
    try {
      j = await (
        await fetch("/api/admin/whatsapp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      ).json();
    } catch {
      // the message above is shown
    }
    setBusy("");
    if (j.error) return setMsg({ bad: true, text: j.error });
    setD(j);
    if (good) setMsg({ bad: false, text: good });
  }, []);
  useEffect(() => {
    void act("load", { action: "status" }, "");
  }, [act]);

  const t = d && d.templates.find((x: any) => x.name + "|" + x.language === pick);
  const label = (m: any) => (String(m.label).startsWith("paid-") ? String(m.label).slice(5) : "Test");
  return (
    <section className="mt-5 rounded-2xl border border-line bg-white p-5">
      <h2 className="font-display text-lg text-indigo">WhatsApp (Moolre)</h2>
      {!d && busy && <div className="mt-3 h-16 animate-pulse rounded-xl bg-line/60" />}
      {d && d.paused && (
        <div className="mt-2 rounded-xl bg-amber-50 p-3">
          <p className="text-sm font-bold text-amber-900">WhatsApp is paused. Nothing is sent to Moolre, not even tests or status checks.</p>
          <button
            className={btn + " mt-2"}
            disabled={!!busy}
            onClick={() => {
              if (!window.confirm("Resume WhatsApp? Only do this once Moolre has activated WhatsApp on your account.")) return;
              void act("pause", { action: "pause", on: false }, "WhatsApp resumed.");
            }}
          >
            {busy === "pause" ? "Resuming..." : "Resume WhatsApp"}
          </button>
        </div>
      )}
      {d && !d.paused && (
        <p className={"mt-1 text-sm font-bold " + (d.connected ? "text-green-800" : "text-amber-900")}>
          {d.missing ? "Not connected: add MOOLRE_WHATSAPP_KEY in Vercel." : d.connected ? "Connected" : "Moolre said: " + d.message}
        </p>
      )}
      {d && !d.paused && (
        <button className="mt-2 rounded-pill bg-white px-3 py-2 text-xs font-bold ring-1 ring-line" disabled={!!busy} onClick={() => void act("pause", { action: "pause", on: true }, "WhatsApp paused.")}>
          {busy === "pause" ? "Pausing..." : "Pause all WhatsApp"}
        </button>
      )}
      {d && !d.missing && !d.paused && (
        <>
          <p className="mt-4 text-sm font-bold text-ink">Your templates</p>
          {d.templates.length === 0 && <p className="text-sm text-ink/70">No template yet. Create one in Moolre, then come back.</p>}
          <div className="mt-1 divide-y divide-line">
            {d.templates.map((x: any) => (
              <label key={x.name + x.language} className="flex items-center gap-3 py-2.5 text-sm">
                <input
                  type="radio"
                  name="wa-template"
                  className="h-5 w-5"
                  disabled={x.status !== "APPROVED"}
                  checked={pick === x.name + "|" + x.language}
                  onChange={() => {
                    setPick(x.name + "|" + x.language);
                    setVals(x.placeholders.map(() => ""));
                  }}
                />
                <span className="min-w-0 flex-1 truncate font-bold text-ink">{x.name}</span>
                <span className={"text-xs font-bold " + (x.status === "APPROVED" ? "text-green-800" : x.status === "REJECTED" ? "text-red-700" : "text-amber-900")}>
                  {x.status.charAt(0) + x.status.slice(1).toLowerCase()}
                </span>
              </label>
            ))}
          </div>
          {t && (
            <div className="mt-3 grid gap-2">
              {t.placeholders.map((_: string, i: number) => (
                <input
                  key={i}
                  aria-label={"Blank " + (i + 1)}
                  placeholder={"What to put in {{" + (i + 1) + "}}"}
                  className={input}
                  value={vals[i] || ""}
                  onChange={(e) => setVals(vals.map((v, k) => (k === i ? e.target.value : v)))}
                />
              ))}
              <input aria-label="WhatsApp number" inputMode="tel" placeholder="Your WhatsApp number" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button className={btn} disabled={!!busy || !phone.trim()} onClick={() => void act("test", { action: "test", template: pick, values: vals, phone }, "Accepted by Moolre. Check your WhatsApp.")}>
                {busy === "test" ? "Sending..." : "Send test"}
              </button>
            </div>
          )}
          <div className="mt-4 rounded-xl bg-ink/5 p-3">
            <p className="text-sm font-bold text-ink">After-purchase message on WhatsApp: {d.paidOn ? "ON" : "OFF"}</p>
            <p className="text-xs text-ink/70">Sent as well as the SMS. Each one is charged by WhatsApp.{d.paidOn ? " Template: " + d.paidTemplate.split("|")[0] : ""}</p>
            <button
              className={btn + " mt-2"}
              disabled={!!busy || (!d.paidOn && !pick)}
              onClick={() => {
                if (!d.paidOn && !window.confirm("Send this WhatsApp to every customer after they pay? WhatsApp charges you for each one.")) return;
                void act("paid", { action: "paid", on: !d.paidOn, template: pick }, d.paidOn ? "Turned off." : "Turned on.");
              }}
            >
              {d.paidOn ? "Turn off" : pick ? "Turn on" : "Choose a template first"}
            </button>
          </div>
          {d.messages.length > 0 && (
            <>
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm font-bold text-ink">Latest messages</p>
                <button className="rounded-pill bg-white px-3 py-2 text-xs font-bold ring-1 ring-line" disabled={!!busy} onClick={() => void act("check", { action: "check" }, "")}>
                  {busy === "check" ? "Checking..." : "Check now"}
                </button>
              </div>
              <div className="divide-y divide-line">
                {d.messages.map((m: any) => (
                  <p key={m.ref} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="text-ink">{"0" + String(m.phone).slice(-9)}, {label(m)}</span>
                    <span className="font-bold text-ink/80">{m.status}</span>
                  </p>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {msg && (
        <p role="status" className={"mt-3 rounded-xl px-3 py-2 text-sm font-semibold " + (msg.bad ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800")}>{msg.text}</p>
      )}
    </section>
  );
}

// END OF FILE
