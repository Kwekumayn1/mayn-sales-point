import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchBundle, moolreBundles, moolreSalesMissing, networkKey, refreshMoolrePrices } from "@/lib/suppliers/moolre-sales";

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

async function packages(admin: any) {
  const { data } = await admin
    .from("muviin_bundles")
    .select("variant_id, network, bundle, bundle_type, cost, price, vendor_profit, moolre_bundle, moolre_data, moolre_price")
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
    const { data: s } = await admin.from("msp_settings").select("key, value").in("key", [...Object.values(KEYS), "moolre_vendor_percent"]);
    const pct = Number((((s || []) as any[]).find((r) => r.key === "moolre_vendor_percent") || {}).value);
    const get = (k: string) => (((s || []) as any[]).find((r) => r.key === k) || {}).value === "moolre" ? "moolre" : "muviin";
    return NextResponse.json({
      airtime: get(KEYS.airtime),
      instant: get(KEYS.instant),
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
    const { data: p } = await admin.from("muviin_bundles").select("network").eq("variant_id", id).maybeSingle();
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
      if (cur && cur.value === "moolre") {
        return NextResponse.json({ error: "Instant Data is using Moolre. Choose another bundle, or switch back to Muviin first." }, { status: 400 });
      }
    }
    const { error } = await admin.from("muviin_bundles").update(upd).eq("variant_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { data: now } = await admin.from("msp_settings").select("value").eq("key", KEYS.instant).maybeSingle();
    if (now && now.value === "moolre") await admin.rpc("instant_apply", { p_to: "moolre" });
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
    if (uses(KEYS.instant)) {
      const { error: e } = await admin.rpc("instant_apply", { p_to: "moolre" });
      if (e) return NextResponse.json({ error: e.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "set") {
    const key = KEYS[String(body.what || "")];
    const to = String(body.to || "");
    if (!key || (to !== "muviin" && to !== "moolre")) return NextResponse.json({ error: "Unknown choice." }, { status: 400 });
    if (to === "moolre") {
      // Never switch to something that cannot deliver
      const r = await moolreBundles();
      if (!r.ok) return NextResponse.json({ error: "Moolre is not ready: " + r.message }, { status: 400 });
      if (body.what === "instant") await refreshMoolrePrices(admin, r.bundles);
    }
    // Instant Data: the supplier and the prices change together, or not at all
    if (body.what === "instant") {
      const { data: done, error: e } = await admin.rpc("instant_apply", { p_to: to });
      if (e) return NextResponse.json({ error: e.message }, { status: 500 });
      return NextResponse.json({ ok: true, off: (done && done.off) || [] });
    }
    // Airtime: the vendor's share comes out of the supplier's discount, so it changes with the supplier
    const { data: rows } = await admin
      .from("msp_settings")
      .select("key, value")
      .in("key", ["airtime_supplier", "airtime_vendor_percent", "airtime_percent_muviin", "moolre_vendor_percent"]);
    const val = (k: string) => String((((rows || []) as any[]).find((x) => x.key === k) || {}).value || "");
    if (val("airtime_supplier") !== to) {
      const next = to === "moolre" ? val("moolre_vendor_percent") || "1" : val("airtime_percent_muviin") || val("airtime_vendor_percent");
      const save = [{ key: "airtime_vendor_percent", value: next }];
      if (to === "moolre") save.push({ key: "airtime_percent_muviin", value: val("airtime_vendor_percent") || "0" });
      const { error: e } = await admin.from("msp_settings").upsert(save, { onConflict: "key" });
      if (e) return NextResponse.json({ error: e.message }, { status: 500 });
    }
    const { error } = await admin.from("msp_settings").upsert({ key, value: to }, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
