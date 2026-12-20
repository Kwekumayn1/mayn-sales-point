"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import AuthBackdrop from "../auth-backdrop";
import ThemePicker from "../theme-picker";

// Animated dark page with a white card in the middle (same look as login)
function Shell(props: { children?: React.ReactNode }) {
  return (
    <main className="msp">
      <AuthBackdrop />
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <Link href="/login" className="msp-up flex items-center gap-2 text-white">
          <span className="msp-badge">M</span>
          <span className="text-lg font-extrabold tracking-tight">Mayn Sales Point</span>
        </Link>
        <div className="msp-up mt-6 rounded-3xl bg-white p-6 text-ink shadow-2xl" style={{ animationDelay: "120ms" }}>
          {props.children}
        </div>
        <div className="msp-up mt-6 flex justify-center" style={{ animationDelay: "240ms" }}>
          <ThemePicker dark compact />
        </div>
      </div>
    </main>
  );
}

// Pulls the vendor ID out of a messy invite code, e.g. a link pasted twice:
// "55https://.../signup?ref=55" -> "55"
function cleanRef(raw: string | null): string | null {
  let s = (raw || "").trim();
  if (!s) return null;
  const i = s.lastIndexOf("ref=");
  if (i >= 0) s = s.slice(i + 4);
  const m = s.match(/\d+/);
  return m ? m[0] : s;
}

