// Admin: Results Checker prices, vendor profit, settings and sales
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cpServicePrice, checkerportReady } from "@/lib/suppliers/checkerport";
import { loadServices, getCheckerSettings, syncOpen, syncChecker, voucherPairs } from "@/lib/checker/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function isAdmin() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return !!data && (data.role === "admin" || data.role === "super_admin");
}

const money = (x: any) => Math.round(Number(x) * 100) / 100;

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

  if (action === "load") {
    const services = await loadServices(admin, false);
    const settings = await getCheckerSettings(admin);
    const costs: Record<string, number | null> = {};
    const notes: Record<string, string> = {};
    if (checkerportReady()) {
      const vals = await Promise.all(services.map((s) => cpServicePrice(s.price_name)));
      services.forEach((s, i) => {
        costs[s.key] = vals[i].price;
        notes[s.key] = vals[i].note;
        if (vals[i].note) console.error("CheckerPort price " + s.price_name + ":", vals[i].note);
      });
    }
    const { data: orders } = await admin
      .from("checker_orders")
      .select("reference, vendor_id, service_key, kind, channel, price, vendor_profit, phone, index_number, status, message, status_code, vouchers, profit_credited, sms_sent, created_at")
      .order("created_at", { ascending: false })
      .limit(60);
    const ids = Array.from(new Set((orders || []).map((o: any) => o.vendor_id)));
    const names: Record<string, string> = {};
    if (ids.length) {
      const { data: ps } = await admin.from("profiles").select("*").in("id", ids);
      (ps || []).forEach((p: any) => (names[p.id] = String(p.full_name || p.storefront_slug || p.phone || "Vendor")));
    }
    return NextResponse.json({
      ready: checkerportReady(),
      services,
      settings,
      costs,
      notes,
      orders: (orders || []).map((o: any) => ({
        ...o,
        vendor_name: names[o.vendor_id] || "",
        voucher_count: voucherPairs(o.vouchers).length,
        vouchers: undefined,
      })),
    });
  }

  if (action === "save") {
    const list: any[] = Array.isArray(body.services) ? body.services : [];
    for (const s of list) {
      const price = money(s.price);
      const profit = money(s.vendor_profit);
      if (!isFinite(price) || price < 0 || !isFinite(profit) || profit < 0) {
        return NextResponse.json({ error: "Prices must be numbers of 0 or more." }, { status: 400 });
      }
      if (profit >= price && s.active) {
        return NextResponse.json({ error: String(s.key) + ": vendor profit must be less than the price." }, { status: 400 });
      }
      const { error } = await admin
        .from("checker_services")
        .update({ price, vendor_profit: profit, active: !!s.active, updated_at: new Date().toISOString() })
        .eq("key", String(s.key));
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (body.settings) {
      const { error } = await admin
        .from("checker_settings")
        .update({
          sms_enabled: !!body.settings.sms,
          ussd_enabled: !!body.settings.ussd,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "sync") {
    const n = await syncOpen(admin, 15);
    return NextResponse.json({ ok: true, checked: n });
  }

  if (action === "check") {
    await syncChecker(admin, String(body.reference || ""));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
    
