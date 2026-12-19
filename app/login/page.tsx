"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AuthBackdrop from "../auth-backdrop";
import ThemePicker from "../theme-picker";

const RESEND_SECONDS = 60;

// Lines that rotate under the big headline
const LINES = [
  "Sell data bundles. Keep the profit.",
  "Your own store link. Your own price.",
  "BECE & WASSCE checkers, USSD and SMS tools.",
  "Withdraw your earnings to MoMo.",
];
const CHIPS = ["MTN data", "Telecel", "AirtelTigo", "Results checker", "USSD store", "SMS marketing", "Ad maker", "Profit wallet"];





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

  const background = <AuthBackdrop />;

  const brand = (
    <div className="flex items-center gap-2">
      <span className="msp-badge">M</span>
      <span className="text-lg font-extrabold tracking-tight">Mayn Sales Point</span>
    </div>
  );

  // After a reset email has been requested
  if (resetSentTo) {
    return (
      <main className="msp">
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
      {background}

      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
        {brand}

        <div className="msp-up mt-8">
          <p className="msp-kicker text-xs font-bold uppercase tracking-[0.25em]">Ghana&apos;s reseller platform</p>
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
                className="msp-chip whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold"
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
        <div className="msp-up mt-6 flex justify-center">
          <ThemePicker dark compact />
        </div>
      </div>
    </main>
  );
}

// END OF FILE