export default function SignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [refCode, setRefCode] = useState<string | null>(null);
  const [teamCode, setTeamCode] = useState<string | null>(null);
  const [teamInfo, setTeamInfo] = useState<{ ok: boolean; joins_as?: string; inviter?: string } | null>(null);
  const [refInfo, setRefInfo] = useState<{ ok: boolean; vendor_id?: string; inviter?: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [nameCheck, setNameCheck] = useState<{ ok: boolean; message: string } | null>(null);

  // Checks the business name as they type: allowed characters and not already taken
  useEffect(() => {
    const n = fullName.trim();
    if (n.length < 3) {
      setNameCheck(null);
      return;
    }
    const t = setTimeout(async () => {
      const supabase: any = createClient();
      const { data } = await supabase.rpc("business_name_available", { p_name: n });
      if (data) setNameCheck({ ok: !!data.ok, message: String(data.message || "") });
    }, 450);
    return () => clearTimeout(t);
  }, [fullName]);

  const slugPreview = fullName
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/g, "");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get("ref");
    const t = params.get("team");
    const team = t && t.trim() !== "" ? t.trim() : null;
    const ref = cleanRef(r);
    setRefCode(ref);
    setTeamCode(team);
    if (!team) {
      if (!ref) {
        setReady(true);
        return;
      }
      // Invite links: check the code belongs to a real vendor before showing the form
      (async () => {
        const supabase: any = createClient();
        const { data } = await supabase.rpc("ref_invite_info", { p_code: ref });
        setRefInfo(data && data.ok ? data : { ok: false });
        if (data && data.ok && data.vendor_id) setRefCode(String(data.vendor_id));
        setReady(true);
      })();
      return;
    }
    // Team links: check who is inviting and what the new account becomes
    (async () => {
      const supabase: any = createClient();
      const { data } = await supabase.rpc("team_invite_info", { p_code: team });
      setTeamInfo(data && data.ok ? data : { ok: false });
      setReady(true);
    })();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const check: any = await (createClient() as any).rpc("business_name_available", { p_name: fullName.trim() });
    if (check && check.data && !check.data.ok) {
      setNameCheck({ ok: false, message: String(check.data.message || "") });
      setError(String(check.data.message || "Please choose another business name."));
      setLoading(false);
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          full_name: fullName.trim().replace(/\s+/g, " "),
          phone,
          ref: teamCode ? null : refCode,
          team: teamCode,
        },
      },
    });

    setLoading(false);
    if (error) {
      setError(
        /invitation link/i.test(error.message)
          ? "This invitation link is not valid. Ask the person who shared it for a new link."
          : /database error/i.test(error.message)
          ? "We could not create your account. The business name may have just been taken - please try another name."
          : error.message
      );
      return;
    }
    setDone(true);
  }

  if (!ready) {
    return (
      <Shell>
        <div className="space-y-3">
          <div className="h-6 w-2/3 animate-pulse rounded-lg bg-line" />
          <div className="h-10 animate-pulse rounded-xl bg-line/70" />
          <div className="h-10 animate-pulse rounded-xl bg-line/50" />
        </div>
      </Shell>
    );
  }

  if ((teamCode && teamInfo && !teamInfo.ok) || (!teamCode && refCode && refInfo && !refInfo.ok)) {
    return (
      <Shell>
        <h1 className="text-2xl font-black text-ink">This {teamCode ? "team" : "invitation"} link is not valid</h1>
        <p className="mt-3 text-sm text-ink/70">
          Ask the person who shared it for a new link. If you already have an account, please log in.
        </p>
        <Link href="/login" className="mt-6 block w-full rounded-pill bg-gold py-3 text-center text-sm font-extrabold text-white">
          Go to login
        </Link>
      </Shell>
    );
  }

  if (!refCode && !teamCode) {
    return (
      <Shell>
        <h1 className="text-2xl font-black text-ink">Registration is by invitation only</h1>
        <p className="mt-3 text-sm text-ink/70">
          New accounts can only be created through a vendor's invitation link.
          If you already have an account, please log in.
        </p>
        <Link href="/login" className="mt-6 block w-full rounded-pill bg-gold py-3 text-center text-sm font-extrabold text-white">
          Go to login
        </Link>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <div className="msp-float mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-leaf text-2xl text-white">
          {"\u2713"}
        </div>
        <h1 className="mt-4 text-center text-2xl font-black text-ink">Account created</h1>
        <p className="mt-3 text-sm text-ink/70">
          Your account is ready. Log in with your email and password to enter your account.
        </p>
        <Link
          href="/login"
          className="mt-6 block w-full rounded-pill bg-gold py-3.5 text-center text-base font-extrabold text-white"
        >
          Log in now
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold">Join and start selling</p>
      <h1 className="mt-1 text-2xl font-black text-ink">Create your account</h1>
      {teamCode && teamInfo && teamInfo.ok ? (
        <p className="mt-2 text-xs text-leaf">
          You&apos;re joining {teamInfo.inviter || "your leader"}&apos;s team as a{" "}
          <b>{teamInfo.joins_as === "manager" ? "Team Manager" : teamInfo.joins_as === "affiliate" ? "Affiliate" : "Seller"}</b>.
        </p>
      ) : (
        <p className="mt-2 text-xs text-leaf">
          You&apos;re joining on the invitation of {refInfo && refInfo.inviter ? <b>{refInfo.inviter}</b> : "vendor"} (ID {refCode}).
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label className="text-sm font-extrabold text-ink">Business name</label>
          <input
            required
            maxLength={24}
            placeholder="e.g. Ama Data Hub"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-line bg-white px-4 py-3 text-base font-semibold text-ink outline-none"
          />
          <p className="mt-1 text-xs text-ink/50">
            Shown on your store and USSD. Letters, numbers, spaces and &amp; . - &apos; only (max 24).
          </p>
          {nameCheck && (
            <p className={`mt-1 text-xs font-semibold ${nameCheck.ok ? "text-leaf" : "text-red-600"}`}>
              {nameCheck.message}
            </p>
          )}
          {nameCheck && nameCheck.ok && slugPreview.length >= 3 && !(teamInfo && teamInfo.joins_as === "manager") && (
            <p className="mt-1 text-xs text-ink/60">
              Your store link will be: <b>/s/{slugPreview}</b>
            </p>
          )}
        </div>
        <div>
          <label className="text-sm font-extrabold text-ink">Phone number</label>
          <input
            required
            type="tel"
            placeholder="024XXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-line bg-white px-4 py-3 text-base font-semibold text-ink outline-none"
          />
        </div>
        <div>
          <label className="text-sm font-extrabold text-ink">Email</label>
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-line bg-white px-4 py-3 text-base font-semibold text-ink outline-none"
          />
        </div>
        <div>
          <label className="text-sm font-extrabold text-ink">Password</label>
          <input
            required
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-line bg-white px-4 py-3 text-base font-semibold text-ink outline-none"
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={loading || (nameCheck !== null && !nameCheck.ok)}
          className="w-full rounded-pill bg-gold py-4 text-base font-extrabold text-white disabled:opacity-60"
        >
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-ink/60">
        Already have an account?{" "}
        <Link href="/login" className="font-bold text-gold underline">Log in</Link>
      </p>
    </Shell>
  );
}

// END OF FILE
