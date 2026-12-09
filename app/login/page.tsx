"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const RESEND_SECONDS = 60;

// Lines that rotate under the big headline
const LINES = [
  "Sell data bundles. Keep the profit.",
  "Your own store link. Your own price.",
  "BECE & WASSCE checkers, USSD and SMS tools.",
  "Withdraw your earnings to MoMo.",
];
const CHIPS = ["MTN data", "Telecel", "AirtelTigo", "Results checker", "USSD store", "SMS marketing", "Ad maker", "Profit wallet"];

const CSS = `
.msp{position:relative;isolation:isolate;min-height:100vh;min-height:100svh;width:100%;overflow:hidden;background:#07070a;color:#fff}
.msp-bg{position:absolute;inset:0;z-index:-1;overflow:hidden}
.msp-blob{position:absolute;border-radius:50%;filter:blur(60px);opacity:.75;animation:msp-float 14s ease-in-out infinite}
.msp-b1{width:420px;height:420px;background:#e11d2e;top:-120px;left:-120px}
.msp-b2{width:360px;height:360px;background:#7f0010;bottom:-120px;right:-100px;animation-delay:-5s}
.msp-b3{width:260px;height:260px;background:#ff4d3d;top:40%;left:55%;opacity:.35;animation-delay:-9s}
.msp-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at center,#000 30%,transparent 75%);-webkit-mask-image:radial-gradient(ellipse at center,#000 30%,transparent 75%)}
.msp-coin{position:absolute;bottom:-40px;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;color:#3b0006;background:radial-gradient(circle at 30% 30%,#ffd27a,#f2a516 60%,#b8740a);box-shadow:0 0 18px rgba(255,190,60,.55);animation:msp-rise linear infinite;opacity:0}
@keyframes msp-float{0%,100%{transform:translate(0,0) scale(1)}33%{transform:translate(40px,30px) scale(1.1)}66%{transform:translate(-30px,20px) scale(.95)}}
@keyframes msp-rise{0%{transform:translateY(0) rotate(0);opacity:0}10%{opacity:.95}85%{opacity:.8}100%{transform:translateY(-110vh) rotate(360deg);opacity:0}}
.msp-shine{background:linear-gradient(90deg,#ff2d3d,#ff8a3d,#fff,#ff2d3d);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:msp-shine 5s linear infinite}
@keyframes msp-shine{to{background-position:300% 0}}
.msp-line{animation:msp-in .6s ease both}
@keyframes msp-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.msp-up{animation:msp-in .8s ease both}
.msp-track{display:flex;gap:10px;width:max-content;animation:msp-marquee 22s linear infinite}
@keyframes msp-marquee{to{transform:translateX(-50%)}}
.msp-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 20px 60px rgba(0,0,0,.5)}
.msp-input{width:100%;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.18);color:#fff;border-radius:14px;padding:14px 16px;font-size:16px;outline:none;transition:border-color .2s,box-shadow .2s}
.msp-input:focus{border-color:#ff3b4a;box-shadow:0 0 0 3px rgba(255,59,74,.25)}
.msp-btn{position:relative;width:100%;border-radius:999px;padding:18px;font-size:19px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,#ff1f35,#b5001a);box-shadow:0 10px 30px rgba(255,31,53,.45);animation:msp-pulse 2.2s ease-in-out infinite;overflow:hidden}
.msp-btn::after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent);transform:skewX(-20deg);animation:msp-sweep 3s ease-in-out infinite}
.msp-btn:disabled{opacity:.7;animation:none}
@keyframes msp-pulse{0%,100%{box-shadow:0 10px 30px rgba(255,31,53,.45)}50%{box-shadow:0 10px 45px rgba(255,31,53,.85)}}
@keyframes msp-sweep{0%{left:-60%}60%,100%{left:130%}}
@media (prefers-reduced-motion:reduce){.msp *{animation:none!important}}
`;

