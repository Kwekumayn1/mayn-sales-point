"use client";

// Our own MoMo payment page for Yebeck (Yebeck has no hosted page of its own).
import { useEffect, useState } from "react";

const NETS: [string, string, string[]][] = [
  ["mtn", "MTN", ["024", "025", "053", "054", "055", "059"]],
  ["telecel", "Telecel", ["020", "050"]],
  ["at", "AT", ["026", "027", "056", "057"]],
];

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/yebeck/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { offline: true };
  }
}

export default function YebeckPayPage() {
  const [id, setId] = useState("");
  const [info, setInfo] = useState<any>(null);
  const [state, setState] = useState("loading"); // loading | ready | waiting | failed | paid | bad
  const [phone, setPhone] = useState("");
  const [net, setNet] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  function take(r: any) {
    if (r.id) {
      setId(r.id);
      // Keep the newest try in the address, so a refresh continues with it
      window.history.replaceState(null, "", "/pay/yebeck?t=" + r.id);
    }
    if (r.amount !== undefined) setInfo(r);
    if (r.state) setState(r.state);
    if (r.state === "paid") {
      const to = String(r.redirect || "");
      setTimeout(() => window.location.assign(to.indexOf("http") === 0 ? to : "/"), 1200);
    }
  }

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setId(t);
    (async () => {
      const r = await api({ action: "status", t });
      if (r.offline || r.error) {
        setErr(r.error || "No connection. Refresh the page.");
        setState("bad");
      } else take(r);
    })();
  }, []);

  // While waiting, ask every 5 seconds
  useEffect(() => {
    if (state !== "waiting" || !id) return;
    let stop = false;
    let timer: any = null;
    const tick = async () => {
      const r = await api({ action: "status", t: id, network: net });
      if (stop) return;
      if (!r.error && !r.offline) take(r);
      if (r.offline || r.error || r.state === "waiting") timer = setTimeout(tick, 5000);
    };
    timer = setTimeout(tick, 5000);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [state, id, net]);

  function typed(v: string) {
    const d = v.replace(/\D/g, "").slice(0, 12);
    setPhone(d);
    const hit = NETS.find((n) => n[2].indexOf(d.slice(0, 3)) !== -1);
    if (hit) setNet(hit[0]);
  }

  async function send(e: any) {
    e.preventDefault();
    if (busy) return;
    setErr("");
    setBusy(true);
    const r = await api({ action: "send", t: id, phone, network: net });
    setBusy(false);
    if (r.offline) {
      setErr("No connection. Refresh the page to see if the prompt was sent.");
      return;
    }
    if (r.error) setErr(r.error);
    if (r.state) take(r);
  }

  const amount = info ? "GHS " + Number(info.amount).toFixed(2) : "";

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-10">
      <h1 className="font-display text-2xl text-indigo">Pay with Mobile Money</h1>

      {state === "loading" && <p className="mt-6 text-sm text-ink/60">Loading...</p>}
      {state === "bad" && <p className="mt-6 text-base font-semibold text-red-600">{err}</p>}

      {info && (
        <div className="mt-5 rounded-2xl border border-line bg-white p-5">
          <p className="text-sm text-ink/60">Amount to pay</p>
          <p className="text-3xl font-black text-ink">{amount}</p>
          <p className="mt-1 text-xs text-ink/60">{info.reference}</p>

          {(state === "ready" || state === "failed") && (
            <form onSubmit={send} className="mt-5">
              {state === "failed" && !err && (
                <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
                  The payment did not go through. You can try again.
                </p>
              )}
              <label className="block text-sm font-bold text-ink" htmlFor="momo">
                MoMo number that will pay
              </label>
              <input
                id="momo"
                inputMode="numeric"
                autoComplete="tel"
                value={phone}
                onChange={(e: any) => typed(e.target.value)}
                placeholder="0XXXXXXXXX"
                className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-lg outline-none focus:border-indigo"
              />
              <p className="mt-3 text-sm font-bold text-ink">Network</p>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {NETS.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setNet(k)}
                    className={
                      "rounded-xl border-2 py-2 text-sm font-bold " +
                      (net === k ? "border-indigo bg-indigo/5 text-indigo" : "border-line text-ink")
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              {err && <p className="mt-3 text-sm font-semibold text-red-600">{err}</p>}
              <button
                disabled={busy || phone.length < 10 || !net}
                className="mt-4 w-full rounded-pill bg-indigo py-3 text-base font-extrabold text-white disabled:opacity-50"
              >
                {busy ? "Sending prompt..." : "Pay " + amount}
              </button>
            </form>
          )}

          {state === "waiting" && (
            <div className="mt-5 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="text-base font-bold">Approve the payment on your phone</p>
              <p className="mt-1">Enter your MoMo PIN when the prompt comes. Keep this page open.</p>
              <p className="mt-2">
                <b>MTN and no prompt?</b> Dial *170# and open My Approvals.
              </p>
            </div>
          )}

          {state === "paid" && (
            <p className="mt-5 text-lg font-bold text-leaf">{"\u2713"} Payment received. Taking you back...</p>
          )}
        </div>
      )}
    </main>
  );
}

// END OF FILE
