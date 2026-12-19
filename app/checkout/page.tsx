"use client";

import { useEffect, useState } from "react";
import { isPhoneField, ghanaLocal, phoneProblem, cleanPhoneTyping } from "@/lib/phone";
import { createClient } from "@/lib/supabase/client";

export default function CheckoutPage() {
  const [loading, setLoading] = useState(true);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [itemLabel, setItemLabel] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [displayPrice, setDisplayPrice] = useState<number | null>(null);
  const [fee, setFee] = useState(0);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [customFields, setCustomFields] = useState<any[]>([]);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [notFound, setNotFound] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("vendor");
    const p = params.get("product");
    const variant = params.get("variant");
    setVendorId(v);

    // The service fee added at checkout
    fetch("/api/checkout/initiate", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const f = Number(j && j.order_fee);
        if (f > 0) setFee(f);
      })
      .catch(() => {});

    if (!v || (!p && !variant)) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    if (variant) {
      setVariantId(variant);
      void loadVariantDetails(v, variant);
    } else if (p) {
      setProductId(p);
      void loadProductDetails(v, p);
    }
  }, []);

  async function loadProductDetails(v: string, p: string) {
    const supabase = createClient();

    const { data: vendorRow } = await supabase
      .from("storefronts")
      .select("full_name")
      .eq("vendor_id", v)
      .single();

    const { data: priceRow } = await supabase
      .from("vendor_prices")
      .select("selling_price, products(name, image_url)")
      .eq("vendor_id", v)
      .eq("product_id", p)
      .single();

    if (!vendorRow || !priceRow) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setVendorName(vendorRow.full_name ?? "Vendor");
    setItemLabel((priceRow as any).products?.name ?? "Product");
    setImageUrl((priceRow as any).products?.image_url ?? null);
    setDisplayPrice(Number(priceRow.selling_price));

    const { data: fields } = await supabase
      .from("product_fields")
      .select("id, label, field_type, is_required")
      .eq("product_id", p)
      .order("sort_order");
    setCustomFields(fields ?? []);

    setLoading(false);
  }

  async function loadVariantDetails(v: string, variantIdParam: string) {
    const supabase = createClient();

    const { data: vendorRow } = await supabase
      .from("storefronts")
      .select("full_name")
      .eq("vendor_id", v)
      .single();

    const { data: priceRow } = await supabase
      .from("vendor_variant_prices")
      .select(
        "selling_price, product_variants(name, product_id, products(name, image_url))"
      )
      .eq("vendor_id", v)
      .eq("variant_id", variantIdParam)
      .single();

    if (!vendorRow || !priceRow) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    const variantInfo = (priceRow as any).product_variants;
    const productInfo = variantInfo?.products;
    const pId = variantInfo?.product_id;

    setVendorName(vendorRow.full_name ?? "Vendor");
    setItemLabel(
      productInfo?.name ? `${productInfo.name} — ${variantInfo.name}` : variantInfo?.name ?? "Item"
    );
    setImageUrl(productInfo?.image_url ?? null);
    setDisplayPrice(Number(priceRow.selling_price));

    if (pId) {
      const { data: fields } = await supabase
        .from("product_fields")
        .select("id, label, field_type, is_required")
        .eq("product_id", pId)
        .order("sort_order");
      setCustomFields(fields ?? []);
    }

    setLoading(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId || (!productId && !variantId)) return;
    setError(null);

    // Phone numbers must be exactly 10 digits (0XXXXXXXXX) before payment
    const sendValues: Record<string, string> = { ...fieldValues };
    for (const f of customFields) {
      const v = String(fieldValues[f.label] ?? "").trim();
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
        sendValues[f.label] = local;
      }
    }

    setSubmitting(true);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);

      const res = await fetch("/api/checkout/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId,
          productId,
          variantId,
          customFieldValues: sendValues,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await res.json();

      if (!res.ok || !data.authorizationUrl) {
        setSubmitting(false);
        setError(data.error || "Could not start payment. Please try again.");
        return;
      }

      window.location.href = data.authorizationUrl;
    } catch (err: any) {
      setSubmitting(false);
      setError(
        err?.name === "AbortError"
          ? "The payment request timed out after 20 seconds. Please try again."
          : err?.message || "Something went wrong starting payment."
      );
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-md px-6 py-16 text-sm text-ink/60">
        Loading…
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-md px-6 py-16">
        <h1 className="font-display text-2xl text-indigo">Item not found</h1>
        <p className="mt-3 text-sm text-ink/60">
          This checkout link looks incomplete or the vendor no longer offers
          this item.
        </p>
      </main>
    );
  }

  const total = displayPrice !== null ? Math.round((displayPrice + fee) * 100) / 100 : null;
  // Fields asking for a phone number (e.g. Beneficiary) get the big number box
  const isPhone = (f: any) => isPhoneField(f.label, f.field_type);
  const pretty = (v: string) => {
    const d = ghanaLocal(v) || "";
    return d.length === 10 ? d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6) : d;
  };
  // Payment stays blocked while any phone number is wrong
  const phoneBlocked = customFields.some((f) => {
    const v = String(fieldValues[f.label] ?? "").trim();
    return isPhone(f) && (v !== "" || f.is_required) && !ghanaLocal(v);
  });

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-6">
      {/* Steps: choose, details, pay */}
      <div className="msp-rise mb-4 flex items-center justify-center gap-2 text-[11px] font-bold text-ink/50">
        <span className="flex items-center gap-1 text-leaf">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-leaf text-[10px] text-white">{"\u2713"}</span>
          Chosen
        </span>
        <span className="h-px w-6 bg-line" />
        <span className="flex items-center gap-1 text-ink">
          <span className="msp-breathe flex h-5 w-5 items-center justify-center rounded-full bg-gold text-[10px] text-white">2</span>
          Details
        </span>
        <span className="h-px w-6 bg-line" />
        <span className="flex items-center gap-1">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-line text-[10px] text-ink/60">3</span>
          Pay
        </span>
      </div>
      <div className="msp-rise overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-black/5" style={{ animationDelay: "80ms" }}>
        {imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="h-40 w-full object-cover" />
        )}
        <div className="msp-chrome relative overflow-hidden px-5 py-4 text-white">
          <span className="msp-drift pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-gold/30 blur-2xl" />
          <p className="relative text-[11px] font-bold uppercase tracking-[0.18em] text-red-200">{vendorName} &mdash; Store</p>
          <h1 className="relative mt-1 text-2xl font-black leading-tight">{itemLabel}</h1>
          {displayPrice !== null && (
            <p className="relative mt-1 text-xl font-extrabold">GH&#8373;{displayPrice.toFixed(2)}</p>
          )}
        </div>

        {displayPrice !== null && fee > 0 && (
          <div className="space-y-1.5 border-b border-line px-5 py-4 text-sm">
            <div className="flex justify-between text-ink/80">
              <span>Price</span>
              <span className="font-semibold">GH&#8373;{displayPrice.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-ink/80">
              <span>Service fee</span>
              <span className="font-semibold">GH&#8373;{fee.toFixed(2)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-black text-ink">
              <span>Total to pay</span>
              <span>GH&#8373;{(total as number).toFixed(2)}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 px-5 py-5">
          {customFields.length === 0 && (
            <p className="text-sm font-medium text-ink/70">No extra details needed &mdash; just confirm below.</p>
          )}

          {customFields.map((f) => {
            const phone = isPhone(f);
            const val = fieldValues[f.label] ?? "";
            return (
              <div key={f.id}>
                <label className="block text-base font-extrabold text-ink">
                  {f.label}
                  {f.is_required && <span className="text-gold"> *</span>}
                </label>
                {phone && (
                  <p className="mt-1 text-sm font-semibold text-gold">
                    Enter the phone number that should receive the data.
                  </p>
                )}
                <input
                  required={f.is_required}
                  type={phone ? "tel" : f.field_type === "number" ? "number" : f.field_type}
                  inputMode={phone ? "tel" : undefined}
                  autoComplete={phone ? "tel" : undefined}
                  placeholder={phone ? "e.g. 0241234567" : "Type here"}
                  value={val}
                  onChange={(e) => {
                    const next = phone ? cleanPhoneTyping(e.target.value) : e.target.value;
                    setFieldValues((prev) => ({ ...prev, [f.label]: next }));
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
                  <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                    &#9888; {phoneProblem(val)}
                  </p>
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

          <button
            type="submit"
            disabled={submitting || phoneBlocked}
            className="w-full rounded-pill bg-gold py-4 text-lg font-extrabold text-white disabled:opacity-60"
          >
            {submitting
              ? "Redirecting to payment\u2026"
              : phoneBlocked
              ? "Enter a correct 10-digit number"
              : total !== null && fee > 0
              ? "Pay GH\u20B5" + total.toFixed(2) + " with Mobile Money"
              : "Pay with Mobile Money"}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-center text-xs font-medium text-ink/60">
            <span aria-hidden="true">{"\u{1F512}"}</span> Secure payment by Mobile Money
          </p>
        </form>
      </div>
    </main>
  );
}

// END OF FILE
