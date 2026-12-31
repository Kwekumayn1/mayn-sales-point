"use client";

// "Did it reach the phone?" - the latest SMS and Moolre's own delivery answer
import { useEffect, useState } from "react";

const kind = (l: string) =>
  l.startsWith("paid-") ? "After purchase, " + l.slice(5)
  : l.startsWith("vd-") ? "Vendor: delivered"
  : l.startsWith("vq-") ? "Vendor: queued"
  : l.startsWith("wl-") ? "Wallet loaded"
  : l.startsWith("ad:") ? "Customer ad"
  : l.startsWith("route:A") ? "Test A (Telecel route)"
  : l.startsWith("route:B") ? "Test B (MTN route)"
  : l.startsWith("bc:") ? "Broadcast or test"
  : l.startsWith("code-") ? "Order code"
  : l.startsWith("ussd") ? "USSD sessions"
  : "Other";

function result(r: any): { text: string; tone: string } {
  if (r.status === null || r.status === undefined) {
    return r.checked_at
      ? { text: "Moolre has no answer yet", tone: "text-amber-800" }
      : { text: "Not checked yet", tone: "text-ink/60" };
  }
  // Seen in real use: 1 = still on the way, 2 = reached the phone
  if (Number(r.status) === 2) return { text: "Delivered", tone: "text-green-800" };
  if (!Number(r.delivered)) return { text: "Sent, not delivered yet", tone: "text-amber-800" };
  return { text: "Moolre status " + r.status, tone: "text-amber-800" };
}

export default function SmsDelivery() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [route, setRoute] = useState("TELECEL");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");

  async function send(body: any) {
    setBusy(true);
    setErr("");
    setNote("");
    let j: any = { error: "Could not reach the server." };
    try {
      j = await (
        await fetch("/api/admin/sms-delivery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      ).json();
    } catch {
      // the message above is shown
    }
    setBusy(false);
    if (j.error) return setErr(j.error);
    if (j.answers) {
      setNote(j.answers.map((a: any) => "Test " + a.letter + ": " + (a.ok ? "accepted by Moolre" : "refused, " + a.reply)).join(". ") + ". Wait 2 minutes, then tap Check now.");
      return void load(false);
    }
    setRows(j.rows);
    setRoute(j.route);
    setNote("All SMS now use the " + (j.route === "MTN" ? "MTN" : "Telecel") + " route.");
  }

  async function load(ask: boolean) {
    setBusy(true);
    setErr("");
    try {
      const j = await (await fetch("/api/admin/sms-delivery", { method: ask ? "POST" : "GET", cache: "no-store" })).json();
      if (j.error) setErr(j.error);
      else {
        setRows(j.rows);
        setRoute(j.route || "TELECEL");
      }
    } catch {
      setErr("Could not reach the server.");
    }
    setBusy(false);
  }
  useEffect(() => {
    void load(false);
  }, []);

  return (
    <section className="mt-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg text-indigo">Did the SMS arrive?</h3>
        <button
          disabled={busy}
          onClick={() => void load(true)}
          className="shrink-0 rounded-pill bg-ink px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "Checking..." : "Check now"}
        </button>
      </div>
      <p className="mt-1 text-xs text-ink/60">The latest 20 SMS, with the answer from Moolre. Checking is free.</p>
      {err && <p className="mt-2 text-sm font-semibold text-red-700">{err}</p>}
      <div className="mt-3 rounded-xl bg-ink/5 p-3">
        <p className="text-sm font-bold text-ink">Test both routes</p>
        <p className="text-xs text-ink/70">Sends 2 SMS to your number, one by each route (2 credits).</p>
        <div className="mt-2 flex gap-2">
          <input
            aria-label="Number for the route test"
            inputMode="tel"
            placeholder="0241234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2.5 text-base"
          />
          <button disabled={busy || !phone.trim()} onClick={() => void send({ action: "routes", phone })} className="shrink-0 rounded-xl bg-ink px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">
            Test
          </button>
        </div>
        <p className="mt-3 text-xs font-bold text-ink/70">Route used for all SMS</p>
        <div className="mt-1 flex gap-2">
          {[["TELECEL", "Telecel"], ["MTN", "MTN"]].map(([k, l]) => (
            <button
              key={k}
              disabled={busy || route === k}
              aria-pressed={route === k}
              onClick={() => void send({ action: "use", route: k })}
              className={"rounded-pill px-4 py-2 text-sm font-bold " + (route === k ? "bg-ink text-white" : "bg-white ring-1 ring-line disabled:opacity-50")}
            >
              {l}
            </button>
          ))}
        </div>
        {note && <p role="status" className="mt-2 text-sm font-semibold text-ink">{note}</p>}
      </div>
      {rows && rows.length === 0 && <p className="mt-3 text-sm text-ink/60">SMS sent from now on will show here.</p>}
      <div className="mt-2 divide-y divide-line">
        {(rows || []).map((r) => {
          const s = result(r);
          return (
            <div key={r.ref} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-bold text-ink">{"0" + String(r.phone).replace(/\D/g, "").slice(-9)}</p>
                <p className="truncate text-xs text-ink/60">
                  {kind(String(r.label || ""))}, {new Date(r.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <p className={"shrink-0 text-right text-xs font-bold " + s.tone}>{s.text}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// END OF FILE
