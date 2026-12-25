import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { autoSendOn, syncOne, SUPPLIER_PRODUCTS } from "@/lib/suppliers/dispatch";
import { isRetryableFailure, sendPaidBatch } from "@/lib/suppliers/send-batch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every 5 minutes by the database timer (pg_cron), only does work when auto-send is ON.
// It re-sends orders that failed because a supplier balance was low or Justice could not be
// reached, plus any paid order not sent yet. So once the wallet is topped up, or Justice is back,
// the waiting orders go out within about 5 minutes. Each order is locked while sending, so the
// admin button and this timer can never send the same order twice.
// The caller must send the private token kept in msp_settings "cron_token".
async function run(request: Request) {
  const admin: any = createAdminClient();
  const given = request.headers.get("x-msp-cron") || "";
  const { data } = await admin.from("msp_settings").select("value").eq("key", "cron_token").maybeSingle();
  const token = data && data.value ? String(data.value) : "";
  if (!token || given.length < 20 || given !== token) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }

  // Muviin orders that failed without a reason saved: ask Muviin once for the reason (read-only)
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data: noReason } = await admin
    .from("orders")
    .select("id, supplier, supplier_order_id, product_name")
    .eq("supplier", "muviin")
    .eq("supplier_status", "failed")
    .eq("supplier_message", "FAILED")
    .not("supplier_order_id", "is", null)
    .gte("created_at", since)
    .limit(5);
  for (const o of noReason || []) await syncOne(o);

  if (!(await autoSendOn(admin))) return NextResponse.json({ ok: true, skipped: "Auto-send is off." });

  // Anything waiting? (cheap check first, so most runs do nothing)
  const { data: unsent } = await admin
    .from("orders")
    .select("id")
    .eq("status", "paid")
    .is("supplier_status", null)
    .or(SUPPLIER_PRODUCTS)
    .limit(1);
  const { data: failed } = await admin
    .from("orders")
    .select("supplier_message")
    .eq("status", "paid")
    .eq("supplier_status", "failed")
    .is("supplier_order_id", null)
    .limit(200);
  const { data: sending } = await admin.from("orders").select("id").eq("supplier_status", "sending").limit(1);
  const retryable = (failed || []).filter((o: any) => isRetryableFailure(o.supplier_message)).length;
  if (!(unsent && unsent.length) && !retryable && !(sending && sending.length)) {
    return NextResponse.json({ ok: true, waiting: 0 });
  }

  const summary = await sendPaidBatch({ timeMs: 45000, max: 40 });
  if (summary.sent || summary.retried || summary.stuck) console.log("auto-send", JSON.stringify(summary));
  return NextResponse.json({ ok: true, summary });
}

export async function POST(request: Request) {
  return run(request);
}

export async function GET(request: Request) {
  return run(request);
}

// END OF FILE
