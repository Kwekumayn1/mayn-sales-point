"use client";

// Grow your team: for team sellers and affiliates.
// Share your link; everyone who joins with it becomes YOUR affiliate, gets a
// store link and USSD, and you earn a cut on every package they sell.
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH\u20B5";

type Rate = { product_name: string; variant_name: string | null; cut: number };
type Earn = {
  created_at: string;
  amount: number;
  order_number: string;
  product_name: string;
  variant_name: string | null;
  member_name: string | null;
  member_code: string | null;
};

function when(t: string) {
  return new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function GrowTeamPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [role, setRole] = useState("");
  const [code, setCode] = useState("");
  const [members, setMembers] = useState<any[]>([]);
  const [rates, setRates] = useState<Rate[]>([]);
  const [earned, setEarned] = useState<Earn[]>([]);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"rates" | "earned" | "members">("rates");

  useEffect(() => {
    setOrigin(window.location.origin);
    (async () => {
      const supabase: any = createClient();
      const [o, r, e] = await Promise.all([
        supabase.rpc("team_overview"),
        supabase.rpc("aff_rate_card"),
        supabase.rpc("aff_my_earnings", { p_limit: 500 }),
      ]);
      if (o.error) {
        setErr(o.error.message);
        setLoading(false);
        return;
      }
      const ov = o.data || {};
      setRole(String(ov.role || ""));
      setCode(String(ov.code || ""));
      setMembers(Array.isArray(ov.members) ? ov.members : []);
      setRates(((r.data || []) as any[]).map((x) => ({ ...x, cut: Number(x.cut) })));
      setEarned(((e.data || []) as any[]).map((x) => ({ ...x, amount: Number(x.amount) })));
      setLoading(false);
    })();
  }, []);

  const link = origin && code ? origin + "/signup?team=" + encodeURIComponent(code) : "";
  const shareText =
    "Join my team on Mayn Sales Point. Sell cheap data and more with your own store link and USSD code, and earn on every sale. Register here: " +
    link;
  const paying = rates.filter((r) => r.cut > 0);
  const best = paying.length ? paying.reduce((a, r) => (r.cut > a.cut ? r : a), paying[0]) : null;
  const total = earned.reduce((a, x) => a + x.amount, 0);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt("Copy your link:", link);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  if (loading) return <main className="mx-auto max-w-2xl px-4 py-8 text-sm text-ink/60">Loading...</main>;
  if (err) return <main className="mx-auto max-w-2xl px-4 py-8 text-sm text-red-600">{err}</main>;
  if (role !== "seller" && role !== "affiliate") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8 text-sm text-ink/70">
        This page is for team sellers and affiliates. Use the My Team page to grow your team.
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-4">
      <div className="msp-chrome overflow-hidden rounded-3xl p-5 text-white shadow-xl">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-red-300">Grow your team</p>
        <h1 className="mt-1 text-2xl font-black leading-tight">Earn on every sale your affiliates make</h1>
        <p className="mt-2 text-sm text-white/80">
          Share your link. Everyone who registers with it becomes your affiliate, gets their own store link and USSD
          code, and you earn a cut on every package they sell.
          {best && (
            <>
              {" "}
              For example <b className="text-white">+{CED} {best.cut.toFixed(2)}</b> on each {best.product_name}
              {best.variant_name ? " " + best.variant_name : ""}.
            </>
          )}
        </p>
      </div>

      <div className="mt-4 rounded-3xl border border-line bg-white p-4">
        <p className="text-sm font-extrabold text-ink">Your affiliate link</p>
        <p className="mt-2 break-all rounded-xl bg-paper px-3 py-3 text-sm font-bold text-ink">{link || "..."}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={copy} className="rounded-pill bg-gold py-3 text-sm font-extrabold text-white">
            {copied ? "Copied!" : "Copy link"}
          </button>
          <a
            href={"https://wa.me/?text=" + encodeURIComponent(shareText)}
            target="_blank"
            rel="noreferrer"
            className="rounded-pill bg-[#25D366] py-3 text-center text-sm font-extrabold text-white"
          >
            Share on WhatsApp
          </a>
        </div>
        <p className="mt-2 text-xs text-ink/60">
          Your affiliates can also grow their own teams with their own link. You earn on the sales of the people you
          registered.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
          <div className="text-xs text-ink/60">Affiliates</div>
          <div className="text-xl font-black">{members.length}</div>
        </div>
        <div className="col-span-2 rounded-2xl bg-white p-3 ring-1 ring-line">
          <div className="text-xs text-ink/60">Earned from your affiliates</div>
          <div className="text-xl font-black text-leaf">
            {CED} {total.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {(
          [
            ["rates", "Per package"],
            ["earned", "What I earned"],
            ["members", "My affiliates"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={"rounded-pill py-2 text-xs font-extrabold " + (tab === k ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-line")}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3 divide-y divide-line/70 rounded-2xl border border-line bg-white">
        {tab === "rates" &&
          (rates.length === 0 ? (
            <p className="p-4 text-sm text-ink/60">No packages yet.</p>
          ) : (
            rates.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <span className="font-semibold">
                  {r.product_name}
                  {r.variant_name ? " " + r.variant_name : ""}
                </span>
                {r.cut > 0 ? (
                  <span className="font-extrabold text-leaf">
                    +{CED} {r.cut.toFixed(2)}
                  </span>
                ) : (
                  <span className="text-xs text-ink/50">Not set yet</span>
                )}
              </div>
            ))
          ))}

        {tab === "earned" &&
          (earned.length === 0 ? (
            <p className="p-4 text-sm text-ink/60">No earnings yet. They show here as soon as one of your affiliates sells.</p>
          ) : (
            earned.map((x, i) => (
              <div key={i} className="px-3 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {x.product_name}
                    {x.variant_name ? " " + x.variant_name : ""}
                  </span>
                  <span className="font-extrabold text-leaf">
                    +{CED} {x.amount.toFixed(2)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-ink/55">
                  {x.member_name || "Affiliate"}
                  {x.member_code ? " (ID " + x.member_code + ")" : ""} | {x.order_number} | {when(x.created_at)}
                </div>
              </div>
            ))
          ))}

        {tab === "members" &&
          (members.length === 0 ? (
            <p className="p-4 text-sm text-ink/60">No affiliates yet. Share your link to start.</p>
          ) : (
            members.map((m: any, i: number) => (
              <div key={i} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                <div>
                  <div className="font-semibold">
                    {m.name || "No name"} <span className="font-normal text-ink/50">(ID {m.code})</span>
                  </div>
                  <div className="text-[11px] text-ink/55">
                    {m.phone || ""} {m.members ? " | " + m.members + " in their team" : ""}
                    {m.blocked ? " | Blocked" : ""}
                  </div>
                </div>
              </div>
            ))
          ))}
      </div>
    </main>
  );
}

// END OF FILE
  
