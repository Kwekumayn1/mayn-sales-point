"use client";

import { useEffect, useState } from "react";

// Actions on a queued MTN order:
//   Send as BMI     -> after the admin's waiting time: cancel the queue and send a smaller, faster package
//   Replace number  -> after 7 hours: cancel the queue and resend the same order to another MTN number
// Replacing needs the customer's SMS code first. BMI goes to the same number, so the vendor only
// confirms that the customer agreed to the smaller size.
const WAIT_MS = 7 * 60 * 60 * 1000;

function clock(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

async function post(url: string, body: any): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json().catch(() => ({}));
}

const btn = "rounded-pill px-4 py-2 text-xs font-extrabold text-white disabled:opacity-60";
const field = "w-full rounded-lg border border-line p-2 text-base";

export default function QueuedActions(props: {
  orderNumber: string;
  needsCode: boolean;
  queuedAt: string | null;
  refundStatus: string | null;
  refundNote: string | null;
  deliveredBefore?: boolean;
  size: number;
  bmi: { minutes: number; packs: Record<string, number> } | null;
  onDone: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<"" | "replace" | "bmi">("");
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [codeOk, setCodeOk] = useState(false);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // This number already received MTN data through MSP, so it should not need verification
  const flag = props.deliveredBefore ? (
    <p className="mt-2 rounded-lg border-2 border-red-600 bg-red-50 p-2 text-xs font-extrabold text-red-800">
      Kindly report this particular order to the admin, as this number has a delivered status on previous orders.
    </p>
  ) : null;

  const st = props.refundStatus || "";
  if (st === "pending" || st === "refunding") {
    return (
      <div>
        {flag}
        <p className="mt-2 rounded-lg bg-white p-2 text-xs font-bold text-ink">Refund requested. The admin will finish it.</p>
      </div>
    );
  }
  if (st === "sending") {
    return (
      <div>
        {flag}
        <p className="mt-2 rounded-lg bg-white p-2 text-xs font-bold text-ink">Refund approved. The admin is sending the money.</p>
      </div>
    );
  }

  const from = props.queuedAt ? new Date(props.queuedAt).getTime() : 0;
  const opensAt = from ? from + WAIT_MS : 0;
  const canReplace = opensAt <= now;
  const bmiGb = props.bmi && props.size ? Number(props.bmi.packs[props.size] || 0) : 0;
  const bmiAt = props.bmi && from ? from + props.bmi.minutes * 60000 : 0;
  const canBmi = bmiGb > 0 && bmiAt <= now;

  const unlocked = !props.needsCode || codeOk;

  function close() {
    setMode("");
    setMsg(null);
  }

  async function unlock() {
    setMsg(null);
    if (code.replace(/\D/g, "").length !== 6) return setMsg({ ok: false, text: "Enter the 6-digit code from the customer's payment SMS." });
    setBusy(true);
    try {
      const j = await post("/api/orders/replace", { action: "check_code", order_number: props.orderNumber, code });
      if (j.ok) setCodeOk(true);
      else setMsg({ ok: false, text: String(j.message || "Wrong code.") });
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    }
    setBusy(false);
  }

  async function doReplace() {
    setMsg(null);
    const da = a.replace(/\D/g, "");
    if (da.length !== 10) return setMsg({ ok: false, text: "Enter the new 10-digit MTN number, e.g. 0241234567." });
    if (da !== b.replace(/\D/g, "")) return setMsg({ ok: false, text: "The two numbers do not match. Please re-enter them." });
    if (!window.confirm("Replace this order's number with " + da + "? The queued order will be cancelled and resent to " + da + ".")) return;
    setBusy(true);
    try {
      const j = await post("/api/orders/replace", { order_number: props.orderNumber, phone: a, phone2: b, code });
      setMsg({ ok: !!j.ok, text: String(j.message || "Something went wrong. Please try again.") });
      if (j.ok) props.onDone();
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Please try again." });
    }
    setBusy(false);
  }

  async function doBmi() {
    setMsg(null);
    if (!agreed) return setMsg({ ok: false, text: "Ask your customer first, then tick the box." });
    setBusy(true);
    try {
      const j = await post("/api/orders/bmi", { action: "send", order_number: props.orderNumber, size: bmiGb });
      setMsg({ ok: !!j.ok, text: String(j.message || "Something went wrong. Please try again.") });
      if (j.ok) props.onDone();
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Refresh the page before trying again." });
    }
    setBusy(false);
  }

  const message = msg ? <p className={"text-xs font-semibold " + (msg.ok ? "text-green-700" : "text-red-700")}>{msg.text}</p> : null;
  const closeBtn = (
    <button onClick={close} disabled={busy} className="rounded-pill border border-line px-4 py-2 text-xs">
      Close
    </button>
  );

  if (!mode) {
    return (
      <div>
        {flag}
        {canBmi || canReplace ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {canBmi ? (
              <button onClick={() => setMode("bmi")} className={btn + " bg-indigo"}>
                Send as BMI ({bmiGb}GB)
              </button>
            ) : null}
            {canReplace ? (
              <button onClick={() => setMode("replace")} className={btn + " bg-amber-500"}>
                Replace number
              </button>
            ) : null}
          </div>
        ) : null}
        {!canReplace || (bmiGb > 0 && !canBmi) ? (
          <p className="mt-2 rounded-lg bg-white p-2 text-xs font-semibold text-ink">
            Many queued orders clear by themselves. If it is still queued:
            {bmiGb > 0 && !canBmi ? " BMI opens at " + clock(bmiAt) + "." : ""}
            {!canReplace ? " Replace number opens at " + clock(opensAt) + "." : ""}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-ink">
      {mode === "bmi" ? (
        <>
          <p className="text-sm font-extrabold">Can&apos;t wait for UP2U verification? Send it as BMI</p>
          <p className="text-xs">
            BMI is a private MTN package that skips the wait. It costs more, so this {props.size}GB order becomes{" "}
            <b>{bmiGb}GB</b>.
          </p>
          <ul className="list-disc space-y-1 pl-4 text-xs">
            <li>It arrives in several SMS: the data, plus a 50% bonus.</li>
            <li>Ask your customer to dial <b>*124#</b> before and after, and compare the MB.</li>
            <li>Once sent, it can&apos;t be changed.</li>
          </ul>
          <label className="flex items-start gap-2 text-xs font-bold">
            <input type="checkbox" className="mt-0.5" checked={agreed} onChange={(e: any) => setAgreed(e.target.checked)} />
            My customer agrees to receive {bmiGb}GB and has checked *124#.
          </label>
          {message}
          <div className="flex gap-2">
            <button onClick={() => void doBmi()} disabled={busy || !agreed || !bmiGb} className={btn + " bg-indigo"}>
              {busy ? "Sending..." : "Send " + bmiGb + "GB BMI"}
            </button>
            {closeBtn}
          </div>
        </>
      ) : !unlocked ? (
        <>
          <p className="text-xs font-bold">Customer&apos;s code</p>
          <p className="text-xs text-ink/70">Ask the customer for the 6-digit code in their payment SMS. It is only sent to the customer.</p>
          <input
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e: any) => setCode(e.target.value)}
            placeholder="6-digit code"
            className={field + " tracking-widest"}
          />
          {message}
          <div className="flex gap-2">
            <button onClick={() => void unlock()} disabled={busy} className={btn + " bg-amber-500"}>
              {busy ? "Checking..." : "Continue"}
            </button>
            {closeBtn}
          </div>
        </>
      ) : (
        <>
          <p className="text-xs font-bold">New MTN number for this order</p>
          <input inputMode="numeric" value={a} onChange={(e: any) => setA(e.target.value)} placeholder="New MTN number" className={field} />
          <input inputMode="numeric" value={b} onChange={(e: any) => setB(e.target.value)} placeholder="Enter the number again" className={field} />
          {message}
          <div className="flex gap-2">
            <button onClick={() => void doReplace()} disabled={busy} className={btn + " bg-amber-500"}>
              {busy ? "Replacing..." : "Replace now"}
            </button>
            {closeBtn}
          </div>
        </>
      )}
    </div>
  );
}

// END OF FILE
