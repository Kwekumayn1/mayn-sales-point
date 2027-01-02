import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { brosoleenBalance, brosoleenCatalog } from "@/lib/suppliers/brosoleen";
import { parseSizeGb } from "@/lib/suppliers/justice";
import { bmiSettings, bmiSpentToday, cleanScale, finishBmi, queuedSince, sendBmi } from "@/lib/suppliers/bmi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The BMI packages in Brosoleen's list. The other MTN kinds there are not BMI (U2U waits for the same check).
function bmiPackages(raw: any): { net: number; gb: number; price: number }[] {
  return (Array.isArray(raw && raw.packages) ? raw.packages : [])
    .filter((p: any) => /bmi/i.test(String(p.network || "")) && Number(p.volume) >= 1 && Number(p.console_price) > 0)
    .map((p: any) => ({ net: Number(p.network_id), gb: Number(p.volume), price: Number(p.console_price) }))
    .sort((a: any, b: any) => a.gb - b.gb);
}

// Admin: instant MTN packages for orders queued too long. Only "one" buys something right away.
export async function POST(request: Request) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) return NextResponse.json({ error: "Admins only." }, { status: 403 });

  const body: any = await request.json().catch(() => ({}));
  const save = async (rows: Record<string, string>) => {
    const { error } = await admin.from("msp_settings").upsert(Object.entries(rows).map(([key, value]) => ({ key, value })), { onConflict: "key" });
    return error ? String(error.message) : "";
  };
  const bad = (m: string, status = 400) => NextResponse.json({ error: m }, { status });
  let note = "";

  if (body.action === "save") {
    const scale = cleanScale(body.scale);
    const minutes = Math.round(Number(body.minutes));
    const limit = Number(body.dayLimit);
    if (!(minutes >= 10 && minutes <= 1440)) return bad("The waiting time must be from 10 to 1440 minutes.");
    if (!(limit >= 0 && limit <= 20000)) return bad("Enter the daily limit in cedis.");
    const e = await save({
      bmi_scale: JSON.stringify(scale), bmi_minutes: String(minutes), bmi_day_limit: limit.toFixed(2), bmi_customer_sms: body.customerSms ? "on" : "off",
    });
    if (e) return bad(e, 500);
  } else if (body.action === "switch") {
    const s = await bmiSettings(admin);
    if (body.on && !s.scale.length) return bad("Save at least one package in the table first.");
    if (body.on && !(s.dayLimit > 0)) return bad("Save a daily limit first.");
    // "since": only orders sent from now on, unless the admin chose to include the ones already waiting
    const e = await save(
      body.on
        ? { bmi_on: "on", bmi_note: "", bmi_since: body.old ? "2026-01-01T00:00:00.000Z" : new Date().toISOString() }
        : { bmi_on: "off" }
    );
    if (e) return bad(e, 500);
  } else if (body.action === "vendor") {
    const e = await save(body.on ? { bmi_vendor: "on", bmi_note: "" } : { bmi_vendor: "off" });
    if (e) return bad(e, 500);
  } else if (body.action === "prices") {
    const c: any = await brosoleenCatalog();
    if (!c.ok) return bad(c.message);
    const fresh = bmiPackages(c.raw);
    // The saved table follows the new prices
    const scale = (await bmiSettings(admin)).scale.map((r) => ({
      gb: r.gb, parts: r.parts.map((p) => ({ ...p, cost: (fresh.find((f) => f.net === p.net && f.gb === p.gb) || { price: p.cost }).price })),
    }));
    const e = await save({ brosoleen_catalog: JSON.stringify(c.raw).slice(0, 60000), bmi_scale: JSON.stringify(scale) });
    if (e) return bad(e, 500);
  } else if (body.action === "one") {
    const { data: o } = await admin.from("orders").select("id").eq("order_number", String(body.order || "").trim().toUpperCase()).maybeSingle();
    if (!o) return bad("Order not found.");
    const r = await sendBmi(admin, o.id, { now: true, userId: u.user.id });
    if (r.result !== "sent") return bad(r.note);
    note = r.note;
  } else if (body.action === "finish") {
    const r = await finishBmi(admin, String(body.id || ""), !!body.unsureToo);
    if (r.result !== "sent") return bad(r.note);
    note = r.note;
  }

  const [s, spent, balance, cat, vars, queued, last] = await Promise.all([
    bmiSettings(admin),
    bmiSpentToday(admin),
    brosoleenBalance(),
    admin.from("msp_settings").select("value").eq("key", "brosoleen_catalog").maybeSingle(),
    admin.from("product_variants").select("name, base_price, products!inner(name)").eq("products.name", "MTN DATA").eq("is_active", true),
    admin.from("orders").select("id, order_number, variant_name, base_price, queued_at, supplier_sent_at, created_at").eq("supplier", "justice").eq("supplier_status", "sent").eq("product_name", "MTN DATA").ilike("supplier_message", "%queue%").order("supplier_sent_at", { ascending: false }).limit(300),
    admin.from("bmi_sends").select("order_id, order_number, from_gb, to_gb, cost, state, note, created_at").order("created_at", { ascending: false }).limit(15),
  ]);
  if (balance.ok) await save({ bmi_balance: String((balance as any).cedis) });
  let packages: any[] = [];
  try {
    packages = bmiPackages(JSON.parse(String((cat.data && cat.data.value) || "{}")));
  } catch {
    packages = [];
  }
  const sizes = ((vars.data || []) as any[]).map((v) => ({ gb: parseSizeGb(v.name), price: Number(v.base_price) })).filter((v) => v.gb).sort((a: any, b: any) => a.gb - b.gb);
  const waiting = ((queued.data || []) as any[]).map((o) => ({ order: o.order_number, gb: parseSizeGb(o.variant_name), minutes: Math.floor((Date.now() - queuedSince(o)) / 60000) }));
  const partIds = ((last.data || []) as any[]).filter((x) => x.state === "part").map((x) => x.order_id);
  const { data: parts } = partIds.length ? await admin.from("bmi_parts").select("order_id, gb, cost, state").in("order_id", partIds).order("part") : { data: [] };
  for (const x of (last.data || []) as any[]) x.parts = ((parts || []) as any[]).filter((p) => p.order_id === x.order_id);
  return NextResponse.json({ settings: s, spent, balance, packages, sizes, waiting, last: last.data || [], note });
}

// END OF FILE
