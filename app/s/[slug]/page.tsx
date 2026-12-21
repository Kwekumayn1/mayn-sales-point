"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import ListingBuy from "./listing-buy";
import { OWN_PRODUCTS } from "@/lib/features";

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

// Colour tile for products without a picture, by the network in the name
function tileFor(name: string): { bg: string; fg: string; tag: string; sub: string } {
  const n = String(name || "").toLowerCase();
  const instant = /instant/.test(n);
  const sub = instant ? "Instant data" : /checker|result|waec|bece|wassce/.test(n) ? "Results" : /airtime/.test(n) ? "Airtime" : "Data bundle";
  if (/mtn/.test(n)) return { bg: "linear-gradient(135deg,#FFE066 0%,#FFCC00 55%,#E6A800 100%)", fg: "#1a1400", tag: "MTN", sub };
  if (/telecel|vodafone/.test(n)) return { bg: "linear-gradient(135deg,#ff5a5a 0%,#E60000 55%,#9e0000 100%)", fg: "#ffffff", tag: "Telecel", sub };
  if (/ishare|bigtime|airteltigo|\bat\b|at /.test(n)) return { bg: "linear-gradient(135deg,#4c8dff 0%,#0057B8 55%,#003a7a 100%)", fg: "#ffffff", tag: "AT", sub };
  if (/checker|result|waec|bece|wassce/.test(n)) return { bg: "linear-gradient(135deg,#34d399 0%,#059669 60%,#065f46 100%)", fg: "#ffffff", tag: "Results", sub: "Checker" };
  const word = String(name || "?").trim().split(/\s+/)[0].slice(0, 8);
  return {
    bg: "linear-gradient(135deg, rgb(var(--c-gold-hi)) 0%, rgb(var(--c-gold)) 55%, rgb(var(--c-gold-dark)) 100%)",
    fg: "#ffffff",
    tag: word,
    sub: "",
  };
}

// Simple line icons for the service tiles
function Icon({ name }: { name: string }) {
  const p: Record<string, any> = {
    data: (
      <>
        <path d="M5 18h2v-3H5zM10 18h2v-6h-2zM15 18h2V9h-2zM20 18h-1V5h1z" />
        <path d="M3 21h18" />
      </>
    ),
    airtime: (
      <>
        <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
        <path d="M11 18.5h2M12 7v6M9.5 9.5 12 7l2.5 2.5" />
      </>
    ),
    afa: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <circle cx="9" cy="11" r="2.2" />
        <path d="M5.8 16c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h4M14.5 13.5h3" />
      </>
    ),
    checker: (
      <>
        <path d="M2.5 9 12 4.5 21.5 9 12 13.5z" />
        <path d="M6.5 11v4.5c1.5 1.6 3.4 2.4 5.5 2.4s4-.8 5.5-2.4V11M21.5 9v5" />
      </>
    ),
    market: (
      <>
        <path d="M3 4h2.5l2.2 10.5h10.6L20.5 7H6.4" />
        <circle cx="9.5" cy="19" r="1.6" />
        <circle cx="17" cy="19" r="1.6" />
      </>
    ),
    track: (
      <>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5M8.5 11l2 2 3.5-4" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p[name]}
    </svg>
  );
}

