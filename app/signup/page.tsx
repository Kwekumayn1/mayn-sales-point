"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [refCode, setRefCode] = useState<string | null>(null);
  const [teamCode, setTeamCode] = useState<string | null>(null);
  const [teamInfo, setTeamInfo] = useState<{ ok: boolean; joins_as?: string; inviter?: string } | null>(null);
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
    setRefCode(r && r.trim() !== "" ? r.trim() : null);
    setTeamCode(team);
    if (!team) {
      setReady(true);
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
        /database error/i.test(error.message)
          ? "We could not create your account. The business name may have just been taken - please try another name."
          : error.message
      );
      return;
    }
    setDone(true);
  }

  if (!ready) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <p className="text-sm text-ink/60">Loading…</p>
      </main>
    );
  }

  if (teamCode && teamInfo && !teamInfo.ok) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <h1 className="font-display text-2xl text-indigo">This team link is not valid</h1>
        <p className="mt-3 text-sm text-ink/70">
          Ask the person who shared it for a new link. If you already have an account, please log in.
        </p>
        <Link href="/login" className="mt-6 text-sm font-medium text-indigo underline">
          Go to login
        </Link>
      </main>
    );
  }

  if (!refCode && !teamCode) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <h1 className="font-display text-2xl text-indigo">Registration is by invitation only</h1>
        <p className="mt-3 text-sm text-ink/70">
          New accounts can only be created through a vendor's invitation link.
          If you already have an account, please log in.
        </p>
        <Link href="/login" className="mt-6 text-sm font-medium text-indigo underline">
          Go to login
        </Link>
      </main>
    );
  }

  if (done) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <h1 className="font-display text-2xl text-indigo">Account created</h1>
        <p className="mt-3 text-sm text-ink/70">
          Your account is ready. Log in with your email and password to enter your account.
        </p>
        <Link
          href="/login"
          className="mt-6 block w-full rounded-pill bg-indigo py-3 text-center text-sm font-medium text-white hover:bg-indigo-light"
        >
          Log in now
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Link href="/login" className="font-display text-lg text-indigo">Mayn Sales Point</Link>
      <h1 className="mt-8 font-display text-2xl text-indigo">Create your account</h1>
      {teamCode && teamInfo && teamInfo.ok ? (
        <p className="mt-2 text-xs text-leaf">
          You&apos;re joining {teamInfo.inviter || "your leader"}&apos;s team as a{" "}
          <b>{teamInfo.joins_as === "manager" ? "Team Manager" : teamInfo.joins_as === "affiliate" ? "Affiliate" : "Seller"}</b>.
        </p>
      ) : (
        <p className="mt-2 text-xs text-leaf">
          You&apos;re joining on the invitation of vendor {refCode}.
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-8 space-y-4">
        <div>
          <label className="text-sm font-medium">Business name</label>
          <input
            required
            maxLength={24}
            placeholder="e.g. Ama Data Hub"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 w-full border border-line px-3 py-2 text-sm outline-none focus:border-indigo"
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
          <label className="text-sm font-medium">Phone number</label>
          <input
            required
            type="tel"
            placeholder="024XXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1 w-full border border-line px-3 py-2 text-sm outline-none focus:border-indigo"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Email</label>
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full border border-line px-3 py-2 text-sm outline-none focus:border-indigo"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Password</label>
          <input
            required
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full border border-line px-3 py-2 text-sm outline-none focus:border-indigo"
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={loading || (nameCheck !== null && !nameCheck.ok)}
          className="w-full rounded-pill bg-indigo py-3 text-sm font-medium text-white hover:bg-indigo-light disabled:opacity-60"
        >
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-sm text-ink/60">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-indigo underline">Log in</Link>
      </p>
    </main>
  );
}

// END OF FILE
