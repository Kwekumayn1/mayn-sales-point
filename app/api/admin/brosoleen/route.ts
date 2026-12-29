import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { brosoleenBalance, brosoleenCatalog, telecelSettings } from "@/lib/suppliers/brosoleen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin settings for Telecel data through Brosoleen. Nothing here buys anything.
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: me } = user
    ? await supabase.from("profiles").select("role").eq("id", user.id).single()
    : { data: null as any };
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }

  const body: any = await request.json().catch(() => ({}));
  const admin: any = createAdminClient();
  const save = async (rows: { key: string; value: string }[]) => {
    const { error } = await admin.from("msp_settings").upsert(rows, { onConflict: "key" });
    return error ? String(error.message) : "";
  };

  if (body.action === "status") {
    const [settings, balance] = await Promise.all([telecelSettings(admin), brosoleenBalance()]);
    const { count } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "paid")
      .is("supplier_status", null)
      .ilike("product_name", "%telecel%");
    return NextResponse.json({ settings, balance, waiting: count || 0 });
  }

  if (body.action === "check") {
    const c = await brosoleenCatalog();
    // Keep Brosoleen's exact answer: their docs do not show it
    if (c.raw) await save([{ key: "brosoleen_catalog", value: JSON.stringify(c.raw).slice(0, 60000) }]);
    if (!c.ok) return NextResponse.json({ error: c.message });
    return NextResponse.json({ networks: c.networks });
  }

  if (body.action === "save") {
    const id = Number(body.networkId);
    const unit = Number(body.gbUnit);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Choose the Telecel network first." }, { status: 400 });
    if (unit !== 1000 && unit !== 1024) return NextResponse.json({ error: "Choose the size of 1GB first." }, { status: 400 });
    // A changed setting always switches auto-send off, so it is tested again first
    const err = await save([
      { key: "telecel_auto", value: "off" },
      { key: "telecel_network_id", value: String(id) },
      { key: "telecel_gb_unit", value: String(unit) },
    ]);
    return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  if (body.action === "auto") {
    if (body.on) {
      const s = await telecelSettings(admin);
      if (!s.networkId || !s.gbUnit) return NextResponse.json({ error: "Save the Telecel settings first." }, { status: 400 });
    }
    const err = await save([{ key: "telecel_auto", value: body.on ? "on" : "off" }]);
    return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
