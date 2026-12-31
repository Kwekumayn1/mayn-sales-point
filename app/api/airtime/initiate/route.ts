import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { initiateMoolrePayment } from "@/lib/payments/moolre";
import { moolreCustomerCharge, recordOrderFee, round2 } from "@/lib/payments/fees";
import { ghanaLocal, phoneProblem } from "@/lib/phone";

export const dynamic = "force-dynamic";

// Store link: a customer buys airtime (any amount GHS 1-500) from a vendor.
// The order and its price are made in the database (create_airtime_order);
// payment goes through whichever provider is switched on for the website.
// Once paid, the order is sent to Muviin like Instant Data.
export async function GET() {
  const admin: any = createAdminClient();
  const { data: info } = await admin.rpc("airtime_info");
  return NextResponse.json({ ...(info || { enabled: false }), order_fee: 0 }); // vendors buying from their wallet pay no charge
}

export async function POST(request: Request) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const vendorId = String(body.vendorId || "");
  const phone = ghanaLocal(body.phone);
  if (!vendorId) return NextResponse.json({ error: "Store not found." }, { status: 400 });
  if (!phone) return NextResponse.json({ error: "Number: " + phoneProblem(body.phone) }, { status: 400 });

  const supabase: any = createClient();
  const { data, error } = await supabase.rpc("create_airtime_order", {
    p_vendor_id: vendorId,
    p_phone: phone,
    p_network: String(body.network || ""),
    p_amount: Number(body.amount),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.order_number) return NextResponse.json({ error: "Order was not created." }, { status: 500 });

  const orderNumber: string = row.order_number;
  const price = Number(row.unit_price);
  // The customer covers the payment company's charge while airtime goes through Moolre.
  // If it cannot be saved, it is not charged.
  const admin: any = createAdminClient();
  let fee = await moolreCustomerCharge(admin, price, "airtime");
  if (fee > 0 && !(await recordOrderFee(admin, orderNumber, fee))) fee = 0;
  const total = round2(price + fee);
  const siteUrl = process.env.SITE_URL || request.headers.get("origin") || "";

  try {
    const { authorizationUrl } = await initiateMoolrePayment({
      reference: orderNumber,
      email: orderNumber.toLowerCase() + "@no-email.maynsalespoint.app",
      amount: total.toFixed(2),
      callback: siteUrl + "/api/moolre/webhook",
      redirect: siteUrl + "/order-status?number=" + orderNumber,
    });
    return NextResponse.json({ authorizationUrl, orderNumber, price, fee, total });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Could not start payment.", orderNumber }, { status: 502 });
  }
}

// END OF FILE
