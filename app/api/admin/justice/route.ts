import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { justiceBalance } from "@/lib/suppliers/justice";
import { xpresBalance } from "@/lib/suppliers/xpres";
import { dispatchOrder, syncOne } from "@/lib/suppliers/dispatch";
import { sendPaidBatch } from "@/lib/suppliers/send-batch";
import { alertVendor, vendorAlertsOn, setVendorAlerts } from "@/lib/sms/order-alerts";

export const maxDuration = 60;

const FIELDS =
  "id, order_number, status, product_name, variant_name, customer_name, custom_field_values, supplier, supplier_status, supplier_order_id, supplier_message, supplier_sent_at, created_at";

async function isAdmin() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return !!data && (data.role === "admin" || data.role === "super_admin");
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = String(body.action || "");
  const admin: any = createAdminClient();

  if (action === "list") {
    // One page of supplier orders, filtered by product category and status
    const size = [30, 50, 100, 200, 400].includes(Number(body.size)) ? Number(body.size) : 30;
    const page = Math.max(1, Math.floor(Number(body.page) || 1));
    const cat = ["all", "mtn", "instant", "airtime", "ishare", "bigtime", "telecel", "other"].includes(body.cat) ? body.cat : "all";
    const state = ["all", "attention", "sent", "delivered", "replacing", "cancelled", "other"].includes(body.state)
      ? body.state
      : "all";
    const { data, error } = await admin.rpc("admin_supplier_orders", {
      p_cat: cat,
      p_state: state,
      p_offset: (page - 1) * size,
      p_limit: size,
      p_sort: body.sort === "old" ? "old" : "new",
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const d: any = data || {};
    return NextResponse.json({ rows: d.rows || [], total: Number(d.total) || 0, cats: d.cats || {}, states: d.states || {} });
  }

  // The live wallet cards: both balances and the last orders each supplier took (read only)
  if (action === "live") {
    const safe = (p: Promise<any>) => p.catch(() => ({ ok: false, message: "no answer" }));
    const last = (s: string) =>
      admin
        .from("orders")
        .select("order_number, supplier, product_name, variant_name, custom_field_values, supplier_sent_at")
        .eq("supplier", s)
        .not("supplier_order_id", "is", null)
        .not("supplier_sent_at", "is", null)
        .order("supplier_sent_at", { ascending: false })
        .limit(s === "justice" ? 12 : 4);
    const [justice, xpres, a, b] = await Promise.all([safe(justiceBalance()), safe(xpresBalance()), last("justice"), last("xpres")]);
    const orders = [...(a.data || []), ...(b.data || [])].map((o: any) => {
      const v = Object.values(o.custom_field_values || {}).map(String).find((x) => /^\+?\d{9,12}$/.test(x.replace(/\s/g, ""))) || "";
      return {
        order_number: o.order_number,
        supplier: o.supplier,
        pack: String(o.variant_name || o.product_name || "Data"),
        phone: v,
        at: o.supplier_sent_at,
      };
    });
    return NextResponse.json({ justice, xpres, orders });
  }

  if (action === "balance") {
    const r: any = await justiceBalance();
    return NextResponse.json(r);
  }

  if (action === "balance_xpres") {
    const r: any = await xpresBalance();
    return NextResponse.json(r);
  }

  if (action === "setting_get") {
    const { data } = await admin.from("msp_settings").select("value").eq("key", "justice_auto_send").maybeSingle();
    return NextResponse.json({ on: !!data && data.value === "on" });
  }

  if (action === "setting_set") {
    const value = body.on ? "on" : "off";
    const { error } = await admin
      .from("msp_settings")
      .upsert({ key: "justice_auto_send", value: value }, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ on: value === "on" });
  }

  // Vendor SMS alerts (delivered / queued) on or off
  if (action === "alerts_get") {
    return NextResponse.json({ on: await vendorAlertsOn(admin) });
  }

  if (action === "alerts_set") {
    const err = await setVendorAlerts(admin, !!body.on);
    if (err) return NextResponse.json({ error: err }, { status: 500 });
    return NextResponse.json({ on: !!body.on });
  }

  if (action === "sweep") {
    const r = await sendPaidBatch({ timeMs: 45000, max: 40 });
    return NextResponse.json(r);
  }

  if (action === "send_one") {
    const id = String(body.id || "");
    const r: any = await dispatchOrder(id, { force: true });
    return NextResponse.json(r);
  }

  if (action === "retry") {
    const id = String(body.id || "");
    // Muviin takes the money when it accepts an order and has kept it on failed ones, so an
    // accepted Muviin order is never sent again: that would charge the admin twice.
    const { data: cur } = await admin
      .from("orders")
      .select("supplier, supplier_order_id")
      .eq("id", id)
      .maybeSingle();
    if (cur && cur.supplier === "muviin" && cur.supplier_order_id) {
      return NextResponse.json(
        { error: "Muviin already took the money for this order. Sending it again would charge you twice." },
        { status: 400 }
      );
    }
    // Only orders the supplier clearly refused (failed) can be retried here.
    const { data: upd } = await admin
      .from("orders")
      .update({ supplier_status: null, supplier_message: null, status: "paid" })
      .eq("id", id)
      .eq("supplier_status", "failed")
      .select("id");
    if (!upd || upd.length === 0) {
      return NextResponse.json({ error: "Only failed orders can be retried." }, { status: 400 });
    }
    const r: any = await dispatchOrder(id, { force: true, retry: true });
    return NextResponse.json(r);
  }

  if (action === "refresh") {
    if (body.id) {
      const { data: o } = await admin.from("orders").select(FIELDS).eq("id", String(body.id)).maybeSingle();
      const r: any = await syncOne(o);
      return NextResponse.json(r);
    }
    const { data: list } = await admin
      .from("orders")
      .select(FIELDS)
      .eq("supplier_status", "sent")
      .order("created_at", { ascending: true })
      .limit(25);
    let done = 0;
    for (const o of list || []) {
      const r: any = await syncOne(o);
      if (r.ok) done++;
    }
    return NextResponse.json({ checked: (list || []).length, updated: done });
  }

  // Manual decisions for orders stuck in "review" or "failed".
  if (action === "mark_delivered") {
    const id = String(body.id || "");
    const { data: changed, error } = await admin
      .from("orders")
      .update({ supplier_status: "completed", status: "delivered", supplier_message: "Marked delivered by admin" })
      .eq("id", id)
      .in("supplier_status", ["review", "failed"])
      .select("id");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    let sms = "";
    if (changed && changed.length > 0) sms = await alertVendor(id, "delivered");
    return NextResponse.json({ ok: true, vendor_sms: sms });
  }

  if (action === "mark_not_sent") {
    const id = String(body.id || "");
    // Part of a BMI order already went out: sending the whole order again would give it twice
    const { data: gone } = await admin.from("bmi_parts").select("part, bmi_sends!inner(state)").eq("order_id", id).eq("bmi_sends.state", "part").in("state", ["sent", "delivered"]).limit(1);
    if (gone && gone.length) return NextResponse.json({ error: "Part of this order was already sent. Use Send the missing part under Instant MTN packages." }, { status: 400 });
    const { error } = await admin
      .from("orders")
      .update({ supplier_status: "failed", status: "paid", supplier_message: "Admin confirmed it was NOT sent" })
      .eq("id", id)
      .eq("supplier_status", "review");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
