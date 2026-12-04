"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Pkg = { id: string; price: number; sessions: number };
type MomoBuy = {
  reference: string;
  sessions: number;
  amount: number;
  status: string;
  created_at: string;
};

const card = "rounded-2xl border border-line bg-white p-5";
const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
const smallButton =
  "w-full rounded-lg px-2 py-2 text-xs font-semibold disabled:opacity-40";

async function checkMomo(reference: string): Promise<string> {
  try {
    const res = await fetch("/api/ussd-sessions/momo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference }),
    });
    const j: any = await res.json().catch(() => ({}));
    return String(j.status || "pending");
  } catch {
    return "pending";
  }
}

export default function MyUssdPage() {
  const supabase: any = useMemo(() => createClient(), []);
  const [vendorId, setVendorId] = useState("");
  const [code, setCode] = useState("*426*240#");
  const [billing, setBilling] = useState(false);
  const [balance, setBalance] = useState(0);
  const [wallet, setWallet] = useState(0);
  const [usage, setUsage] = useState({ today: 0, month: 0 });
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [momoList, setMomoList] = useState<MomoBuy[]>([]);
  const [momoPercent, setMomoPercent] = useState(0);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const { data: p } = await supabase
      .from("profiles")
      .select("vendor_id")
      .eq("id", user.id)
      .single();
    setVendorId(p && p.vendor_id ? String(p.vendor_id) : "");

    const { data: s } = await supabase
      .from("ussd_settings")
      .select("billing_enabled, ussd_code")
      .eq("id", 1)
      .maybeSingle();
    if (s) {
      setBilling(s.billing_enabled === true);
      if (s.ussd_code) setCode(String(s.ussd_code));
    }

    const { data: fs } = await supabase
      .from("fee_settings")
      .select("ussd_session_momo_percent")
      .eq("id", 1)
      .maybeSingle();
    setMomoPercent(fs ? Number(fs.ussd_session_momo_percent) || 0 : 0);

    const { data: b } = await supabase.rpc("my_ussd_balance");
    setBalance(typeof b === "number" ? b : 0);
    const { data: u } = await supabase.rpc("my_ussd_usage");
    if (u) setUsage({ today: Number(u.today) || 0, month: Number(u.month) || 0 });

    let total = 0;
    for (let from = 0; ; from += 1000) {
      const { data: rows } = await supabase
        .from("wallet_transactions")
        .select("amount")
        .eq("vendor_id", user.id)
        .eq("wallet_type", "purchase")
        .range(from, from + 999);
      const list = rows ?? [];
      for (const r of list) total += Number(r.amount);
      if (list.length < 1000) break;
    }
    setWallet(total);

    const { data: pk } = await supabase
      .from("ussd_packages")
      .select("id, price, sessions")
      .eq("active", true)
      .order("price", { ascending: true });
    setPackages(
      ((pk ?? []) as any[]).map((x) => ({
        id: x.id,
        price: Number(x.price),
        sessions: Number(x.sessions),
      }))
    );

    const { data: mb } = await supabase
      .from("ussd_momo_orders")
      .select("reference, sessions, amount, status, created_at")
      .eq("vendor_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5);
    setMomoList(
      ((mb ?? []) as any[]).map((x) => ({
        reference: String(x.reference),
        sessions: Number(x.sessions),
        amount: Number(x.amount),
        status: String(x.status),
        created_at: String(x.created_at),
      }))
    );
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  // Coming back from the Moolre page: confirm the payment, trying a few times
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("momo");
    if (!ref) return;
    (async () => {
      setNotice({ ok: true, text: "Checking your payment..." });
      let st = "pending";
      for (let i = 0; i < 6 && st === "pending"; i++) {
        st = await checkMomo(ref);
        if (st === "pending") await new Promise((r) => setTimeout(r, 3000));
      }
      if (st === "credited") {
        setNotice({ ok: true, text: "Payment received. Your USSD sessions have been added." });
      } else if (st === "mismatch") {
        setNotice({
          ok: false,
          text: "The amount paid did not match. Please contact the admin with reference " + ref + ".",
        });
      } else {
        setNotice({
          ok: false,
          text: "We have not seen the payment yet. If you paid, tap Check under MoMo purchases in a minute.",
        });
      }
      try {
        window.history.replaceState(null, "", "/dashboard/ussd");
      } catch {
        // the address bar just keeps the reference
      }
      await load();
    })();
  }, [load]);

  const shareText =
    "Buy from me on USSD: dial " + code + " then enter " + vendorId + " to view my products and buy.";

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice({ ok: false, text: "Could not copy. Press and hold the text above to copy it." });
    }
  }

  async function buyWithWallet(p: Pkg) {
    if (
      !window.confirm(
        "Buy " + p.sessions.toLocaleString() + " USSD sessions for GHS " + p.price + " from your Purchase Wallet?"
      )
    )
      return;
    setBusy(p.id + ":wallet");
    setNotice(null);
    const { error } = await supabase.rpc("buy_ussd_package", { p_package_id: p.id });
    setBusy("");
    if (error) {
      setNotice({ ok: false, text: error.message });
      return;
    }
    setNotice({ ok: true, text: "Bought " + p.sessions.toLocaleString() + " USSD sessions." });
    await load();
  }

  function momoTotal(p: Pkg): number {
    const fee = Math.round(((p.price * momoPercent) / 100) * 100) / 100;
    return Math.round((p.price + fee) * 100) / 100;
  }

  async function buyWithMomo(p: Pkg) {
    const total = momoTotal(p);
    if (
      !window.confirm(
        "Pay GHS " +
          total.toFixed(2) +
          (total > p.price ? " (GHS " + p.price.toFixed(2) + " + " + momoPercent + "% fee)" : "") +
          " with Mobile Money for " +
          p.sessions.toLocaleString() +
          " USSD sessions? You will be taken to the Moolre page to pay."
      )
    )
      return;
    setBusy(p.id + ":momo");
    setNotice(null);
    try {
      const res = await fetch("/api/ussd-sessions/momo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packageId: p.id }),
      });
      const j: any = await res.json().catch(() => ({}));
      if (!res.ok || !j.authorizationUrl) {
        setNotice({ ok: false, text: j.error || "Could not start the payment." });
        setBusy("");
        return;
      }
      window.location.href = j.authorizationUrl;
    } catch {
      setNotice({ ok: false, text: "Could not start the payment." });
      setBusy("");
    }
  }

  async function recheck(ref: string) {
    setBusy("check:" + ref);
    setNotice({ ok: true, text: "Checking..." });
    const st = await checkMomo(ref);
    setBusy("");
    if (st === "credited") setNotice({ ok: true, text: "Payment received. Your USSD sessions have been added." });
    else if (st === "mismatch") setNotice({ ok: false, text: "The amount paid did not match. Contact the admin with reference " + ref + "." });
    else setNotice({ ok: false, text: "Not paid yet." });
    await load();
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <p className="text-xs uppercase tracking-wide text-ink/50">Mayn Sales Point</p>
      <h1 className="mt-1 font-display text-2xl text-indigo">My USSD</h1>

      {!billing && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-green-300 bg-green-50 px-4 py-4">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-green-600" />
          </span>
          <p className="text-sm font-semibold text-green-900">
            Your USSD is active and live now with free sessions.
          </p>
        </div>
      )}

      <section className={card + " mt-6"}>
        <p className="text-xs text-ink/50">Your customers dial</p>
        <p className="mt-1 font-display text-3xl text-indigo">{code}</p>
        <p className="mt-4 text-xs text-ink/50">Then they enter your Vendor ID as the key</p>
        <p className="mt-1 font-display text-3xl text-indigo">{vendorId || "-"}</p>
        <p className="mt-4 text-sm text-ink/70">
          They will see your products, and can buy right from their phone.
        </p>
        <div className="mt-4 rounded-xl border border-line bg-paper px-4 py-3 text-sm">{shareText}</div>
        <button className={button + " mt-3"} onClick={copyShare}>
          {copied ? "Copied" : "Copy message to share"}
        </button>
      </section>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className={card}>
          <p className="text-xs text-ink/50">USSD sessions left</p>
          {billing ? (
            <p className="mt-1 font-display text-2xl">{balance.toLocaleString()}</p>
          ) : (
            <>
              <p className="mt-1 font-display text-2xl text-green-700">Free</p>
              <p className="text-xs text-ink/50">
                Your saved sessions ({balance.toLocaleString()}) are kept for later.
              </p>
            </>
          )}
          <p className="mt-2 text-xs text-ink/50">
            Used today: {usage.today.toLocaleString()} &middot; This month: {usage.month.toLocaleString()}
          </p>
        </div>
        <div className={card}>
          <p className="text-xs text-ink/50">Purchase Wallet</p>
          <p className="mt-1 font-display text-2xl">GHS {wallet.toFixed(2)}</p>
        </div>
      </div>

      {notice && (
        <div
          className={
            "mt-4 rounded-xl px-4 py-3 text-sm font-semibold " +
            (notice.ok ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900")
          }
        >
          {notice.text}
        </div>
      )}

      {/* Session prices only appear while charging is ON */}
      {billing && (
      <section className={card + " mt-6"}>
        <h2 className="font-display text-lg text-indigo">Buy USSD sessions</h2>
        <p className="mt-1 text-xs text-ink/50">
          {billing
            ? "Every time a customer dials and enters your ID, 1 session is used, whether they buy or not. When your sessions run out, customers cannot open your USSD menu."
            : "USSD sessions are free for now. You will be told before charging starts."}
        </p>
        <p className="mt-1 text-xs text-ink/50">
          Pay from your Purchase Wallet, or pay directly with Mobile Money
          {momoPercent > 0 ? " (" + momoPercent + "% fee on MoMo)" : ""}.
        </p>
        {billing && balance < 50 && (
          <div className="mt-3 rounded-xl bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-900">
            {balance < 1 ? "You have no sessions left. Buy a package so customers can reach you." : "Your sessions are running low."}
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {packages.map((p) => (
            <div key={p.id} className="rounded-xl border border-line px-3 py-4">
              <div className="font-display text-lg">GHS {p.price}</div>
              <div className="text-sm text-ink/70">{p.sessions.toLocaleString()} sessions</div>
              <div className="text-xs text-ink/50">GHS {(p.price / p.sessions).toFixed(4)} each</div>
              <div className="mt-3 grid gap-2">
                <button
                  onClick={() => buyWithMomo(p)}
                  disabled={busy !== ""}
                  className={smallButton + " bg-indigo text-white"}
                >
                  {busy === p.id + ":momo" ? "Opening..." : "Pay with MoMo"}
                </button>
                {momoTotal(p) > p.price && (
                  <p className="text-center text-[11px] text-ink/50">
                    GHS {momoTotal(p).toFixed(2)} incl. {momoPercent}% fee
                  </p>
                )}
                <button
                  onClick={() => buyWithWallet(p)}
                  disabled={busy !== "" || wallet < p.price}
                  className={smallButton + " border border-line text-ink"}
                >
                  {busy === p.id + ":wallet" ? "Buying..." : "Use wallet"}
                </button>
              </div>
            </div>
          ))}
        </div>
        {packages.length > 0 && wallet < packages[0].price && (
          <p className="mt-3 text-xs text-ink/60">
            Not enough in your Purchase Wallet? Tap Pay with MoMo to pay directly.
          </p>
        )}
      </section>
      )}

      {momoList.length > 0 && (
        <section className={card + " mt-6"}>
          <h2 className="font-display text-lg text-indigo">MoMo purchases</h2>
          <div className="mt-3 divide-y divide-line">
            {momoList.map((m) => (
              <div key={m.reference} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <div className="font-semibold">
                    {m.sessions.toLocaleString()} sessions &middot; GHS {m.amount.toFixed(2)}
                  </div>
                  <div className="text-xs text-ink/50">
                    {m.reference} &middot; {new Date(m.created_at).toLocaleString()}
                  </div>
                </div>
                {m.status === "credited" ? (
                  <span className="rounded-lg bg-green-100 px-2 py-1 text-xs font-semibold text-green-900">
                    Added
                  </span>
                ) : (
                  <button
                    onClick={() => recheck(m.reference)}
                    disabled={busy !== ""}
                    className="rounded-lg border border-line px-3 py-1 text-xs font-semibold disabled:opacity-40"
                  >
                    {busy === "check:" + m.reference ? "Checking..." : "Check"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

// END OF FILE
