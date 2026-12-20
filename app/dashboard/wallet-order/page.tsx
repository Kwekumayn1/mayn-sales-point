"use client";

// Buy for Customer: pick a product, pick a package in the pop-up, then
// Continue to the checkout page to enter the customer's number and pay
// from the purchase wallet (same steps a customer sees on the store link).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { sortVariants } from "./sort-helper";
import BuySheet from "./buy-sheet";

type Product = { id: string; name: string; base_price: number; image_url?: string | null; description?: string | null };
type Variant = { id: string; product_id: string; name: string; base_price: number };

const money = (n: number) => "GHS " + Number(n).toFixed(2);

export default function WalletOrderPage() {
  const supabase: any = createClient();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [balance, setBalance] = useState(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Product | null>(null);
  const [variantId, setVariantId] = useState("");

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const uid = u?.user?.id;
      if (!uid) {
        setError("Please sign in.");
        setLoading(false);
        return;
      }
      const [p, v, c, w] = await Promise.all([
        supabase.from("products").select("id,name,base_price,image_url,description").eq("is_active", true).order("name"),
        supabase.from("product_variants").select("id,product_id,name,base_price").eq("is_active", true).order("name"),
        supabase.rpc("my_buying_prices"),
        supabase.rpc("my_wallet_balances"),
      ]);
      const cm: Record<string, number> = {};
      for (const r of (c.data || []) as any[]) cm[r.kind + ":" + r.item_id] = Number(r.price);
      setCosts(cm);
      if (p.error) setError(p.error.message);
      setProducts((p.data || []) as Product[]);
      setVariants((v.data || []) as Variant[]);
      const wr = Array.isArray(w.data) ? w.data[0] : w.data;
      setBalance(wr ? Number(wr.purchase) || 0 : 0);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const costOfProduct = (p: Product) => costs["product:" + p.id] ?? Number(p.base_price);
  const costOfVariant = (v: Variant) => costs["variant:" + v.id] ?? Number(v.base_price);
  const variantsOf = (pid: string) => sortVariants(variants.filter((x) => x.product_id === pid), costOfVariant);

  const tiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .map((p) => {
        const vs = variantsOf(p.id);
        const price = vs.length ? Math.min(...vs.map((x) => costOfVariant(x))) : costOfProduct(p);
        return { p, price, hasVariants: vs.length > 0 };
      })
      .sort((a, b) => a.price - b.price || a.p.name.localeCompare(b.p.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, variants, costs, search]);

  // While the pop-up is open: stop the page behind it scrolling, Esc closes it
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="mx-auto max-w-4xl p-4 pb-10">
      <h1 className="text-xl font-bold text-indigo">Buy for Customer</h1>
      <div className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-white p-4">
        <div>
          <div className="text-xs text-ink/60">Purchase wallet balance</div>
          <div className="text-2xl font-bold text-ink">{money(balance)}</div>
        </div>
        <Link href="/dashboard/wallet" className="rounded-pill bg-gold px-4 py-2 text-sm font-semibold text-white">
          Top up
        </Link>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search products"
        className="mt-4 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm"
      />

      <Link
        href="/dashboard/wallet-order/airtime"
        className="msp-lift mt-4 flex items-center justify-between rounded-2xl p-4 text-white shadow-md"
        style={{ backgroundImage: "linear-gradient(120deg,#FFCC00 0%,#E60000 52%,#0057B8 100%)" }}
      >
        <span>
          <span className="block text-base font-black drop-shadow">Airtime</span>
          <span className="block text-xs font-semibold text-white/90 drop-shadow">Any amount, MTN, Telecel and AT</span>
        </span>
        <span className="rounded-pill bg-white px-4 py-2 text-sm font-black text-ink">Buy</span>
      </Link>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {loading && <p className="mt-4 text-sm text-ink/60">Loading...</p>}
      {!loading && tiles.length === 0 && <p className="mt-4 text-sm text-ink/60">No products found.</p>}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(({ p, price, hasVariants }) => (
          <button
            key={p.id}
            onClick={() => {
              setOpen(p);
              setVariantId("");
            }}
            className="overflow-hidden rounded-2xl border border-line bg-white text-left shadow-sm transition active:scale-95"
          >
            <div className="aspect-square w-full bg-paper">
              {p.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-3xl text-indigo-light/40">{"▢"}</div>
              )}
            </div>
            <div className="p-2.5">
              <div className="line-clamp-2 text-sm font-semibold leading-tight text-ink">{p.name}</div>
              <div className="mt-1 text-sm font-bold text-indigo">
                {hasVariants ? "From " : ""}
                {money(price)}
              </div>
            </div>
          </button>
        ))}
      </div>

      {open && (
        <BuySheet
          open={open}
          balance={balance}
          openVariants={variantsOf(open.id)}
          costOfVariant={costOfVariant}
          costOfProduct={costOfProduct}
          variantId={variantId}
          setVariantId={setVariantId}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

// END OF FILE
