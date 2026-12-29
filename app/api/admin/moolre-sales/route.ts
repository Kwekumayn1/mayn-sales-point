import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { bundleName, bundleType, matchBundle, moolreBundles, moolreSalesMissing, networkKey } from "@/lib/suppliers/moolre-sales";
import { setReseller, type What } from "@/lib/suppliers/moolre-switch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin: choose who delivers Airtime and Instant Data (Muviin or Moolre), test the Moolre key,
// and link each Instant Data package to its Moolre bundle. Nothing here buys anything.
async function isAdmin(): Promise<boolean> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return !!data && (data.role === "admin" || data.role === "super_admin");
}

const KEYS: Record<string, string> = { airtime: "airtime_supplier", instant: "instant_supplier" };

// Products for bundles Muviin does not have. The names must contain "Instant Data".
const NETS: Record<string, { name: string; network: string; product: string; category: string; label: string }> = {
  telecel: { name: "Telecel", network: "TELECEL DATA", product: "TELECEL DATA Instant Data", category: "TELECEL INSTANT DATA", label: "Instant(Voda)" },
  at: { name: "AT", network: "AT DATA", product: "AT DATA Instant Data", category: "AT INSTANT DATA", label: "Instant(AT)" },
  mtn: { name: "MTN", network: "MTN DATA", product: "MTN DATA Instant Data", category: "MTN INSTANT DATA", label: "Instant(MTNn)" },
};

