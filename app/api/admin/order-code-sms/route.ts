import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { orderCode } from "@/lib/payments/after-paid";
import { sendSms } from "@/lib/sms/provider";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Admin: text the order's private code again, ONLY to the number that paid.
// The code is never shown to the admin or the vendor (customer consent stays with the payer).
export async function POST(request: Request) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ ok: false, message: "Please sign in." }, { status: 401 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) {
    return NextResponse.json({ ok: false, message: "Admin only." }, { status: 403 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const orderNumber = String(body.order_number || "").trim();
  if (!/^MSP-ORD-\d+$/.test(orderNumber)) return NextResponse.json({ ok: false, message: "Invalid order number." });

  const { data: order } = await admin.from("orders").select("id, order_number, status").eq("order_number", orderNumber).maybeSingle();
  if (!order) return NextResponse.json({ ok: false, message: "Order not found." });
  if (!["paid", "processed", "delivered"].includes(String(order.status))) {
    return NextResponse.json({ ok: false, message: "This order is not paid, so there is no code." });
  }
  // Buy for Customer orders were paid by the vendor: no customer code
  const { data: wp } = await admin
    .from("wallet_transactions")
    .select("id")
    .eq("related_order_id", order.id)
    .eq("wallet_type", "purchase")
    .lt("amount", 0)
    .limit(1);
  if (wp && wp.length) return NextResponse.json({ ok: false, message: "Buy for Customer order: no customer code is needed." });

  // The number that paid (saved payer, else the phone that dialed USSD)
  let payer = "";
  const { data: p } = await admin.from("order_payers").select("payer_number").eq("order_number", orderNumber).maybeSingle();
  if (p && p.payer_number) payer = String(p.payer_number);
  if (!payer) {
    const { data: us } = await admin.from("ussd_orders").select("msisdn").eq("order_number", orderNumber).maybeSingle();
    const d = String((us && us.msisdn) || "").replace(/\D/g, "");
    if (d.startsWith("233") && d.length === 12) payer = "0" + d.slice(3);
  }
  const local = payer.replace(/\D/g, "");
  if (!/^0\d{9}$/.test(local)) {
    return NextResponse.json({ ok: false, message: "The payer number isn't known. Tap Find payer first." });
  }

  const code = await orderCode(admin, orderNumber);
  if (!code) return NextResponse.json({ ok: false, message: "Could not get the code. Try again." });
  const text =
    "Mayn Sales Point: your private code for order " + orderNumber + " is " + code +
    ". Give it to your vendor only if you want a refund or to change the number.";
  const ok = await sendSms("233" + local.slice(1), text, "code-" + orderNumber + "-" + Date.now());
  if (!ok) return NextResponse.json({ ok: false, message: "The SMS could not be sent. Try again in a minute." });

  // From now on the vendor needs this code; a fresh SMS also clears earlier wrong tries
  await admin.from("order_codes").update({ sms_sent: true, wrong_tries: 0 }).eq("order_number", orderNumber);
  console.log("code SMS resent", orderNumber, "to payer");
  return NextResponse.json({ ok: true, message: "Code sent by SMS to " + local + " (the number that paid)." });
}

// END OF FILE
