"use client";

import { useEffect, useState } from "react";

// Actions on a queued MTN order (shown 7 hours after it was queued):
//   Replace number  -> cancel at Justice and resend the same order to another MTN number
//   Request refund  -> admin cancels at Justice, takes back every share and refunds the payer
// Orders whose customer got a payment SMS need that SMS code first (customer consent).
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
  refundPossible?: boolean;
  onDone: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<"" | "replace" | "refund">("");
  const [code, setCode] = useState("");
  const [codeOk, setCodeOk] = useState(false);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [reason, setReason] = useState("");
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

  const opensAt = props.queuedAt ? new Date(props.queuedAt).getTime() + WAIT_MS : 0;
  const rejected =
    st === "rejected" ? (
      <p className="mt-2 text-xs font-bold text-red-700">Refund rejected{props.refundNote ? ": " + props.refundNote : "."}</p>
    ) : null;

  if (opensAt > now) {
    const mins = Math.ceil((opensAt - now) / 60000);
    return (
      <div>
        {flag}
        {rejected}
        <p className="mt-2 rounded-lg bg-white p-2 text-xs font-semibold text-ink">
          Many queued orders clear by themselves. Replace number and refund open at {clock(opensAt)} (in {mins} min) if
          it is still queued.
        </p>
      </div>
    );
  }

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

  async function doRefund() {
    setMsg(null);
    if (reason.trim().length < 3) return setMsg({ ok: false, text: "Type the reason for the refund. Your uplines will see it." });
    if (
      !window.confirm(
        "Refund this order?\n\nThe order is cancelled at once and the profit you and your uplines earned on it is taken back from your wallets now."
      )
    )
      return;
    setBusy(true);
    try {
      const j = await post("/api/orders/refund", { order_number: props.orderNumber, code, reason });
      setMsg({ ok: !!j.ok, text: String(j.message || "Something went wrong. Please try again.") });
      if (j.ok) props.onDone();
    } catch (e) {
      setMsg({ ok: false, text: "Network problem. Please try again." });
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
        {rejected}
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={() => setMode("replace")} className={btn + " bg-amber-500"}>
            Replace number
          </button>
          {props.refundPossible ? (
            <button onClick={() => setMode("refund")} className={btn + " bg-red-600"}>
              Request refund
            </button>
          ) : null}
        </div>
        {!props.refundPossible ? (
          <p className="mt-2 text-xs font-semibold text-ink">
            Cash refund isn&apos;t available for this order. You can replace the number instead.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-ink">
      {!unlocked ? (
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
      ) : mode === "replace" ? (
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
      ) : (
        <>
          <p className="text-xs font-bold">Request a cash refund</p>
          <p className="text-xs text-ink/70">
            The order is cancelled straight away and the profit earned on it is taken back from you and your uplines.
            The admin then sends the order price to the number that paid (Buy for Customer orders go back to your
            purchase wallet at once).
          </p>
          <textarea
            rows={2}
            value={reason}
            onChange={(e: any) => setReason(e.target.value)}
            placeholder="Reason, e.g. Customer can't wait any longer"
            className={field}
          />
          {message}
          <div className="flex gap-2">
            <button onClick={() => void doRefund()} disabled={busy} className={btn + " bg-red-600"}>
              {busy ? "Sending..." : "Request refund"}
            </button>
            {closeBtn}
          </div>
        </>
      )}
    </div>
  );
}

// END OF FILE