async function packages(admin: any) {
  const { data } = await admin
    .from("muviin_bundles")
    .select("variant_id, network, bundle_id, bundle, bundle_type, cost, price, vendor_profit, moolre_bundle, moolre_data, moolre_price")
    .order("cost");
  const rows: any[] = data || [];
  const ids = rows.map((r) => r.variant_id);
  const { data: vars } = ids.length
    ? await admin.from("product_variants").select("id, name, is_active").in("id", ids)
    : { data: [] };
  const vm: Record<string, any> = {};
  for (const v of (vars || []) as any[]) vm[v.id] = v;
  return rows
    .filter((r) => vm[r.variant_id])
    .map((r) => ({ ...r, name: vm[r.variant_id].name, active: vm[r.variant_id].is_active !== false }));
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const admin: any = createAdminClient();
  const action = String(body.action || "");

  if (action === "status") {
    const { data: s } = await admin.from("msp_settings").select("key, value").in("key", [...Object.values(KEYS), "moolre_vendor_percent", "moolre_auto_switch"]);
    const pct = Number((((s || []) as any[]).find((r) => r.key === "moolre_vendor_percent") || {}).value);
    const get = (k: string) => (((s || []) as any[]).find((r) => r.key === k) || {}).value === "moolre" ? "moolre" : "muviin";
    return NextResponse.json({
      airtime: get(KEYS.airtime),
      instant: get(KEYS.instant),
      auto: (((s || []) as any[]).find((r) => r.key === "moolre_auto_switch") || {}).value === "on",
      vendorPercent: Number.isFinite(pct) ? pct : 1,
      missing: moolreSalesMissing(),
      packages: await packages(admin),
    });
  }

  if (action === "bundles") {
    const r = await moolreBundles();
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
    return NextResponse.json({ bundles: r.bundles });
  }

  // Links every package that has one clear match; the rest are left for the admin to choose
  if (action === "match") {
    const r = await moolreBundles();
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
    let linked = 0;
    const left: string[] = [];
    for (const p of await packages(admin)) {
      if (p.moolre_bundle && r.bundles.some((b) => b.bundle === p.moolre_bundle && b.network === networkKey(p.network))) continue;
      const m = matchBundle(p, r.bundles);
      if (!m) {
        left.push(p.name);
        continue;
      }
      await admin
        .from("muviin_bundles")
        .update({ moolre_bundle: m.bundle, moolre_data: m.data, moolre_price: m.price })
        .eq("variant_id", p.variant_id);
      linked++;
    }
    return NextResponse.json({ ok: true, linked, left, bundles: r.bundles });
  }

  if (action === "link") {
    const id = String(body.variantId || "");
    const { data: p } = await admin.from("muviin_bundles").select("network, bundle_id").eq("variant_id", id).maybeSingle();
    if (!p) return NextResponse.json({ error: "Package not found." }, { status: 404 });
    let upd: any = { moolre_bundle: null, moolre_data: null, moolre_price: null };
    if (body.bundle) {
      const r = await moolreBundles();
      if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
      const b = r.bundles.find((x) => x.bundle === String(body.bundle) && x.network === networkKey(p.network));
      if (!b) return NextResponse.json({ error: "Moolre does not sell that bundle on this network." }, { status: 400 });
      upd = { moolre_bundle: b.bundle, moolre_data: b.data, moolre_price: b.price };
    } else {
      const { data: cur } = await admin.from("msp_settings").select("value").eq("key", KEYS.instant).maybeSingle();
      if ((cur && cur.value === "moolre") || Number(p.bundle_id) === 0) {
        return NextResponse.json({ error: "This package is sold through Moolre. Choose another bundle, or turn the package off below." }, { status: 400 });
      }
    }
    const { error } = await admin.from("muviin_bundles").update(upd).eq("variant_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { data: now } = await admin.from("msp_settings").select("value").eq("key", KEYS.instant).maybeSingle();
    await admin.rpc("instant_apply", { p_to: now && now.value === "moolre" ? "moolre" : "muviin" });
    return NextResponse.json({ ok: true });
  }

  // The vendor's share of each Moolre sale, taken from Moolre's 5% discount
  if (action === "percent") {
    const n = Number(body.percent);
    if (!Number.isFinite(n) || n < 0 || n > 4) return NextResponse.json({ error: "Enter a share from 0 to 4 percent." }, { status: 400 });
    const v = String(Math.round(n * 100) / 100);
    const { data: rows } = await admin.from("msp_settings").select("key, value").in("key", Object.values(KEYS));
    const uses = (k: string) => ((rows || []) as any[]).some((x) => x.key === k && x.value === "moolre");
    const save = [{ key: "moolre_vendor_percent", value: v }];
    if (uses(KEYS.airtime)) save.push({ key: "airtime_vendor_percent", value: v });
    const { error } = await admin.from("msp_settings").upsert(save, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { error: e } = await admin.rpc("instant_apply", { p_to: uses(KEYS.instant) ? "moolre" : "muviin" });
    if (e) return NextResponse.json({ error: e.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "set") {
    const what = String(body.what || "");
    const to = String(body.to || "");
    if (!KEYS[what] || (to !== "muviin" && to !== "moolre")) return NextResponse.json({ error: "Unknown choice." }, { status: 400 });
    const r = await setReseller(admin, what as What, to);
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
    // Going back to Muviin by hand also turns the automatic switch off
    if (to === "muviin") await admin.from("msp_settings").upsert([{ key: "moolre_auto_switch", value: "off" }], { onConflict: "key" });
    return NextResponse.json({ ok: true, off: r.off });
  }

  if (action === "auto") {
    const { error } = await admin
      .from("msp_settings")
      .upsert([{ key: "moolre_auto_switch", value: body.on ? "on" : "off" }], { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  // Sell more Moolre bundles (Telecel and others): price, name and network come from Moolre's own list
  if (action === "add") {
    const wanted: string[] = Array.isArray(body.bundles) ? body.bundles.map(String).slice(0, 100) : [];
    const net = String(body.network || "");
    const N = NETS[net];
    if (!N) return NextResponse.json({ error: "Choose a network." }, { status: 400 });
    if (!wanted.length) return NextResponse.json({ error: "Tick at least one package." }, { status: 400 });
    const r = await moolreBundles();
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
    const { data: have } = await admin.from("muviin_bundles").select("moolre_bundle, network");
    const sold = new Set(((have || []) as any[]).filter((x) => x.moolre_bundle).map((x) => networkKey(x.network) + ":" + x.moolre_bundle));
    const list = r.bundles.filter((b) => b.network === net && wanted.indexOf(b.bundle) !== -1 && b.price > 0 && !sold.has(net + ":" + b.bundle));
    if (!list.length) return NextResponse.json({ error: "Those packages are already on sale." }, { status: 400 });

    // Product, its USSD menu and the "number" question: reuse, or create the first time
    const { data: old } = await admin.from("products").select("id").ilike("name", N.product).limit(1);
    let productId: string = old && old[0] ? old[0].id : "";
    if (!productId) {
      const { data: cat } = await admin.from("product_categories").select("id").ilike("name", N.category).limit(1);
      let categoryId = cat && cat[0] ? cat[0].id : "";
      if (!categoryId) {
        const { data: c, error } = await admin
          .from("product_categories")
          .insert({ name: N.category, ussd_label: N.label, ussd_sort: 6 })
          .select("id")
          .single();
        if (error) return NextResponse.json({ error: "Could not create the category: " + error.message }, { status: 500 });
        categoryId = c.id;
      }
      const { data: p, error } = await admin
        .from("products")
        .insert({ name: N.product, description: "Instant data delivered by " + N.name + ".", category_id: categoryId, is_active: true })
        .select("id")
        .single();
      if (error) return NextResponse.json({ error: "Could not create the product: " + error.message }, { status: 500 });
      productId = p.id;
    }
    const { data: fields } = await admin.from("product_fields").select("id").eq("product_id", productId);
    if (!fields || !fields.length) {
      const { error } = await admin
        .from("product_fields")
        .insert({ product_id: productId, label: "Beneficiary number", field_type: "tel", is_required: true, sort_order: 0 });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const { data: vs } = await admin.from("product_variants").select("name").eq("product_id", productId);
    const names = new Set(((vs || []) as any[]).map((v) => String(v.name).toLowerCase()));
    let order = names.size;
    let added = 0;
    for (const b of list.sort((x, y) => x.price - y.price)) {
      const type = bundleType(b);
      let name = bundleName(b);
      if (names.has(name.toLowerCase())) name += " GHS" + b.price;
      names.add(name.toLowerCase());
      const { data: v, error } = await admin
        .from("product_variants")
        .insert({ product_id: productId, name, base_price: b.price, is_active: true, sort_order: order++ })
        .select("id")
        .single();
      if (error) return NextResponse.json({ error: "Could not add " + name + ": " + error.message }, { status: 500 });
      const { error: e2 } = await admin.from("muviin_bundles").insert({
        variant_id: v.id,
        product_id: productId,
        network: N.network,
        bundle_id: 0, // sold only through Moolre
        bundle: b.data,
        bundle_type: type,
        validity: b.validity,
        cost: b.price,
        price: b.price,
        vendor_profit: 0,
        moolre_bundle: b.bundle,
        moolre_data: b.data,
        moolre_price: b.price,
      });
      if (e2) {
        // Never leave a package on sale that cannot be delivered
        await admin.from("product_variants").delete().eq("id", v.id);
        return NextResponse.json({ error: "Could not add " + name + ": " + e2.message }, { status: 500 });
      }
      added++;
    }
    // Vendor share, then every vendor's price
    const { data: cur } = await admin.from("msp_settings").select("value").eq("key", KEYS.instant).maybeSingle();
    const { error: e3 } = await admin.rpc("instant_apply", { p_to: cur && cur.value === "moolre" ? "moolre" : "muviin" });
    if (e3) return NextResponse.json({ error: "Added, but prices were not finished: " + e3.message }, { status: 500 });
    const { error: e4 } = await createClient().rpc("muviin_fill_vendor_prices");
    if (e4) return NextResponse.json({ error: "Added, but vendor prices were not filled: " + e4.message }, { status: 500 });
    return NextResponse.json({ ok: true, added });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
