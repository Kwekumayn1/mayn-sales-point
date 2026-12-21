"use client";

// Buy for Customer checkout: the same clear page a customer sees on the
// store link, but paid from the vendor's purchase wallet.
// Opened from the package pop-up with ?product=...&variant=...
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { isPhoneField, ghanaLocal, phoneProblem, cleanPhoneTyping } from "@/lib/phone";

const CED = "GH₵";
const STORE_BY_LABEL = false; // same as the Buy for Customer page

export default function WalletCheckoutPage() {
  const supabase: any = createClient();
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState("");
  const [product, setProduct] = useState<any>(null);
  const [variant, setVariant] = useState<any>(null);
  const [fields, setFields] = useState<any[]>([]);
  const [cost, setCost] = useState(0);
  const [fee, setFee] = useState(0); // Buy for Customer service charge (from the purchase wallet)
  const [balance, setBalance] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ text: string; order: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/checkout/initiate", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: any) => setFee(Number(j && j.wallet_order_fee) || 0))
      .catch(() => setFee(0));
  }, []);

  async function loadBalance() {
    const { data } = await supabase.rpc("my_wallet_balances");
    const row = Array.isArray(data) ? data[0] : data;
    setBalance(row ? Number(row.purchase) || 0 : 0);
  }

  useEffect(() => {
    (async () => {
      const q = new URLSearchParams(window.location.search);
      const pid = q.get("product") || "";
      const vid = q.get("variant") || "";
      if (!pid) {
        setNotFound("No product chosen.");
        setLoading(false);
        return;
      }
      const [p, v, f, c] = await Promise.all([
        supabase.from("products").select("id,name,base_price,image_url,description").eq("id", pid).eq("is_active", true).maybeSingle(),
        vid
          ? supabase.from("product_variants").select("id,product_id,name,base_price").eq("id", vid).eq("is_active", true).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from("product_fields").select("id,label,field_type,is_required,sort_order").eq("product_id", pid).order("sort_order"),
        supabase.rpc("my_buying_prices"),
      ]);
      if (!p.data || (vid && !v.data)) {
        setNotFound("This item is not available any more.");
        setLoading(false);
        return;
      }
      const costs: Record<string, number> = {};
      for (const r of (c.data || []) as any[]) costs[r.kind + ":" + r.item_id] = Number(r.price);
      setProduct(p.data);
      setVariant(v.data || null);
      setFields(f.data || []);
      setCost(
        v.data
          ? costs["variant:" + v.data.id] ?? Number(v.data.base_price)
          : costs["product:" + p.data.id] ?? Number(p.data.base_price)
      );
      await loadBalance();
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const phoneBlocked = fields.some((f) => {
    const v = String(values[f.id] ?? "").trim();
    return isPhoneField(f.label, f.field_type) && (v !== "" || f.is_required) && !ghanaLocal(v);
  });
  const short = cost + fee > balance + 0.0001;
  const itemLabel = product ? product.name + (variant ? " — " + variant.name : "") : "";

  async function buy() {
    if (!product) return;
    setError("");
    const sendValues: Record<string, string> = { ...values };
    for (const f of fields) {
      const v = String(values[f.id] ?? "").trim();
      if (f.is_required && !v) {
        setError(`Please fill in "${f.label}".`);
        return;
      }
      if (v && isPhoneField(f.label, f.field_type)) {
        const local = ghanaLocal(v);
        if (!local) {
          setError(f.label + ": " + phoneProblem(v));
          return;
        }
        sendValues[f.id] = local;
      }
    }
    setBusy(true);
    const { data, error: err } = await supabase.rpc("vendor_place_wallet_order_v2", {
      p_product_id: product.id,
      p_variant_id: variant ? variant.id : null,
      p_custom_field_values: sendValues,
      p_use_labels: STORE_BY_LABEL,
    });
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const order = String((row && row.order_number) || "");
    // Send the paid order to the data supplier right away (does nothing for other products)
    if (order) {
      void fetch("/api/justice/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_number: order }),
      }).catch(() => {});
    }
    await loadBalance();
    const lines = [
      "Wallet purchase successful",
      "Order: " + order,
      "Item: " + itemLabel,
      "Amount: GHS " + Number((row && row.unit_price) ?? cost).toFixed(2),
    ];
    for (const f of fields) {
      const v = String(sendValues[f.id] ?? "").trim();
      if (v) lines.push(f.label + ": " + v);
    }
    lines.push("Time: " + new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra" }));
    setDone({ text: lines.join("\n"), order });
    setBusy(false);
  }

  async function copy() {
    if (!done) return;
    try {
      await navigator.clipboard.writeText(done.text);
    } catch {
      window.prompt("Copy this receipt:", done.text);
    }
    setCopied(true);
  }

  const pretty = (v: string) => {
    const d = ghanaLocal(v) || "";
    return d.length === 10 ? d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6) : d;
  };

  if (loading) return <main className="mx-auto max-w-md px-6 py-16 text-sm text-ink/60">Loading...</main>;
  if (notFound) {
    return (
      <main className="mx-auto max-w-md px-6 py-16">
        <p className="text-sm text-ink/70">{notFound}</p>
        <Link href="/dashboard/wallet-order" className="mt-4 inline-block rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white">
          Back to Buy for Customer
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-1 pb-16 pt-2">
      <Link href="/dashboard/wallet-order" className="mb-3 inline-block text-sm font-bold text-gold">
        {"←"} Back to products
      </Link>
      <div className="overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-black/5">
        {product.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image_url} alt="" className="h-40 w-full object-cover" />
        )}
        <div className="msp-chrome px-5 py-4 text-white">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-red-300">Buy for Customer &mdash; Wallet</p>
          <h1 className="mt-1 text-2xl font-black leading-tight">{itemLabel}</h1>
          <p className="mt-1 text-xl font-extrabold">
            {CED}
            {cost.toFixed(2)}
          </p>
        </div>

        <div className="space-y-1.5 border-b border-line px-5 py-4 text-sm">
          {fee > 0 && !done ? (
            <div className="flex justify-between text-ink/80">
              <span>Service charge</span>
              <span className="font-semibold">
                {CED}
                {fee.toFixed(2)}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between text-ink/80">
            <span>Wallet balance</span>
            <span className="font-semibold">
              {CED}
              {balance.toFixed(2)}
            </span>
          </div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-black text-ink">
            <span>{done ? "New balance" : "Balance after"}</span>
            <span className={short && !done ? "text-red-600" : ""}>
              {CED}
              {(done ? balance : balance - cost - fee).toFixed(2)}
            </span>
          </div>
        </div>

        {done ? (
          <div className="space-y-3 px-5 py-5">
            <pre className="whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-sm text-ink">{done.text}</pre>
            <div className="flex flex-wrap gap-2">
              <button onClick={copy} className="rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white">
                {copied ? "Copied" : "Copy receipt"}
              </button>
              <Link href="/dashboard/wallet-order" className="rounded-pill border border-line px-4 py-2 text-sm font-bold text-ink">
                Buy another
              </Link>
              <Link href="/dashboard/my-orders" className="rounded-pill border border-line px-4 py-2 text-sm font-bold text-ink">
                My Orders
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5 px-5 py-5">
            {fields.length === 0 && (
              <p className="text-sm font-medium text-ink/70">No extra details needed &mdash; just confirm below.</p>
            )}
            {fields.map((f) => {
              const phone = isPhoneField(f.label, f.field_type);
              const val = values[f.id] ?? "";
              return (
                <div key={f.id}>
                  <label className="block text-base font-extrabold text-ink">
                    {f.label}
                    {f.is_required && <span className="text-gold"> *</span>}
                  </label>
                  {phone && (
                    <p className="mt-1 text-sm font-semibold text-gold">Enter the customer&apos;s number that should receive the data.</p>
                  )}
                  <input
                    type={phone ? "tel" : "text"}
                    inputMode={phone ? "tel" : undefined}
                    autoComplete="off"
                    placeholder={phone ? "e.g. 0241234567" : "Type here"}
                    value={val}
                    onChange={(e) => {
                      const next = phone ? cleanPhoneTyping(e.target.value) : e.target.value;
                      setValues((prev) => ({ ...prev, [f.id]: next }));
                    }}
                    className={
                      phone
                        ? "mt-2 w-full rounded-2xl border-2 " +
                          (val.trim() && !ghanaLocal(val) ? "border-red-600 bg-red-50" : ghanaLocal(val) ? "border-leaf bg-white" : "border-ink bg-white") +
                          " px-4 py-4 text-2xl font-extrabold tracking-wider text-ink placeholder:text-base placeholder:font-semibold placeholder:tracking-normal placeholder:text-ink/40"
                        : "mt-2 w-full rounded-2xl border-2 border-ink/70 bg-white px-4 py-3 text-base font-bold text-ink placeholder:font-normal placeholder:text-ink/40"
                    }
                  />
                  {phone && val.trim() !== "" && !ghanaLocal(val) && (
                    <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">&#9888; {phoneProblem(val)}</p>
                  )}
                  {phone && ghanaLocal(val) && (
                    <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm font-bold text-ink">
                      Data will be sent to: <span className="text-lg tracking-wider text-gold">{pretty(val)}</span>
                    </p>
                  )}
                  {phone && (
                    <p className="mt-2 text-xs font-medium text-ink/70">
                      Please check the number carefully. Data sent to a wrong number cannot be reversed.
                    </p>
                  )}
                </div>
              );
            })}

            {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>}

            {short ? (
              <Link href="/dashboard/wallet" className="block w-full rounded-pill bg-ink py-4 text-center text-lg font-extrabold text-white">
                Not enough balance &mdash; Top up wallet
              </Link>
            ) : (
              <button
                onClick={buy}
                disabled={busy || phoneBlocked}
                className="w-full rounded-pill bg-gold py-4 text-lg font-extrabold text-white disabled:opacity-60"
              >
                {busy
                  ? "Processing…"
                  : phoneBlocked
                  ? "Enter a correct 10-digit number"
                  : "Pay " + CED + cost.toFixed(2) + " from wallet"}
              </button>
            )}
            <p className="text-center text-xs font-medium text-ink/60">Paid from your purchase wallet. No MoMo prompt.</p>
          </div>
        )}
      </div>
    </main>
  );
}

// END OF FILE
