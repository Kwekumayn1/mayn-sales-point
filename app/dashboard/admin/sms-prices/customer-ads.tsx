"use client";

// Ads to customers: each one gets the USSD code and store link of the vendor they last bought from
import { useCallback, useEffect, useMemo, useState } from "react";
import { adText } from "@/lib/sms/ad-text";

const PRESETS: [string, string][] = [
  ["New year delivery", "Delivery begins at 12:00am on 1st Jan for all paid orders. Buy through {vendors_ussd} or {vendors_link}"],
  ["Everyday ad", "Need data or talktime? Buy anytime, day or night. Dial {vendors_ussd} or {vendors_link}"],
  ["Prices ad", "Good prices on data today! Buy through {vendors_ussd} or {vendors_link}. Help: {vendor_phone}"],
];
const TAGS = ["{vendors_ussd}", "{vendors_link}", "{vendor_phone}"];
const local = (p: string) => "0" + String(p).slice(-9);

async function post(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/customer-ads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

export default function CustomerAds() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [receivers, setReceivers] = useState(false);
  const [phone, setPhone] = useState("");
  const [find, setFind] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);

  const load = useCallback(async (rec: boolean) => {
    try {
      const j = await (await fetch("/api/admin/customer-ads" + (rec ? "?receivers=1" : ""), { cache: "no-store" })).json();
      if (j.error) return setErr(j.error);
      setErr("");
      setD(j);
      setText((t) => t || j.text || PRESETS[0][1]);
    } catch {
      setErr("Could not load the customers. Check your connection.");
    }
  }, []);
  useEffect(() => {
    void load(receivers);
  }, [load, receivers]);

  // While an ad is going out, follow it
  const running = !!d && d.ads.some((a: any) => a.state === "sending");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => document.visibilityState === "visible" && void load(receivers), 20000);
    return () => clearInterval(t);
  }, [running, load, receivers]);

  const made = useMemo(() => (d ? d.rows.map((r: any) => ({ r, t: adText(text, r, d.ussd, d.site) })) : []), [d, text]);
  const problem = (made.find((m: any) => m.t.problem) || { t: { problem: "" } }).t.problem;
  const linkless = made.filter((m: any) => m.t.linkless).length;
  const longest = made.reduce((a: number, m: any) => Math.max(a, m.t.text.length), 0);
  const sample = made.find((m: any) => !m.t.linkless) || made[0];
  const q = find.trim().toLowerCase();
  const shown = made.filter((m: any) => !q || (local(m.r.phone) + " " + m.r.code + " " + (m.r.name || "")).toLowerCase().includes(q)).slice(0, 30);
  const short = d && d.credit !== null && d.credit < made.length;
  const open = d && d.ads.find((a: any) => a.state === "sending" || a.state === "paused");

  async function act(name: string, body: any, good: (j: any) => string) {
    setBusy(name);
    setMsg(null);
    const j = await post(body);
    setBusy("");
    setMsg({ bad: !!j.error, text: j.error || good(j) });
    if (!j.error) await load(receivers);
  }

  const box = "mt-4 rounded-2xl border border-line bg-white p-5";
  const pill = "rounded-pill px-3 py-2 text-xs font-bold ring-1 ring-line bg-white disabled:opacity-50";
  return (
    <div>
      <h2 className="mt-8 font-display text-xl text-indigo">Ads to customers</h2>
      <p className="mt-1 text-sm text-ink/70">
        One SMS to every customer with a paid order, with the code and link of the vendor they last bought from. Numbers
        that belong to vendor accounts are left out.
      </p>
      {err && <p className="mt-3 text-sm font-semibold text-red-700">{err}</p>}
      {!d && !err && <div className="mt-4 h-40 animate-pulse rounded-2xl bg-line/60" />}
      {d && (
        <>
          <section className={box}>
            <div className="grid grid-cols-3 gap-3">
              <div><p className="text-xs text-ink/70">Customers</p><p className="font-display text-2xl">{made.length.toLocaleString()}</p></div>
              <div><p className="text-xs text-ink/70">Vendors left out</p><p className="font-display text-2xl">{d.leftOut.toLocaleString()}</p></div>
              <div><p className="text-xs text-ink/70">Your SMS credit</p><p className={"font-display text-2xl " + (short ? "text-red-700" : "")}>{d.credit === null ? "?" : Number(d.credit).toLocaleString()}</p></div>
            </div>
            <label className="mt-3 flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={receivers} onChange={(e) => setReceivers(e.target.checked)} />
              <span>
                Add numbers that received data
                <span className="block text-xs text-ink/70">For orders where we do not know who paid, such as older orders and vendors&apos; wallet orders.</span>
              </span>
            </label>
          </section>

          <section className={box}>
            <p className="text-sm font-bold">Message</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {PRESETS.map(([name, body]) => (
                <button key={name} className={pill} onClick={() => setText(body)}>{name}</button>
              ))}
            </div>
            <textarea
              aria-label="Ad message"
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-line bg-white px-3 py-3 text-base"
            />
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink/70">Add:</span>
              {TAGS.map((t) => (
                <button key={t} className={pill} onClick={() => setText((x) => (x + " " + t).trim())}>{t}</button>
              ))}
            </div>
            {/\bmtn\b/i.test(text) && (
              <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
                The word MTN is taken out before sending, because networks block SMS that say it.
              </p>
            )}
            {problem ? (
              <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{problem}</p>
            ) : (
              <p className="mt-2 text-xs text-ink/70">
                Longest message: {longest} of 160. {linkless > 0 && linkless + " customers get the code only, because the vendor has no link or it is too long."}
              </p>
            )}
            {sample && (
              <div className="mt-3 rounded-2xl rounded-bl-md bg-ink/5 px-4 py-3">
                <p className="text-xs font-bold text-ink/70">Example: customer of {sample.r.name || "vendor"} (ID {sample.r.code})</p>
                <p className="mt-1 break-words text-sm text-ink">{sample.t.text}</p>
              </div>
            )}
            <button className={pill + " mt-3"} disabled={!!busy} onClick={() => void act("save", { action: "save", text }, () => "Message saved for next time.")}>
              {busy === "save" ? "Saving..." : "Save this message"}
            </button>
          </section>

          <section className={box}>
            <p className="text-sm font-bold">1. Test on your phone</p>
            <div className="mt-2 flex gap-2">
              <input
                aria-label="Your number"
                inputMode="tel"
                placeholder="0241234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-line px-3 py-3 text-base"
              />
              <button
                className="shrink-0 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                disabled={!!busy || !!problem || !sample || !phone.trim()}
                onClick={() => void act("test", { action: "test", text, phone, code: sample.r.code }, () => "Test sent. Check your phone, then look in \"Did the SMS arrive?\" below.")}
              >
                {busy === "test" ? "Sending..." : "Send test"}
              </button>
            </div>

            <p className="mt-5 text-sm font-bold">2. Send to customers</p>
            {short && (
              <p className="mt-1 text-sm font-semibold text-red-700">
                You need {made.length.toLocaleString()} SMS and have {Number(d.credit).toLocaleString()}. It will pause when the credit finishes, and you can continue after topping up.
              </p>
            )}
            <button
              className="mt-2 w-full rounded-pill bg-gold px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
              disabled={!!busy || !!problem || !made.length || !!open}
              onClick={() => {
                if (!window.confirm("Send this ad to " + made.length + " customers? It uses " + made.length + " SMS credits and cannot be undone.")) return;
                void act("send", { action: "send", text, receivers, expect: made.length }, (j) => "Started. " + j.total + " SMS are going out, some every minute.");
              }}
            >
              {busy === "send" ? "Starting..." : "Send to " + made.length.toLocaleString() + " customers"}
            </button>
            {msg && (
              <p role="status" className={"mt-3 rounded-xl px-3 py-2 text-sm font-semibold " + (msg.bad ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800")}>{msg.text}</p>
            )}
          </section>

          {d.ads.length > 0 && (
            <section className={box}>
              <p className="text-sm font-bold">Ads sent</p>
              <div className="mt-1 divide-y divide-line">
                {d.ads.map((a: any) => (
                  <div key={a.id} className="py-3 text-sm">
                    <p className="line-clamp-2 text-ink">{a.body}</p>
                    <p className="mt-1 text-xs text-ink/70">
                      {new Date(a.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. Sent {a.sent} of {a.total}. Reached the phone: {a.delivered}.
                    </p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/70">
                      <div className="h-full rounded-full bg-green-600 transition-all duration-700" style={{ width: (a.total ? (a.sent / a.total) * 100 : 0) + "%" }} />
                    </div>
                    {a.note && <p className="mt-1 text-xs font-semibold text-amber-900">{a.note}</p>}
                    {(a.state === "sending" || a.state === "paused") && (
                      <div className="mt-2 flex gap-2">
                        {a.state === "paused" && (
                          <button className={pill} disabled={!!busy} onClick={() => void act("go", { action: "continue", id: a.id }, () => "Continuing.")}>Continue</button>
                        )}
                        <button className={pill + " text-red-700"} disabled={!!busy} onClick={() => void act("stop", { action: "stop", id: a.id }, () => "Stopped. The rest will not be sent.")}>Stop</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className={box}>
            <button className="text-sm font-bold text-indigo underline" onClick={() => setShow(!show)}>
              {show ? "Hide the customers" : "See the customers and their vendors"}
            </button>
            {show && (
              <>
                <input
                  aria-label="Find a customer"
                  placeholder="Customer number, vendor name or ID"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  className="mt-3 w-full rounded-xl border border-line px-3 py-3 text-base"
                />
                <div className="mt-2 divide-y divide-line">
                  {shown.map((m: any) => (
                    <div key={m.r.phone} className="py-2.5 text-sm">
                      <p className="flex justify-between gap-3 font-bold text-ink">
                        <span>{local(m.r.phone)}</span>
                        <span className="truncate">{m.r.name || "Vendor"} (ID {m.r.code})</span>
                      </p>
                      <p className="text-xs text-ink/70">
                        Last bought {new Date(m.r.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, {m.r.order}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-ink/80">{m.t.text}</p>
                    </div>
                  ))}
                  {shown.length === 0 && <p className="py-3 text-sm text-ink/70">No customer matches.</p>}
                </div>
                <p className="mt-2 text-xs text-ink/70">Showing {shown.length}. Search to find others.</p>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// END OF FILE
