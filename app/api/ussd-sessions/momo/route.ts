import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { initiateMoolrePayment } from "@/lib/payments/moolre";
import { confirmUssdMomo } from "@/lib/payments/ussd-pay";
import { getFeeSettings, sessionMomoFee, round2 } from "@/lib/payments/fees";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One route, two jobs:
//   { packageId }  -> start a MoMo payment for a USSD session package
//   { reference }  -> re-check an earlier MoMo payment
export async function POST(request: Request) {
  try {
    const supabase: any = createClient();
    const { data: u } = await supabase.auth.getUser();
    if (!u || !u.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    const admin: any = createAdminClient();
    const body: any = await request.json().catch(() => ({}));

    // ---- Re-check an earlier payment ----
    if (body.reference) {
      const reference = String(body.reference);
      if (!/^MSP-U-[0-9]{6}$/.test(reference)) {
        return NextResponse.json({ error: "Unknown payment." }, { status: 400 });
      }
      const { data: row } = await admin
        .from("ussd_momo_orders")
        .select("id, reference, vendor_id, amount, status")
        .eq("reference", reference)
        .maybeSingle();
      if (!row || row.vendor_id !== u.user.id) {
        return NextResponse.json({ error: "Unknown payment." }, { status: 404 });
      }
      if (row.status === "credited") return NextResponse.json({ status: "credited" });

      const r = await confirmUssdMomo(admin, row);
      if (r.code === "paid_ok" || r.code === "already_done") return NextResponse.json({ status: "credited" });
      if (r.code === "paid_mismatch") return NextResponse.json({ status: "mismatch" });
      return NextResponse.json({ status: "pending" });
    }

    // ---- Start a new payment ----
    const packageId = String(body.packageId || "");
    if (!/^[0-9a-f-]{36}$/i.test(packageId)) {
      return NextResponse.json({ error: "Choose a package." }, { status: 400 });
    }
    const { data: pkg } = await admin
      .from("ussd_packages")
      .select("id, price, sessions, active")
      .eq("id", packageId)
      .maybeSingle();
    if (!pkg || pkg.active !== true) {
      return NextResponse.json({ error: "This package is not available." }, { status: 400 });
    }
    const amount = Math.round(Number(pkg.price) * 100) / 100;
    const sessions = Math.floor(Number(pkg.sessions));
    if (!(amount > 0) || !(sessions > 0)) {
      return NextResponse.json({ error: "This package is not available." }, { status: 400 });
    }

    // MoMo purchases carry a small fee on top of the package price
    const fee = sessionMomoFee(amount, await getFeeSettings(admin));
    const total = round2(amount + fee);

    let row: any = null;
    for (let i = 0; i < 5 && !row; i++) {
      const reference = "MSP-U-" + String(Math.floor(100000 + Math.random() * 900000));
      const ins = await admin
        .from("ussd_momo_orders")
        .insert({ vendor_id: u.user.id, reference, package_id: pkg.id, sessions, amount, fee })
        .select("id, reference")
        .single();
      if (!ins.error && ins.data) row = ins.data;
    }
    if (!row) return NextResponse.json({ error: "Could not start the payment. Try again." }, { status: 500 });

    const siteUrl = process.env.SITE_URL || new URL(request.url).origin;
    try {
      const { authorizationUrl } = await initiateMoolrePayment({
        reference: row.reference,
        email: u.user.email || row.reference.toLowerCase() + "@no-email.maynsalespoint.app",
        amount: total.toFixed(2),
        callback: siteUrl + "/api/moolre/ussd-webhook",
        redirect: siteUrl + "/dashboard/ussd?momo=" + row.reference,
      });
      return NextResponse.json({ authorizationUrl, reference: row.reference, amount, fee, total });
    } catch (e: any) {
      await admin.from("ussd_momo_orders").delete().eq("id", row.id).eq("status", "pending_payment");
      return NextResponse.json(
        { error: e && e.message ? e.message : "Could not start the payment." },
        { status: 502 }
      );
    }
  } catch (e: any) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

// END OF FILE