const COINS = [
  { left: "6%", size: 26, dur: 11, delay: 0 },
  { left: "18%", size: 20, dur: 14, delay: 3 },
  { left: "32%", size: 30, dur: 12, delay: 6 },
  { left: "48%", size: 22, dur: 15, delay: 1.5 },
  { left: "63%", size: 28, dur: 13, delay: 4.5 },
  { left: "77%", size: 20, dur: 16, delay: 8 },
  { left: "90%", size: 26, dur: 12, delay: 2 },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [line, setLine] = useState(0);

  // Counts down the "Send again" button
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c: number) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Rotates the line under the headline
  useEffect(() => {
    const t = setInterval(() => setLine((i: number) => (i + 1) % LINES.length), 2800);
    return () => clearInterval(t);
  }, []);

  async function handleSubmit(e: any) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      setError(error.message);
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  async function sendReset(target: string) {
    setError(null);
    setResetBusy(true);
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(target, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setResetBusy(false);
    if (error) {
      const msg = error.message || "";
      if (/seconds|rate/i.test(msg)) {
        setError("Please wait a minute before asking for another email, then try again.");
      } else {
        setError(msg);
      }
      return;
    }
    setResetSentTo(target);
    setCooldown(RESEND_SECONDS);
  }

  function handleReset() {
    const target = email.trim();
    if (!target) {
      setError("Enter your email above first, then tap 'Forgot password'.");
      return;
    }
    void sendReset(target);
  }

  const background = (
    <div className="msp-bg" aria-hidden="true">
      <div className="msp-blob msp-b1" />
      <div className="msp-blob msp-b2" />
      <div className="msp-blob msp-b3" />
      <div className="msp-grid" />
      {COINS.map((c, i) => (
        <span
          key={i}
          className="msp-coin"
          style={{
            left: c.left,
            width: c.size,
            height: c.size,
            animationDuration: c.dur + "s",
            animationDelay: c.delay + "s",
          }}
        >
          {"₵"}
        </span>
      ))}
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-red-800 text-lg font-black shadow-lg shadow-red-900/50">
        M
      </span>
      <span className="text-lg font-extrabold tracking-tight">Mayn Sales Point</span>
    </div>
  );

  // After a reset email has been requested
  if (resetSentTo) {
    return (
      <main className="msp">
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {background}
        <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
          {brand}
          <div className="msp-card msp-up mt-8 rounded-3xl p-6">
            <h1 className="text-2xl font-extrabold">Check your email</h1>
            <p className="mt-3 text-sm text-white/80">
              If an account exists for <b className="text-white">{resetSentTo}</b>, we have sent you a message from Mayn
              Sales Point.
            </p>
            <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-white/80">
              <li>Open your email inbox.</li>
              <li>Open the message from Mayn Sales Point.</li>
              <li>
                Tap <b className="text-white">Reset password</b> in the message and choose your new password.
              </li>
            </ol>
            <p className="mt-4 text-xs text-white/50">
              Cannot find it? Check your Spam or Promotions folder. The link works for a limited time.
            </p>
            {error && <p className="mt-3 text-sm font-semibold text-red-300">{error}</p>}
            <button
              onClick={() => void sendReset(resetSentTo)}
              disabled={cooldown > 0 || resetBusy}
              className="mt-5 w-full rounded-full border border-white/30 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {resetBusy ? "Sending…" : cooldown > 0 ? "Send again in " + cooldown + "s" : "Send again"}
            </button>
            <button
              onClick={() => {
                setResetSentTo(null);
                setError(null);
              }}
              className="mt-3 w-full text-sm text-red-300 underline"
            >
              Back to login
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="msp">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {background}

      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
        {brand}

        <div className="msp-up mt-8">
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-red-400">Ghana&apos;s reseller platform</p>
          <h1 className="mt-3 text-[44px] font-black leading-[1.02] tracking-tight">
            <span className="msp-shine">Make money.</span>
            <br />
            Sell with us.
          </h1>
          <p key={line} className="msp-line mt-4 min-h-[48px] text-base font-medium text-white/80">
            {LINES[line]}
          </p>
        </div>

        <div className="mt-3 -mx-6 overflow-hidden py-2" aria-hidden="true">
          <div className="msp-track">
            {CHIPS.concat(CHIPS).map((c, i) => (
              <span
                key={i}
                className="whitespace-nowrap rounded-full border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-100"
              >
                {c}
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="msp-card msp-up mt-6 space-y-4 rounded-3xl p-5">
          <div>
            <label className="text-sm font-semibold text-white/80">Email</label>
            <input
              required
              type="email"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="you@example.com"
              value={email}
              onChange={(e: any) => setEmail(e.target.value)}
              className="msp-input mt-1"
            />
          </div>
          <div>
            <label className="text-sm font-semibold text-white/80">Password</label>
            <input
              required
              type="password"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Your password"
              value={password}
              onChange={(e: any) => setPassword(e.target.value)}
              className="msp-input mt-1"
            />
          </div>

          {error && <p className="text-sm font-semibold text-red-300">{error}</p>}

          <button type="submit" disabled={loading} className="msp-btn">
            {loading ? "Logging in…" : "Log in →"}
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={resetBusy}
            className="w-full text-center text-sm text-white/70 underline disabled:opacity-60"
          >
            {resetBusy ? "Sending…" : "Forgot password?"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-white/40">
          Data &bull; Results checkers &bull; USSD &bull; SMS &mdash; one account, real profit.
        </p>
      </div>
    </main>
  );
}

// END OF FILE
