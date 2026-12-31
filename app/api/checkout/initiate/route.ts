import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { initiateMoolrePayment } from "@/lib/payments/moolre";
import { customerOrderFee, exactPriceItem, getFeeSettings, moolreCustomerCharge, recordOrderFee, round2 } from "@/lib/payments/fees";
import { isPhoneField, ghanaLocal, phoneProblem } from "@/lib/phone";

export const dynamic = "force-dynamic";

// The checkout page asks for the service fee so it can show the total
export async function GET(request: Request) {
  const admin: any = createAdminClient();
  const s = await getFeeSettings(admin);
  const variant = new URL(request.url).searchParams.get("variant") || "";
  const exact = /^[0-9a-f-]{36}$/i.test(variant) && (await exactPriceItem(admin, variant));
  return NextResponse.json({
    order_fee: s.orderFee,
    wallet_order_fee: exact ? 0 : s.walletOrderFee, // Moolre's exact price: no charges
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { vendorId, productId, variantId, customFieldValues } = body;

    if (!vendorId || (!productId && !variantId)) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }

    // Phone numbers (Beneficiary etc.) must be exactly 10 digits: 0XXXXXXXXX.
    // Checked here too, so a wrong number can never reach payment.
    const values: Record<string, any> = { ...(customFieldValues || {}) };
    for (const k of Object.keys(values)) {
      const v = String(values[k] ?? "").trim();
      if (!v || !isPhoneField(k)) continue;
      const local = ghanaLocal(v);
      if (!local) {
        return NextResponse.json({ error: k + ": " + phoneProblem(v) }, { status: 400 });
      }
      values[k] = local;
    }

    const supabase = createClient();

    // Price is recalculated here, server-side, from vendor_prices or
    // vendor_variant_prices — the amount sent to Moolre is never taken
    // from what the browser submitted.
    const { data, error } = variantId
      ? await supabase.rpc("create_variant_order", {
          p_vendor_id: vendorId,
          p_variant_id: variantId,
          p_custom_field_values: values,
        })
      : await supabase.rpc("create_order", {
          p_vendor_id: vendorId,
          p_product_id: productId,
          p_custom_field_values: values,
        });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const result = Array.isArray(data) ? data[0] : data;
    if (!result || !result.order_number) {
      return NextResponse.json(
        { error: "Order was not created correctly." },
        { status: 500 }
      );
    }

    const orderNumber: string = result.order_number;
    const price: number = Number(result.unit_price);

    // Service fee on top of the price. If it cannot be saved, it is not charged.
    const admin: any = createAdminClient();
    let fee = (await exactPriceItem(admin, variantId)) ? await moolreCustomerCharge(admin, price, "exact") : customerOrderFee(price, await getFeeSettings(admin));
    if (fee > 0 && !(await recordOrderFee(admin, orderNumber, fee))) fee = 0;
    const amount: number = round2(price + fee);

    const siteUrl = process.env.SITE_URL || request.headers.get("origin") || "";

    // Moolre's API requires an email even though we no longer collect one
    // from the customer by default — this placeholder is only used
    // internally for the payment request, never shown to anyone.
    const placeholderEmail = `${orderNumber.toLowerCase()}@no-email.maynsalespoint.app`;

    try {
      const { authorizationUrl } = await initiateMoolrePayment({
        reference: orderNumber,
        email: placeholderEmail,
        amount: amount.toFixed(2),
        callback: `${siteUrl}/api/moolre/webhook`,
        redirect: `${siteUrl}/order-status?number=${orderNumber}`,
      });

      return NextResponse.json({ authorizationUrl, orderNumber, price, fee, total: amount });
    } catch (e: any) {
      return NextResponse.json(
        { error: e.message || "Could not start payment.", orderNumber },
        { status: 502 }
      );
    }
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Unexpected server error." },
      { status: 500 }
    );
  }
}

// END OF FILE
