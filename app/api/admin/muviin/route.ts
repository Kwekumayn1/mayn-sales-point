import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { muviinReady, muviinNetworks, muviinBundles, muviinBalance } from "@/lib/suppliers/muviin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin: Instant Data (Muviin). Lists Muviin networks and bundles, creates
// "<Network> Instant Data" products with one package per bundle, and keeps
// each package linked to its Muviin bundle.
// Like the Results Checker, every vendor is equal: one customer price and
// one vendor profit per package, set here. No team or affiliate shares.

async function adminUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return data && (data.role === "admin" || data.role === "super_admin") ? supabase : null;
}

const r2 = (n: any) => Math.round(Number(n || 0) * 100) / 100;

// Package name shown to customers: size (GB written as GiB) + Muviin's type,
// e.g. "412.85MB Midnight", "1.54GiB Video". No expiry tag.
function packageName(bundle: any, type: any): string {
  const size = String(bundle || "").trim().replace(/(\d)\s*GB\b/gi, "$1GiB");
  const t = String(type || "").trim();
  const nice = t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : "";
  return (size + (nice ? " " + nice : "")).trim();
}

// Fills in the package type for linked packages that do not have it yet,
// and renames them to "size type" (one Muviin call per network)
async function fillTypes(admin: any) {
  const { data: rows } = await admin
    .from("muviin_bundles")
    .select("variant_id, network_id, bundle_id, bundle")
    .is("bundle_type", null);
  const list: any[] = rows || [];
  if (list.length === 0 || !muviinReady()) return 0;
  let fixed = 0;
  const nets = Array.from(new Set(list.map((r) => Number(r.network_id)).filter((n) => n > 0)));
  for (const net of nets) {
    const r = await muviinBundles(net);
    if (!r.ok) continue;
    for (const row of list.filter((x) => Number(x.network_id) === net)) {
      const b = r.bundles.find((x) => Number(x.bundleId) === Number(row.bundle_id));
      if (!b) continue;
      const type = String(b.type || "").trim() || "Regular";
      await admin.from("muviin_bundles").update({ bundle_type: type, validity: b.validity || null }).eq("variant_id", row.variant_id);
      await admin.from("product_variants").update({ name: packageName(row.bundle || b.bundle, type) }).eq("id", row.variant_id);
      fixed++;
    }
  }
  return fixed;
}

