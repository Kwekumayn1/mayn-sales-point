"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function AccountPage() {
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [slug, setSlug] = useState("");
  const [savedName, setSavedName] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const supabase: any = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }
      setEmail(user.email || "");
      const { data: p } = await supabase
        .from("profiles")
        .select("full_name, phone, vendor_id, storefront_slug")
        .eq("id", user.id)
        .maybeSingle();
      if (p) {
        setName(p.full_name || "");
        setSavedName(p.full_name || "");
        setPhone(p.phone || "");
        setVendorId(String(p.vendor_id || ""));
        setSlug(p.storefront_slug || "");
      }
      setLoading(false);
    })();
  }, []);

  // Live check of the business name (only when it changes)
  useEffect(() => {
    const n = name.trim();
    if (!n || n === savedName.trim()) {
      setCheck(null);
      return;
    }
    const t = setTimeout(async () => {
      const supabase: any = createClient();
      const { data } = await supabase.rpc("business_name_available", { p_name: n });
      if (data) setCheck({ ok: !!data.ok, message: String(data.message || "") });
    }, 450);
    return () => clearTimeout(t);
  }, [name, savedName]);

  async function save(e: any) {
    e.preventDefault();
    setMsg("");
    setErr("");
    if (check && !check.ok) {
      setErr(check.message);
      return;
    }
    setBusy(true);
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("update_my_details", { p_name: name.trim(), p_phone: phone.trim() });
    setBusy(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setName(data.name);
    setSavedName(data.name);
    setPhone(data.phone);
    setCheck(null);
    setMsg("Saved. Your business name now shows on your store and USSD.");
  }

  if (loading) return <main className="mx-auto max-w-2xl px-4 py-10 text-sm text-ink/60">Loading...</main>;

  const box = "mt-1 w-full rounded-xl border border-line bg-white p-3 text-base";

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/50">Settings</p>
        <h1 className="text-2xl font-bold">My Account</h1>
        <p className="mt-1 text-sm text-ink/60">
          Your business name is what customers see on your store and when they dial your USSD code.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-white p-4 text-sm">
        <div>
          <div className="text-xs text-ink/50">Vendor ID (USSD key)</div>
          <div className="text-lg font-extrabold">{vendorId || "-"}</div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-ink/50">Login email</div>
          <div className="truncate font-semibold">{email}</div>
        </div>
        <div className="col-span-2">
          <div className="text-xs text-ink/50">Store link</div>
          {slug ? (
            <a href={"/s/" + slug} target="_blank" rel="noreferrer" className="font-semibold text-indigo underline">
              /s/{slug}
            </a>
          ) : (
            <a href="/dashboard/store" className="font-semibold text-indigo underline">
              Set up your store link
            </a>
          )}
        </div>
      </section>

      <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-4 text-sm">
        <label className="font-semibold">
          Business name
          <input
            className={box}
            maxLength={24}
            value={name}
            onChange={(e: any) => setName(e.target.value)}
            placeholder="e.g. Ama Data Hub"
          />
          <span className="mt-1 block text-xs font-normal text-ink/50">
            Letters, numbers, spaces and &amp; . - &apos; only, up to 24 characters.
          </span>
          {check && (
            <span className={`mt-1 block text-xs font-bold ${check.ok ? "text-leaf" : "text-red-600"}`}>
              {check.message}
            </span>
          )}
        </label>
        <label className="font-semibold">
          Phone number
          <input
            className={box}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e: any) => setPhone(e.target.value)}
            placeholder="0241234567"
          />
        </label>
        <button
          type="submit"
          disabled={busy || (check !== null && !check.ok)}
          className="rounded-pill bg-gold py-3 text-base text-white disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save changes"}
        </button>
        {msg && <p className="font-semibold text-leaf">{msg}</p>}
        {err && <p className="font-semibold text-red-600">{err}</p>}
        <p className="text-xs text-ink/50">
          Changing your business name does not change your store link, so links you already shared keep working.
        </p>
      </form>
    </main>
  );
}

// END OF FILE
