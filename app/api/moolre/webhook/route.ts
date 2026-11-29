import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupMoolre, judge } from "@/lib/payments/moolre-lookup";
import { dispatchOrder } from "@/lib/suppliers/dispatch";
import { fetchMoolrePayer, cleanPayer } from "@/lib/payments/moolre-payer";

export const maxDuration = 60;

function pickReference(p: any): string {
  const places = [p, p && p.data, p && p.payload, p && p.transaction];
  const keys = ["externalref", "externalRef", "external_ref", "reference", "ref", "id"];
  for (const place of places) {
    if (!place || typeof place !== "object") continue;
    for (const k of keys) {
      const v = place[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        return String(v).trim();
      }
    }
  }
  return "";
}

// The payer number in the callback (used only when Moolre's own answer has none)
function pickPayer(p: any): string {
  const places = [p && p.data, p];
  for (const place of places) {
    if (!place || typeof place !== "object") continue;
    const v = cleanPayer(place.payer);
    if (v) return v;
  }
  return "";
}

function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function POST(request: Request) {
  let payload: any = {};
  try {
    payload = await request.json();
  } catch {
    try {
      const form = await request.formData();
      payload = Object.fromEntries(form.entries());
    } catch {
      payload = {};
    }
  }

  // Moolre test events and failed attempts carry nothing to act on.
  // Answer 200 so Moolre does not keep retrying them. The order stays pending.
  if (payload && payload.event === "webhook.test") {
    return NextResponse.json({ ok: true, note: "Test received." });
  }
  if (payload && payload.event === "payment.failed") {
    return NextResponse.json({ ok: true, note: "Failure noted. Order stays pending." });
  }

  const reference = pickReference(payload);
  console.log("moolre webhook arrived, reference:", reference || "(none)", JSON.stringify(payload).slice(0, 500));

  if (!reference) {
    return NextResponse.json({ error: "Missing reference." }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: order } = await admin
    .from("orders")
    .select("id, status, unit_price, order_number")
    .eq("order_number", reference)
    .maybeSingle();

  if (!order) {
    console.log("moolre webhook: order not found for", reference);
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  // Once an order has moved past pending_payment, repeat calls do nothing.
  if (order.status !== "pending_payment") {
    return NextResponse.json({ ok: true, note: "Already processed." });
  }

  // Never trust the webhook body alone. Ask Moolre directly, and try a few
  // times because the status can lag a moment behind the webhook.
  let verdict: any = { code: "error", text: "No check done." };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const look = await lookupMoolre(reference);
    verdict = judge(look, order.unit_price);
    console.log("moolre webhook check", attempt, reference, verdict.code);
    if (verdict.code === "paid_ok" || verdict.code === "paid_mismatch") break;
    if (attempt < 3) await wait(2000);
  }

  if (verdict.code === "paid_ok") {
    // This update fires the existing profit-crediting trigger.
    const { error: upErr } = await admin
      .from("orders")
      .update({ status: "paid" })
      .eq("id", order.id)
      .eq("status", "pending_payment");
    if (upErr) {
      console.log("moolre webhook update failed", reference, upErr.message);
      return NextResponse.json({ error: "Could not update order." }, { status: 500 });
    }

    // Remember who paid, so a refund can go to the right number.
    // Moolre's own answer comes first; the callback is the fallback.
    try {
      let payer = await fetchMoolrePayer(reference);
      if (!payer) payer = pickPayer(payload);
      if (payer) {
        await admin
          .from("order_payers")
          .upsert(
            { order_number: reference, payer_number: payer, source: "moolre" },
            { onConflict: "order_number" }
          );
      }
    } catch (e: any) {
      console.log("saving payer failed", reference, e && e.message);
    }

    // Send the order to Justice (does nothing unless auto-send is ON).
    try {
      const sent: any = await dispatchOrder(order.id);
      console.log("justice dispatch", reference, sent.result, sent.note);
    } catch (e: any) {
      console.log("justice dispatch crashed", reference, e && e.message);
    }

    return NextResponse.json({ ok: true });
  }

  if (verdict.code === "paid_mismatch") {
    // Paid but the amount differs: leave it for an admin to review.
    return NextResponse.json({ ok: true, note: "Amount mismatch. Needs admin review." });
  }

  // Could not confirm. Ask Moolre to try again later.
  return NextResponse.json({ ok: false, note: verdict.text }, { status: 503 });
}

// END OF FILE