type Service = { key: string; icon: string; title: string; sub: string; bg: string; dark?: boolean; href?: string; onClick?: () => void };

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
  const [query, setQuery] = useState("");
  const [airtimeOn, setAirtimeOn] = useState(false);
  // Which screen: the services home, all data packages, or the vendor's own products
  const [view, setView] = useState<"home" | "data" | "market">("home");

  useEffect(() => {
    const read = () => {
      const h = window.location.hash.replace("#", "");
      setView(h === "data" || (h === "market" && OWN_PRODUCTS) ? (h as "data" | "market") : "home");
      setQuery("");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  function go(v: "home" | "data" | "market") {
    window.location.hash = v === "home" ? "" : v;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Airtime button shows only when the admin has airtime switched on
  useEffect(() => {
    fetch("/api/airtime/initiate")
      .then((r) => r.json())
      .then((j) => setAirtimeOn(!!(j && j.enabled)))
      .catch(() => setAirtimeOn(false));
  }, []);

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

      // This vendor's own products (shown only on this store link) — hidden while OWN_PRODUCTS is off
      const { data: ls } = OWN_PRODUCTS
        ? await supabase.from("vendor_listings_public").select("*").eq("vendor_id", vendorId)
        : { data: [] as any[] };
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
      // MTN Data (the regular one, not Instant Data or AFA) always comes first;
      // the rest go from the cheapest starting price
      const rank = (c: any) => {
        const n = String(c.name || "").toLowerCase();
        return /mtn/.test(n) && /data/.test(n) && !/instant/.test(n) && !/afa/.test(n) ? 0 : 1;
      };
      list.sort((a, b) => rank(a) - rank(b) || startPrice(a) - startPrice(b) || a.name.localeCompare(b.name));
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

  if (loading)
    return (
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <div className="msp-chrome -mx-4 mb-5 h-40 rounded-b-[2rem]" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-2xl bg-line/60" style={{ animationDelay: i * 120 + "ms" }} />
          ))}
        </div>
      </main>
    );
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

  // Sort products into the services
  const isAfa = (c: Card) => /\bafa\b/i.test(c.name);
  const isCheckerCard = (c: Card) => /checker|\bresults?\b|waec|bece|wassce/i.test(c.name);
  const dataCards = cards.filter((c) => !c.listingId && !isAfa(c) && !isCheckerCard(c));
  const marketCards = cards.filter((c) => !!c.listingId);
  const afaCard = cards.find((c) => !c.listingId && isAfa(c));
  const base = view === "market" ? marketCards : dataCards;
  const q = query.trim().toLowerCase();
  const shown = q ? base.filter((c) => c.name.toLowerCase().includes(q) || c.variants.some((x) => x.name.toLowerCase().includes(q))) : base;
  const dataCount = dataCards.reduce((a, c) => a + Math.max(1, c.variants.length), 0);
  const initial = String(storeName || "M").trim().charAt(0).toUpperCase();

  // The service tiles on the store's home screen (two per row)
  const slugKey = encodeURIComponent(decodeURIComponent(params.slug).trim().toLowerCase());
  const services: Service[] = [];
  if (dataCards.length) {
    services.push({
      key: "data",
      icon: "data",
      title: "Buy Data",
      sub: "All networks \u00B7 " + dataCount + " packages",
      bg: "linear-gradient(145deg,#FFE15C 0%,#FFC400 55%,#F2A900 100%)",
      dark: true,
      onClick: () => go("data"),
    });
  }
  if (airtimeOn && vendorId) {
    services.push({
      key: "airtime",
      icon: "airtime",
      title: "Buy Airtime",
      sub: "MTN, Telecel and AT",
      bg: "linear-gradient(145deg,#FF7A7A 0%,#F01E2C 55%,#B8000F 100%)",
      href:
        "/airtime?vendor=" + encodeURIComponent(String(vendorId)) +
        "&store=" + encodeURIComponent(String(storeName || "")) +
        "&back=" + encodeURIComponent("/s/" + params.slug),
    });
  }
  if (afaCard) {
    const many = afaCard.variants.length > 1;
    services.push({
      key: "afa",
      icon: "afa",
      title: "Register AFA",
      sub: "MTN AFA registration",
      bg: "linear-gradient(145deg,#6AAEFF 0%,#1D6FE0 55%,#0A4AA8 100%)",
      href: many
        ? undefined
        : afaCard.variants.length === 1
        ? "/checkout?vendor=" + vendorId + "&variant=" + afaCard.variants[0].id
        : "/checkout?vendor=" + vendorId + "&product=" + afaCard.productId,
      onClick: many ? () => setOpenKey(afaCard.key) : undefined,
    });
  }
  if (hasChecker) {
    services.push({
      key: "checker",
      icon: "checker",
      title: "Results Checker",
      sub: "BECE and WASSCE vouchers",
      bg: "linear-gradient(145deg,#4EE3A8 0%,#10B981 55%,#047857 100%)",
      href: "/checker?s=" + slugKey,
    });
  }
  if (OWN_PRODUCTS) {
    services.push({
      key: "market",
      icon: "market",
      title: "My SuperMarket",
      sub: marketCards.length ? marketCards.length + " products" : "Shop this store",
      bg: "linear-gradient(145deg,#D7A6FF 0%,#9B5CF6 55%,#6D28D9 100%)",
      onClick: () => go("market"),
    });
  }
  services.push({
    key: "track",
    icon: "track",
    title: "Track my order",
    sub: "See where your order is",
    bg: "linear-gradient(145deg,#64748B 0%,#334155 55%,#0F172A 100%)",
    href: "/order-status",
  });

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16">
      <header className="msp-chrome relative -mx-4 mb-5 overflow-hidden rounded-b-[2rem] px-5 pb-6 pt-7 text-white shadow-xl">
        <span className="msp-drift pointer-events-none absolute -right-10 -top-14 h-48 w-48 rounded-full bg-gold/30 blur-3xl" />
        <span className="msp-drift-slow pointer-events-none absolute -bottom-16 left-4 h-40 w-40 rounded-full bg-white/10 blur-3xl" />
        <div className="msp-rise relative flex items-center gap-3">
          <span className="msp-badge msp-float h-14 w-14 rounded-2xl text-2xl">{initial}</span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-red-200">Official store</p>
            <h1 className="truncate text-2xl font-black leading-tight">{storeName}</h1>
          </div>
        </div>
        <div className="msp-rise relative mt-4 flex flex-wrap gap-2 text-[11px] font-bold" style={{ animationDelay: "120ms" }}>
          <span className="rounded-full bg-white/15 px-3 py-1">{"\u26A1"} Fast delivery</span>
          <span className="rounded-full bg-white/15 px-3 py-1">{"\u{1F4F1}"} Pay with MoMo</span>
          <span className="rounded-full bg-white/15 px-3 py-1">{"\u{1F512}"} Secure checkout</span>
        </div>
        {view !== "home" && base.length > 6 && (
          <div className="msp-rise relative mt-4" style={{ animationDelay: "200ms" }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search packages, e.g. MTN 5GB"
              className="w-full rounded-2xl border-0 bg-white/95 px-4 py-3 text-sm font-semibold text-ink shadow-lg outline-none placeholder:text-ink/40"
            />
          </div>
        )}
      </header>

      {view === "home" && cards.length > 0 && (
        <section className="relative -mx-4 -mt-9 rounded-t-[2rem] bg-gradient-to-b from-amber-50 via-white to-sky-50 px-4 pb-4 pt-6">
          <p className="msp-rise text-center text-sm font-extrabold text-ink/70">What would you like to buy today?</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {services.map((sv, i) => {
              const inner = (
                <>
                  <span className="msp-drift pointer-events-none absolute -right-6 -top-8 h-28 w-28 rounded-full bg-white/30 blur-2xl" />
                  <span
                    className={
                      "msp-float relative flex h-14 w-14 items-center justify-center rounded-2xl ring-1 backdrop-blur " +
                      (sv.dark ? "bg-black/10 text-[#1a1400] ring-black/10" : "bg-white/25 text-white ring-white/40")
                    }
                    style={{ animationDelay: i * 400 + "ms" }}
                  >
                    <Icon name={sv.icon} />
                  </span>
                  <span className={"relative mt-auto block text-[19px] font-black leading-tight " + (sv.dark ? "text-[#1a1400]" : "text-white drop-shadow")}>
                    {sv.title}
                  </span>
                  <span className={"relative mt-0.5 block text-[11px] font-bold " + (sv.dark ? "text-[#1a1400]/75" : "text-white/90")}>
                    {sv.sub}
                  </span>
                  <span
                    className={
                      "absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-sm font-black " +
                      (sv.dark ? "bg-black/10 text-[#1a1400]" : "bg-white/25 text-white")
                    }
                  >
                    {"\u203A"}
                  </span>
                </>
              );
              const cls = "msp-rise msp-lift relative flex aspect-square flex-col items-start overflow-hidden rounded-[1.75rem] p-4 text-left shadow-lg";
              const style = { backgroundImage: sv.bg, animationDelay: 80 + i * 70 + "ms" };
              return sv.href ? (
                <a key={sv.key} href={sv.href} className={cls} style={style}>
                  {inner}
                </a>
              ) : (
                <button key={sv.key} type="button" onClick={sv.onClick} className={cls} style={style}>
                  {inner}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {view !== "home" && (
        <div className="msp-rise mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => go("home")}
            className="rounded-pill bg-white px-4 py-2 text-sm font-extrabold text-ink shadow-sm ring-1 ring-line"
          >
            {"\u2039"} All services
          </button>
          <h2 className="text-xl font-black text-ink">{view === "data" ? "Buy Data" : "My SuperMarket"}</h2>
        </div>
      )}

      {view === "market" && marketCards.length === 0 && (
        <p className="py-10 text-center text-sm text-ink/60">This store has no products of its own yet.</p>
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

      {view !== "home" && q && shown.length === 0 && (
        <p className="py-8 text-center text-sm text-ink/60">Nothing matches &quot;{query}&quot;.</p>
      )}

      {view !== "home" && (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {shown.map((c, i) => {
          const fromPrice = c.variants.length
            ? Math.min(...c.variants.map((x) => x.price))
            : c.directPrice;
          const active = openKey === c.key;
          const tile = tileFor(c.name);
          return (
            <button
              key={c.key}
              onClick={() => setOpenKey(active ? null : c.key)}
              className={`msp-rise msp-lift group overflow-hidden rounded-2xl border bg-white text-left shadow-sm ${
                active ? "border-gold ring-2 ring-gold" : "border-line"
              }`}
              style={{ animationDelay: Math.min(i, 12) * 55 + "ms" }}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-paper">
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={c.imageUrl}
                    alt={c.name}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="relative flex h-full flex-col justify-between p-3" style={{ backgroundImage: tile.bg, color: tile.fg }}>
                    <span className="msp-drift pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/25 blur-xl" />
                    <span className="relative text-[10px] font-black uppercase tracking-[0.18em] opacity-80">{tile.sub}</span>
                    <span className="relative text-3xl font-black leading-none tracking-tight">{tile.tag}</span>
                    <span className="relative flex gap-1 opacity-70" aria-hidden="true">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      <span className="h-1.5 w-3 rounded-full bg-current" />
                      <span className="h-1.5 w-5 rounded-full bg-current" />
                    </span>
                  </div>
                )}
                {c.variants.length > 1 && (
                  <span className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                    {c.variants.length} packages
                  </span>
                )}
              </div>
              <div className="p-2.5">
                <div className="line-clamp-2 text-sm font-semibold leading-tight">{c.name}</div>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="text-sm font-black text-gold">
                    {c.variants.length ? "From " : ""}
                    {CED} {Number(fromPrice).toFixed(2)}
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs text-white transition-transform duration-300 group-hover:translate-x-0.5">
                    {"\u203A"}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      )}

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
                        {open.variants.map((x, i) => {
                          const on = selectedVariant(open)?.id === x.id;
                          return (
                            <button
                              key={x.id}
                              onClick={() => setVariantId({ ...variantId, [open.key]: x.id })}
                              className={`msp-rise rounded-2xl border-2 p-3 text-left transition-all duration-300 ${
                                on ? "scale-[1.02] border-gold bg-paper shadow-md" : "border-line bg-white"
                              }`}
                              style={{ animationDelay: 80 + Math.min(i, 12) * 35 + "ms" }}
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

      <footer className="mt-10 text-center text-[11px] font-semibold text-ink/40">
        Powered by Mayn Sales Point
      </footer>
    </main>
  );
}

// END OF FILE
