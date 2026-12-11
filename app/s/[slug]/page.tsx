"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import ListingBuy from "./listing-buy";

type Variant = { id: string; name: string; price: number };
type Card = {
  key: string;
  productId: string;
  listingId: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  directPrice: number | null;
  variants: Variant[];
};

const CED = "GH\u20B5";

function pick(obj: any, keys: string[]): any {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

const PRICE_KEYS = ["selling_price", "price", "vendor_price", "custom_price", "sell_price"];

export default function StorefrontPage({ params }: { params: { slug: string } }) {
  const [vendor, setVendor] = useState<any>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [debug, setDebug] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<Record<string, string>>({});
  const [paidOrder, setPaidOrder] = useState("");
  const [hasChecker, setHasChecker] = useState(false);

  // Results Checker button shows only when the admin has services switched on
  useEffect(() => {
    fetch("/api/checker?s=" + encodeURIComponent(decodeURIComponent(params.slug).trim().toLowerCase()))
      .then((r) => r.json())
      .then((j) => setHasChecker(!!(j && j.services && j.services.length > 0)))
      .catch(() => setHasChecker(false));
  }, [params.slug]);

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("order");
      if (q && /^MSP-L-[0-9]+$/.test(q)) setPaidOrder(q);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const supabase: any = createClient();
    (async () => {
      const wanted = decodeURIComponent(params.slug).trim().toLowerCase();
      let v: any = null;

      const all = await supabase.from("storefronts").select("*").limit(1000);
      if (all.error) {
        setDebug("storefronts: " + all.error.message);
        setNotFound(true);
        setLoading(false);
        return;
      }
      const rows: any[] = all.data || [];
      v =
        rows.find((r) =>
          Object.values(r).some((x) => typeof x === "string" && x.trim().toLowerCase() === wanted)
        ) || null;

      if (!v) {
        const cols = rows.length > 0 ? Object.keys(rows[0]).join(", ") : "none";
        setDebug("rows: " + rows.length + " | columns: " + cols + " | looking for: " + wanted);
        setNotFound(true);
        setLoading(false);
        return;
      }
      setVendor(v);
      const vendorId = pick(v, ["vendor_id", "user_id", "profile_id", "id"]);

      const map = new Map<string, Card>();

      const { data: vp, error: vpErr } = await supabase
        .from("vendor_prices")
        .select("*, products(*)")
        .eq("vendor_id", vendorId);
      if (vpErr) setDebug("prices: " + vpErr.message);
      (vp || []).forEach((row: any) => {
        const p = row.products;
        if (!p || p.is_active === false) return;
        const price = Number(pick(row, PRICE_KEYS));
        map.set(p.id, {
          key: p.id,
          productId: p.id,
          listingId: null,
          name: p.name,
          description: p.description ?? null,
          imageUrl: p.image_url ?? null,
          directPrice: price,
          variants: [],
        });
      });

      const { data: vv, error: vvErr } = await supabase
        .from("vendor_variant_prices")
        .select("*, product_variants(*, products(*))")
        .eq("vendor_id", vendorId);
      if (vvErr) setDebug((d) => d + " variants: " + vvErr.message);
      (vv || []).forEach((row: any) => {
        const pv = row.product_variants;
        const p = pv?.products;
        if (!pv || !p || p.is_active === false || pv.is_active === false) return;
        const price = Number(pick(row, PRICE_KEYS));
        const existing: Card = map.get(p.id) || {
          key: p.id,
          productId: p.id,
          listingId: null,
          name: p.name,
          description: p.description ?? null,
          imageUrl: p.image_url ?? null,
          directPrice: null,
          variants: [],
        };
        existing.variants.push({
          id: pv.id,
          name: pick(pv, ["name", "label", "title"]) ?? "Option",
          price,
        });
        map.set(p.id, existing);
      });

      // This vendor's own products (shown only on this store link).
      const { data: ls } = await supabase
        .from("vendor_listings_public")
        .select("*")
        .eq("vendor_id", vendorId);
      (ls || []).forEach((l: any) => {
        map.set("L-" + l.id, {
          key: "L-" + l.id,
          productId: "",
          listingId: l.id,
          name: l.name,
          description: l.description ?? null,
          imageUrl: l.image_url ?? null,
          directPrice: Number(l.customer_price),
          variants: [],
        });
      });

      const list = Array.from(map.values());
      list.forEach((c) => c.variants.sort((a, b) => a.price - b.price));
      const startPrice = (c: Card) =>
        c.variants.length ? c.variants[0].price : Number(c.directPrice) || 0;
      list.sort((a, b) => startPrice(a) - startPrice(b) || a.name.localeCompare(b.name));
      setCards(list);
      setLoading(false);
    })();
  }, [params.slug]);

  // While the pop-up is open: stop the page behind it scrolling, Esc closes it
  useEffect(() => {
    if (!openKey) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenKey(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [openKey]);

  if (loading) return <main className="p-8 text-center text-indigo-light">Loading...</main>;
  if (notFound)
    return (
      <main className="p-8 text-center">
        <div>This store was not found.</div>
        {debug && <div className="mt-3 break-words text-xs text-ink/50">{debug}</div>}
      </main>
    );

  const vendorId = pick(vendor, ["vendor_id", "user_id", "profile_id", "id"]);
  const storeName = pick(vendor, ["full_name", "store_name", "name", "display_name", "storefront_slug"]);
  const open = cards.find((c) => c.key === openKey) || null;

  function selectedVariant(c: Card): Variant | undefined {
    return c.variants.find((x) => x.id === variantId[c.key]) || c.variants[0];
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16">
      <header className="-mx-4 mb-5 bg-indigo px-5 py-6 text-white shadow-md">
        <h1 className="text-2xl">{storeName}</h1>
        <p className="mt-1 text-sm text-white/80">Tap a product to choose and buy</p>
      </header>

      {hasChecker && (
        <a
          href={"/checker?s=" + encodeURIComponent(decodeURIComponent(params.slug).trim().toLowerCase())}
          className="mb-4 flex items-center justify-between rounded-2xl border-2 border-gold bg-white p-4 shadow-sm"
        >
          <span>
            <span className="block font-bold text-indigo">Results Checker</span>
            <span className="block text-xs text-ink/60">BECE and WASSCE vouchers, instant results, SHS placement</span>
          </span>
          <span className="rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white">Open</span>
        </a>
      )}

      {paidOrder && (
        <div className="mb-4 rounded-2xl border border-line bg-white p-4 text-sm">
          <p className="font-semibold text-indigo">Thank you! Your order {paidOrder} has been received.</p>
          <p className="mt-1 text-ink/70">
            The seller will contact you on the phone number you gave. If you were not charged, your order is
            cancelled automatically.
          </p>
        </div>
      )}

      {cards.length === 0 && (
        <p className="py-10 text-center text-sm text-ink/60">
          No products available yet.
          {debug && <span className="mt-2 block break-words text-xs">{debug}</span>}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((c) => {
          const fromPrice = c.variants.length
            ? Math.min(...c.variants.map((x) => x.price))
            : c.directPrice;
          const active = openKey === c.key;
          return (
            <button
              key={c.key}
              onClick={() => setOpenKey(active ? null : c.key)}
              className={`overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition active:scale-95 ${
                active ? "border-gold ring-2 ring-gold" : "border-line"
              }`}
            >
              <div className="aspect-square w-full bg-paper">
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.imageUrl} alt={c.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-3xl text-indigo-light/40">
                    {"\u25A2"}
                  </div>
                )}
              </div>
              <div className="p-2.5">
                <div className="line-clamp-2 text-sm font-semibold leading-tight">{c.name}</div>
                <div className="mt-1 text-sm font-bold text-indigo">
                  {c.variants.length ? "From " : ""}
                  {CED} {Number(fromPrice).toFixed(2)}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="msp-modal-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => setOpenKey(null)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="msp-modal-card flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="msp-chrome flex items-center gap-3 p-4 text-white">
                {open.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={open.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-extrabold leading-tight">{open.name}</div>
                  <div className="mt-0.5 text-xs text-white/70">
                    {open.variants.length > 1 ? "Choose a package" : open.description || "Tap Buy now to continue"}
                  </div>
                </div>
                <button
                  onClick={() => setOpenKey(null)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
                  aria-label="Close"
                >
                  {"\u2715"}
                </button>
              </div>

              {open.listingId ? (
                <div className="overflow-y-auto p-4">
                  {open.description && <p className="mb-3 text-sm text-ink/70">{open.description}</p>}
                  <ListingBuy
                    key={open.listingId}
                    listingId={open.listingId}
                    slug={params.slug}
                    price={Number(open.directPrice)}
                  />
                </div>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto p-4">
                    {open.variants.length > 1 && open.description && (
                      <p className="mb-3 text-sm text-ink/70">{open.description}</p>
                    )}
                    {open.variants.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {open.variants.map((x) => {
                          const on = selectedVariant(open)?.id === x.id;
                          return (
                            <button
                              key={x.id}
                              onClick={() => setVariantId({ ...variantId, [open.key]: x.id })}
                              className={`rounded-2xl border-2 p-3 text-left ${
                                on ? "border-gold bg-paper shadow-md" : "border-line bg-white"
                              }`}
                            >
                              <div className="text-base font-extrabold leading-tight">{x.name}</div>
                              <div className={`mt-1 text-sm font-bold ${on ? "text-gold" : "text-ink/70"}`}>
                                {CED} {x.price.toFixed(2)}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-paper p-4 text-center">
                        <div className="text-sm text-ink/60">Price</div>
                        <div className="text-2xl font-black">
                          {CED} {Number(open.directPrice).toFixed(2)}
                        </div>
                        {open.description && <p className="mt-2 text-sm text-ink/70">{open.description}</p>}
                      </div>
                    )}
                  </div>
                  <div className="border-t border-line bg-white p-4">
                    {(() => {
                      const sv = open.variants.length ? selectedVariant(open) : undefined;
                      const price = sv ? sv.price : open.directPrice;
                      const href = sv
                        ? `/checkout?vendor=${vendorId}&variant=${sv.id}`
                        : `/checkout?vendor=${vendorId}&product=${open.productId}`;
                      return (
                        <a
                          href={href}
                          className="block rounded-pill bg-gold py-4 text-center text-lg font-extrabold text-white shadow"
                        >
                          Buy {sv ? sv.name + " " : ""}now - {CED} {Number(price).toFixed(2)}
                        </a>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </main>
  );
}

// END OF FILE
