"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

export default function VendorCheckerPage() {
  const [loading, setLoading] = useState(true);
  const [slug, setSlug] = useState("");
  const [origin, setOrigin] = useState("");
  const [services, setServices] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    const supabase: any = createClient();
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }
      const { data: p } = await supabase.from("profiles").select("storefront_slug").eq("id", user.id).maybeSingle();
      setSlug((p && p.storefront_slug) || "");
      const { data: s } = await supabase
        .from("checker_services")
        .select("key, label, price, vendor_profit, active")
        .eq("active", true)
        .order("sort");
      setServices(s || []);
      const { data: o } = await supabase
        .from("checker_orders")
        .select("reference, service_key, price, vendor_profit, status, channel, created_at")
        .eq("vendor_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      setOrders(o || []);
      setLoading(false);
    })();
  }, []);

  if (loading) return <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-ink/60">Loading...</main>;

  const link = slug ? origin + "/checker?s=" + slug : "";
  const done = orders.filter((o) => o.status === "complete");
  const earned = done.reduce((a, o) => a + Number(o.vendor_profit), 0);
  const label = (k: string) => (services.find((s) => s.key === k) || {}).label || k;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">Results Checker</h1>
        <p className="mt-1 text-sm text-ink/60">
          Sell BECE and WASSCE checker vouchers, instant results and SHS placement. The customer pays by MoMo prompt and
          gets it on screen. Your profit goes to your profit wallet after each completed sale.
        </p>
      </div>

      <section className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="font-bold">Your checker link</h2>
        {link ? (
          <>
            <div className="break-all rounded-xl bg-paper p-3 font-semibold text-indigo">{link}</div>
            <div className="flex gap-2">
              <button onClick={copy} className="rounded-pill bg-gold px-4 py-2 font-bold text-white">
                {copied ? "Copied" : "Copy link"}
              </button>
              <a
                href={"https://wa.me/?text=" + encodeURIComponent("Check your results / buy checker vouchers here: " + link)}
                target="_blank"
                rel="noreferrer"
                className="rounded-pill border border-line px-4 py-2 font-semibold"
              >
                Share on WhatsApp
              </a>
            </div>
            <p className="text-xs text-ink/60">It also shows as a button on your storefront.</p>
          </>
        ) : (
          <p>
            Set up your storefront name first in{" "}
            <a href="/dashboard/store" className="text-indigo underline">
              My Storefront
            </a>
            .
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="mb-2 font-bold">Prices (set by admin)</h2>
        {services.length === 0 && <p className="text-ink/60">Not available yet.</p>}
        {services.map((s) => (
          <div key={s.key} className="flex justify-between border-b border-line/60 py-2">
            <span>{s.label}</span>
            <span className="text-right">
              {CED} {Number(s.price).toFixed(2)}
              <span className="block text-xs text-green-700">
                You earn {CED} {Number(s.vendor_profit).toFixed(2)}
              </span>
            </span>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 text-sm">
        <h2 className="font-bold">Your sales</h2>
        <p className="mb-2 text-xs text-ink/60">
          {done.length} completed - {CED} {earned.toFixed(2)} earned (last 50)
        </p>
        {orders.length === 0 && <p className="text-ink/60">No sales yet.</p>}
        {orders.map((o) => (
          <div key={o.reference} className="flex justify-between border-b border-line/60 py-2">
            <span>
              {label(o.service_key)}
              <span className="block text-xs text-ink/50">
                {new Date(o.created_at).toLocaleString()} - {o.channel}
              </span>
            </span>
            <span className="text-right">
              {CED} {Number(o.price).toFixed(2)}
              <span className={`block text-xs ${o.status === "complete" ? "text-green-700" : "text-ink/50"}`}>
                {o.status}
              </span>
            </span>
          </div>
        ))}
      </section>
    </main>
  );
}

// END OF FILE
  