export async function POST(request: Request) {
  const userDb: any = await adminUser();
  if (!userDb) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = String(body.action || "");
  const admin: any = createAdminClient();

  async function fillVendors(): Promise<string> {
    const { data, error } = await userDb.rpc("muviin_fill_vendor_prices");
    return error ? " Vendor prices: " + error.message : " All vendors now sell at your prices (" + (data || 0) + " new).";
  }

  if (action === "status") {
    // Packages added before types were saved get their type and new name now
    await fillTypes(admin);
    const [bal, nets, links, cats] = await Promise.all([
      muviinReady() ? muviinBalance() : Promise.resolve({ ok: false, message: "MUVIIN_DATA_API_KEY is not set in Vercel." }),
      muviinReady() ? muviinNetworks() : Promise.resolve({ ok: false, message: "" }),
      admin
        .from("muviin_bundles")
        .select("variant_id, product_id, network_id, network, bundle_id, bundle, bundle_type, validity, cost, price, vendor_profit")
        .order("network")
        .order("cost"),
      admin.from("product_categories").select("id, name").order("name"),
    ]);
    const rows: any[] = links.data || [];
    const vids = rows.map((r) => r.variant_id);
    const { data: vars } = vids.length
      ? await admin.from("product_variants").select("id, name, base_price, is_active, product_id").in("id", vids)
      : { data: [] };
    const pids = Array.from(new Set(rows.map((r) => r.product_id)));
    const { data: prods } = pids.length ? await admin.from("products").select("id, name").in("id", pids) : { data: [] };
    const vmap: Record<string, any> = {};
    for (const v of (vars || []) as any[]) vmap[v.id] = v;
    const pmap: Record<string, string> = {};
    for (const p of (prods || []) as any[]) pmap[p.id] = p.name;
    return NextResponse.json({
      ready: muviinReady(),
      balance: (bal as any).ok ? (bal as any).balance : null,
      balanceError: (bal as any).ok ? "" : (bal as any).message,
      networks: (nets as any).ok ? (nets as any).networks : [],
      networksError: (nets as any).ok ? "" : (nets as any).message,
      networksRaw: (nets as any).ok && (nets as any).networks.length === 0 ? (nets as any).raw : "",
      categories: cats.data || [],
      links: rows.map((r) => ({
        ...r,
        cost: Number(r.cost),
        price: r.price === null ? null : Number(r.price),
        vendor_profit: Number(r.vendor_profit || 0),
        product_name: pmap[r.product_id] || "",
        variant_name: vmap[r.variant_id] ? vmap[r.variant_id].name : "(deleted)",
        active: vmap[r.variant_id] ? vmap[r.variant_id].is_active !== false : false,
      })),
    });
  }

  // Airtime: on/off and the vendor % (same for every vendor)
  if (action === "airtime_get") {
    const { data } = await admin.rpc("airtime_info");
    return NextResponse.json({ airtime: data || { enabled: false, percent: 0 } });
  }
  if (action === "airtime_set") {
    const { error } = await userDb.rpc("airtime_admin_set", { p_enabled: !!body.enabled, p_percent: Number(body.percent) });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === "bundles") {
    const r = await muviinBundles(Number(body.networkId));
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 502 });
    return NextResponse.json({ bundles: r.bundles });
  }

  // Create / update "<Network> Instant Data" with the chosen bundles
  if (action === "import") {
    const networkId = Number(body.networkId);
    const networkName = String(body.networkName || "").trim();
    const productName = String(body.productName || "").trim();
    const items: any[] = Array.isArray(body.items) ? body.items : [];
    if (!productName) return NextResponse.json({ error: "Enter a product name." }, { status: 400 });
    if (!/instant\s*data/i.test(productName)) {
      return NextResponse.json({ error: 'The product name must contain "Instant Data" so orders go to Muviin.' }, { status: 400 });
    }
    if (items.length === 0) return NextResponse.json({ error: "Tick at least one bundle." }, { status: 400 });
    for (const it of items) {
      if (!(Number(it.price) > 0)) return NextResponse.json({ error: "Every ticked bundle needs a customer price above 0." }, { status: 400 });
      if (!(Number(it.vendorProfit) >= 0)) return NextResponse.json({ error: it.bundle + ": vendor profit cannot be below 0." }, { status: 400 });
      if (r2(Number(it.price) - Number(it.vendorProfit)) < r2(it.cost)) {
        return NextResponse.json(
          { error: it.bundle + ": customer price minus vendor profit is below the Muviin price." },
          { status: 400 }
        );
      }
    }

    // Product: reuse one with the same name, or create it
    const { data: existing } = await admin.from("products").select("id").ilike("name", productName).limit(1);
    let productId = existing && existing[0] ? existing[0].id : "";
    if (!productId) {
      const { data: made, error } = await admin
        .from("products")
        .insert({
          name: productName,
          description: "Instant data delivered by " + (networkName || "the network") + ".",
          category_id: body.categoryId || null,
          is_active: true,
        })
        .select("id")
        .single();
      if (error) return NextResponse.json({ error: "Could not create the product: " + error.message }, { status: 500 });
      productId = made.id;
    } else if (body.categoryId) {
      await admin.from("products").update({ category_id: body.categoryId }).eq("id", productId);
    }

    // The customer's number, asked at checkout and on USSD
    const { data: fields } = await admin.from("product_fields").select("id").eq("product_id", productId);
    if (!fields || fields.length === 0) {
      await admin
        .from("product_fields")
        .insert({ product_id: productId, label: "Beneficiary number", field_type: "tel", is_required: true, sort_order: 0 });
    }

    // Packages
    const { data: oldLinks } = await admin.from("muviin_bundles").select("variant_id, bundle_id").eq("product_id", productId);
    const byBundle: Record<string, string> = {};
    for (const l of (oldLinks || []) as any[]) byBundle[String(l.bundle_id)] = l.variant_id;
    let added = 0;
    let updated = 0;
    let order = (oldLinks || []).length;
    for (const it of items) {
      const name = packageName(it.bundle, it.type);
      const link = {
        product_id: productId,
        network_id: networkId,
        network: networkName,
        bundle_id: Number(it.bundleId),
        bundle: String(it.bundle || ""),
        bundle_type: String(it.type || "").trim() || "Regular",
        validity: String(it.validity || ""),
        cost: r2(it.cost),
        price: r2(it.price),
        vendor_profit: r2(it.vendorProfit),
        updated_at: new Date().toISOString(),
      };
      const vid = byBundle[String(it.bundleId)];
      if (vid) {
        await admin
          .from("product_variants")
          .update({ name, base_price: r2(it.price - it.vendorProfit), is_active: true })
          .eq("id", vid);
        await admin.from("muviin_bundles").update(link).eq("variant_id", vid);
        updated++;
      } else {
        const { data: v, error } = await admin
          .from("product_variants")
          .insert({ product_id: productId, name, base_price: r2(it.price - it.vendorProfit), is_active: true, sort_order: order++ })
          .select("id")
          .single();
        if (error) return NextResponse.json({ error: "Could not add " + name + ": " + error.message }, { status: 500 });
        await admin.from("muviin_bundles").insert({ variant_id: v.id, ...link });
        added++;
      }
    }
    const note = await fillVendors();
    return NextResponse.json({ ok: true, text: productName + ": " + added + " package(s) added, " + updated + " updated." + note });
  }

  // Change one package's customer price and vendor profit (every vendor follows)
  if (action === "price") {
    const { error } = await userDb.rpc("muviin_set_package", {
      p_variant: body.variantId,
      p_price: r2(body.price),
      p_vendor_profit: r2(body.vendorProfit),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  // Point a package at a different Muviin bundle
  if (action === "remap") {
    const { error } = await admin
      .from("muviin_bundles")
      .update({
        bundle_id: Number(body.bundleId),
        bundle: String(body.bundle || ""),
        validity: String(body.validity || ""),
        cost: r2(body.cost),
        updated_at: new Date().toISOString(),
      })
      .eq("variant_id", body.variantId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  // Turn a package on or off (keeps its history)
  if (action === "active") {
    const { error } = await admin.from("product_variants").update({ is_active: !!body.on }).eq("id", body.variantId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "fill") {
    return NextResponse.json({ ok: true, text: (await fillVendors()).trim() });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
