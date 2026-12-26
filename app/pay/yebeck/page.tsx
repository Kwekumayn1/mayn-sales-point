"use client";

// Our own MoMo payment page for Yebeck (Yebeck has no hosted page of its own).
import { useEffect, useState } from "react";
import { cleanPhoneTyping, ghanaLocal, phoneProblem } from "@/lib/phone";

const NETS: { key: string; label: string; dot: string; starts: string[] }[] = [
  { key: "mtn", label: "MTN", dot: "#ffcb05", starts: ["024", "025", "053", "054", "055", "059"] },
  { key: "telecel", label: "Telecel", dot: "#e60000", starts: ["020", "050"] },
  { key: "at", label: "AT", dot: "#1d4ed8", starts: ["026", "027", "056", "057"] },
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

const spaced = (d: string) => d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6);

function Steps({ at }: { at: number }) {
  return (
    <div className="msp-rise mb-4 flex items-center justify-center gap-2 text-[11px] font-bold text-ink/50">
      {["Number", "Approve", "Done"].map((name, i) => {
        const n = i + 1;
        const done = n < at || at === 3;
        const now = n === at && !done;
        return (
          <span key={name} className="flex items-center gap-2">
            {i > 0 && <span className={"h-px w-6 " + (n <= at ? "bg-leaf" : "bg-line")} />}
            <span className={"flex items-center gap-1 " + (done ? "text-leaf" : now ? "text-ink" : "")}>
              <span
                className={
                  "flex h-5 w-5 items-center justify-center rounded-full text-[10px] " +
                  (done ? "bg-leaf text-white" : now ? "bg-gold text-white" : "bg-line text-ink/60")
                }
              >
                {done ? "\u2713" : n}
              </span>
              {name}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export default function YebeckPayPage() {
  const [id, setId] = useState("");
  const [info, setInfo] = useState<any>(null);
  const [state, setState] = useState("loading"); // loading | ready | waiting | failed | paid | bad
  const [phone, setPhone] = useState("");
  const [net, setNet] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0); // how long we have been waiting
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");

  const back = (r: any) => {
    const to = String((r && r.redirect) || "");
    return to.indexOf("http") === 0 ? to : "/";
  };

  function take(r: any) {
    if (r.id) {
      setId(r.id);
      // Keep the newest try in the address, so a refresh continues with it
      window.history.replaceState(null, "", "/pay/yebeck?t=" + r.id);
    }
    if (r.amount !== undefined) setInfo(r);
    if (r.state) setState(r.state);
    if (r.state === "paid") setTimeout(() => window.location.assign(back(r)), 1800);
  }

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setId(t);
    (async () => {
      const r = await api({ action: "status", t });
      if (r.offline || r.error) {
        setErr(r.error || "No connection. Check your internet, then refresh this page.");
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

  // The clock on the waiting screen
  useEffect(() => {
    if (state !== "waiting") return;
    const from = Date.now();
    setSecs(0);
    setNote("");
    const c = setInterval(() => setSecs(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => clearInterval(c);
  }, [state]);

  function typed(v: string) {
    const d = cleanPhoneTyping(v);
    setPhone(d);
    setErr("");
    const local = ghanaLocal(d) || d;
    const hit = NETS.find((n) => n.starts.indexOf(local.slice(0, 3)) !== -1);
    if (hit) setNet(hit.key);
  }

  const local = ghanaLocal(phone) || "";

  async function send(e: any) {
    e.preventDefault();
    if (busy || !local || !net) return;
    setErr("");
    setBusy(true);
    const r = await api({ action: "send", t: id, phone: local, network: net });
    setBusy(false);
    if (r.offline) {
      setErr("No connection. Refresh this page to see if the prompt was sent.");
      return;
    }
    if (r.error) setErr(r.error);
    if (r.state) take(r);
  }

  async function checkNow() {
    if (checking) return;
    setChecking(true);
    setNote("");
    const r = await api({ action: "status", t: id, network: net });
    setChecking(false);
    if (r.offline || r.error) setNote("Could not check. We will keep trying.");
    else {
      take(r);
      if (r.state === "waiting") setNote("Not confirmed yet. If you just approved, give it a few seconds.");
    }
  }

  const amount = info ? "GH\u20B5" + Number(info.amount).toFixed(2) : "";
  const order = info ? String(info.reference || "") : "";
  const wrong = phone.length >= 10 && !local;
  const clock = Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");

  if (state === "bad") {
    return (
      <main className="mx-auto max-w-md px-4 pb-16 pt-10">
        <div className="msp-rise rounded-3xl bg-white p-6 text-center shadow-xl ring-1 ring-black/5">
          <h1 className="text-xl font-black text-ink">We can&apos;t open this payment</h1>
          <p className="mt-2 text-sm font-medium text-ink/70">{err}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 w-full rounded-pill bg-gold py-3 text-base font-extrabold text-white"
          >
            Refresh
          </button>
          <button type="button" onClick={() => window.history.back()} className="mt-3 w-full py-2 text-sm font-bold text-ink/70">
            Go back
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-6">
      <Steps at={state === "paid" ? 3 : state === "waiting" ? 2 : 1} />

      <div className="msp-rise overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-black/5">
        {/* Amount */}
        <div className="msp-chrome relative overflow-hidden px-5 py-5 text-white">
          <span className="msp-drift pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-gold/30 blur-2xl" />
          <h1 className="relative text-sm font-bold text-white/80">Pay with Mobile Money</h1>
          {info ? (
            <>
              <p className="relative mt-1 text-4xl font-black leading-tight tracking-tight">{amount}</p>
              <p className="relative mt-1 text-xs font-semibold text-white/70">{order}</p>
            </>
          ) : (
            <>
              <span className="relative mt-3 block h-9 w-36 animate-pulse rounded-xl bg-white/20" />
              <span className="relative mt-3 block h-3 w-28 animate-pulse rounded bg-white/20" />
            </>
          )}
        </div>

        {state === "loading" && (
          <div className="space-y-4 px-5 py-6" aria-label="Loading">
            <span className="block h-4 w-40 animate-pulse rounded bg-line" />
            <span className="block h-16 w-full animate-pulse rounded-2xl bg-line" />
            <span className="block h-14 w-full animate-pulse rounded-2xl bg-line" />
          </div>
        )}

        {(state === "ready" || state === "failed") && (
          <form onSubmit={send} className="space-y-5 px-5 py-5">
            {state === "failed" && !err && (
              <div className="rounded-2xl bg-red-50 px-4 py-3 text-red-800" role="alert">
                <p className="text-base font-extrabold">Payment not completed</p>
                <p className="mt-0.5 text-sm font-medium">
                  It was declined, timed out, or the balance was low. You can try again below.
                </p>
              </div>
            )}

            <div>
              <label className="block text-base font-extrabold text-ink" htmlFor="momo">
                Your MoMo number
              </label>
              <p className="mt-0.5 text-sm font-medium text-ink/70">We send the payment prompt to this phone.</p>
              <div className="relative">
              <input
                id="momo"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e: any) => typed(e.target.value)}
                placeholder="e.g. 0241234567"
                aria-invalid={wrong}
                className={
                  "mt-2 w-full rounded-2xl border-2 py-4 pl-4 pr-12 text-2xl font-extrabold tracking-wider text-ink " +
                  "placeholder:text-base placeholder:font-semibold placeholder:tracking-normal placeholder:text-ink/40 " +
                  (wrong ? "border-red-600 bg-red-50" : local ? "border-leaf bg-white" : "bg-white")
                }
              />
              {local && (
                <span
                  className="absolute right-4 top-1/2 mt-1 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-leaf text-sm font-black text-white"
                  aria-label="Number looks correct"
                >
                  {"\u2713"}
                </span>
              )}
              </div>
              {wrong && <p className="mt-2 text-sm font-bold text-red-700">{phoneProblem(phone)}</p>}
            </div>

            <div role="radiogroup" aria-label="Network">
              <p className="text-base font-extrabold text-ink">Network</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {NETS.map((n) => {
                  const on = net === n.key;
                  return (
                    <button
                      key={n.key}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setNet(n.key)}
                      className={
                        "flex items-center justify-center gap-1.5 rounded-2xl border-2 py-3.5 text-sm font-extrabold text-ink " +
                        (on ? "border-gold bg-paper" : "border-line bg-white")
                      }
                    >
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: n.dot }} />
                      {n.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {err && (
              <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700" role="alert">
                {err}
              </p>
            )}

            <div>
              <button
                type="submit"
                disabled={busy || !local || !net}
                className="w-full rounded-pill bg-gold py-4 text-lg font-extrabold text-white disabled:opacity-50"
              >
                {busy ? "Sending prompt\u2026" : (state === "failed" ? "Try again, pay " : "Pay ") + amount}
              </button>
              <p className="mt-3 text-center text-xs font-medium text-ink/70">
                You approve with your PIN on your own phone. We never ask for your PIN here.
              </p>
            </div>
          </form>
        )}

        {state === "waiting" && (
          <div className="px-5 py-6">
            <div className="flex flex-col items-center text-center" aria-live="polite">
              <span className="relative flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-gold opacity-20 motion-safe:animate-ping" style={{ animationDuration: "2.4s" }} />
                <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-gold">
                  <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
                    <path d="M10.5 18.5h3" />
                  </svg>
                </span>
              </span>
              <p className="mt-4 text-xl font-black text-ink">Check your phone</p>
              <p className="mt-1 text-sm font-medium text-ink/70">
                {local ? (
                  <>
                    Enter your MoMo PIN on <b className="whitespace-nowrap text-ink">{spaced(local)}</b> to pay {amount}.
                  </>
                ) : (
                  <>Enter your MoMo PIN on your phone to pay {amount}.</>
                )}
              </p>
              <p className="mt-3 rounded-pill bg-paper px-4 py-1.5 text-sm font-bold tabular-nums text-ink">
                Waiting for your approval {clock}
              </p>
            </div>

            {(net === "mtn" || !net) && (
              <div className="mt-6 rounded-2xl border border-line bg-paper p-4">
                <p className="text-sm font-extrabold text-ink">{net ? "No prompt yet?" : "On MTN and no prompt yet?"}</p>
                <p className="mt-1 text-sm font-medium text-ink/80">
                  Dial *170#, choose My Wallet, then My Approvals, and approve the payment there.
                </p>
                <a
                  href="tel:*170%23"
                  className="mt-3 block rounded-pill border-2 border-ink bg-white py-2.5 text-center text-sm font-extrabold text-ink"
                >
                  Dial *170#
                </a>
              </div>
            )}

            <button
              type="button"
              onClick={checkNow}
              disabled={checking}
              className="mt-4 w-full rounded-pill bg-gold py-3.5 text-base font-extrabold text-white disabled:opacity-50"
            >
              {checking ? "Checking\u2026" : "I have approved it"}
            </button>
            {note && <p className="mt-3 text-center text-sm font-bold text-ink">{note}</p>}
            <p className="mt-3 text-center text-xs font-medium text-ink/70">
              {secs < 90
                ? "Keep this page open. It moves on by itself once you approve."
                : "Still waiting. If you declined it, this page lets you try again once the network confirms, which can take about 10 minutes."}
            </p>
          </div>
        )}

        {state === "paid" && (
          <div className="flex flex-col items-center px-5 py-8 text-center" aria-live="polite">
            <span className="msp-rise flex h-20 w-20 items-center justify-center rounded-full bg-leaf text-white">
              <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <p className="mt-4 text-2xl font-black text-ink">Payment received</p>
            <p className="mt-1 text-sm font-medium text-ink/70">Thank you. Taking you back now.</p>
            <button
              type="button"
              onClick={() => window.location.assign(back(info))}
              className="mt-6 w-full rounded-pill bg-gold py-3.5 text-base font-extrabold text-white"
            >
              Continue
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

// END OF FILE
