import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupMoolre, judge } from "@/lib/payments/moolre-lookup";
import { orderTotalDue } from "@/lib/payments/fees";
import { CHECK_FIELDS, checkOrder, markOrderPaid, sweepPending } from "@/lib/payments/check-orders";

export const maxDuration = 60;

const FIELDS = CHECK_FIELDS;

async function isAdmin() {
  const supabase: any = createClient();
  const { data } = await supabase.auth.getUser();
  const user = data ? data.user : null;
  if (!user) return false;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const role = profile ? profile.role : "";
  return role === "admin" || role === "super_admin";
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = String(body.action || "");
  const admin: any = createAdminClient();

  // When the last automatic (or "Check all") run happened, and what it found
  if (action === "last") {
    const { data } = await admin.from("msp_settings").select("value").eq("key", "payment_check_last").maybeSingle();
    let last: any = null;
    try {
      last = data && data.value ? JSON.parse(data.value) : null;
    } catch {
      last = null;
    }
    return NextResponse.json({ last });
  }

  // Check every waiting order of the last 3 days now, marking confirmed ones paid
  if (action === "sweep") {
    const summary = await sweepPending(admin, { days: Number(body.days) > 0 ? Number(body.days) : 3, source: "manual" });
    return NextResponse.json({ summary });
  }

  if (action === "list") {
    const days = Number(body.days) > 0 ? Number(body.days) : 3;
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const { data, error } = await admin
      .from("orders")
      .select(FIELDS)
      .eq("status", "pending_payment")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ orders: data || [] });
  }

  const orderNumber = String(body.orderNumber || "").trim();
  if (!orderNumber) {
    return NextResponse.json({ error: "Type an order number." }, { status: 400 });
  }

  const { data: order } = await admin.from("orders").select(FIELDS).eq("order_number", orderNumber).maybeSingle();
  if (!order) {
    return NextResponse.json({ error: "No order found with that number." }, { status: 404 });
  }

  // Check: asks Paystack, PaySwitch and Moolre; a confirmed payment with the
  // right amount is marked paid at once (no second tap needed)
  if (action === "check") {
    const res = await checkOrder(admin, order, true);
    return NextResponse.json({ order: { ...order, status: res.confirmed ? "paid" : order.status }, look: res.look, verdict: res.verdict, confirmed: res.confirmed });
  }

  const look: any = await lookupMoolre(orderNumber);
  const due = await orderTotalDue(admin, orderNumber, order.unit_price);
  const verdict = judge(look, due);

  if (action === "confirm") {
    if (order.status !== "pending_payment") {
      return NextResponse.json({ error: "This order is already " + order.status + "." }, { status: 400 });
    }
    const allowed = verdict.code === "paid_ok" || (verdict.code === "paid_mismatch" && body.force === true);
    if (!allowed) {
      return NextResponse.json({ error: "The payment is not confirmed: " + verdict.text }, { status: 400 });
    }
    const r = await markOrderPaid(admin, order);
    if (!r.ok) return NextResponse.json({ error: (r.error || "Could not mark as paid.") + " Refresh and try again." }, { status: 409 });
    return NextResponse.json({ ok: true, order_number: orderNumber });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
