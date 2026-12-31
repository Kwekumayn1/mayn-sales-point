import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { autoSendOn, supplierFor, syncOne, supplierProducts } from "@/lib/suppliers/dispatch";
import { isBalanceFailure, isRetryableFailure, neededFor, sendPaidBatch } from "@/lib/suppliers/send-batch";
import { telecelSettings } from "@/lib/suppliers/brosoleen";
import { moolreBundles, refreshMoolrePrices } from "@/lib/suppliers/moolre-sales";
import { autoSwitchToMoolre } from "@/lib/suppliers/moolre-switch";
import { checkDeliveries, smsAccountCheck } from "@/lib/sms/delivery";
import { sendCustomerAds } from "@/lib/sms/customer-ads";
import { sendResendQueue } from "@/lib/payments/after-paid";
import { justiceBalance } from "@/lib/suppliers/justice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every minute by the database timer (pg_cron), only does work when auto-send is ON.
// It re-sends orders that failed because a supplier balance was low or Justice could not be
// reached, plus any paid order not sent yet. So once the wallet is topped up, or Justice is back,
// the waiting orders go out within about a minute. Each order is locked while sending, so the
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

  // Moolre does not call us back, so ask about its airtime/data sales until they finish:
  // every minute in the first hour, then every 15 minutes (read-only)
  const late = new Date().getUTCMinutes() % 15 === 0;
  const { data: open } = await admin
    .from("orders")
    .select("id, supplier, supplier_order_id, product_name")
    .eq("supplier", "moolre")
    .eq("supplier_status", "sent")
    .not("supplier_order_id", "is", null)
    .gte("supplier_sent_at", new Date(Date.now() - (late ? 3 * 86400000 : 3600000)).toISOString())
    .order("supplier_sent_at", { ascending: false })
    .limit(10);
  await Promise.all((open || []).map((o: any) => syncOne(o).catch(() => null)));

  // Brosoleen (Telecel) does not call us back either: ask in the same way
  const { data: telecelOpen } = await admin
    .from("orders")
    .select("id, supplier, supplier_order_id, product_name")
    .eq("supplier", "brosoleen")
    .eq("supplier_status", "sent")
    .not("supplier_order_id", "is", null)
    .gte("supplier_sent_at", new Date(Date.now() - (late ? 3 * 86400000 : 3600000)).toISOString())
    .order("supplier_sent_at", { ascending: false })
    .limit(late ? 25 : 10);
  await Promise.all((telecelOpen || []).map((o: any) => syncOne(o).catch(() => null)));

  // Once an hour: follow Moolre's prices for everything sold at Moolre's exact price
  if (new Date().getUTCMinutes() === 7) {
    try {
      const { data: sup } = await admin.from("msp_settings").select("value").eq("key", "instant_supplier").maybeSingle();
      const { data: only } = await admin.from("muviin_bundles").select("variant_id").eq("bundle_id", 0).limit(1);
      const onMoolre = !!sup && sup.value === "moolre";
      if (onMoolre || (only && only.length)) {
        const r = await moolreBundles();
        if (r.ok && (await refreshMoolrePrices(admin, r.bundles))) {
          const { data: done, error } = await admin.rpc("instant_apply", { p_to: onMoolre ? "moolre" : "muviin" });
          console.log("Moolre prices changed, Instant Data updated", error ? error.message : JSON.stringify(done));
        }
      }
    } catch (e: any) {
      console.log("Moolre price check failed", e && e.message);
    }
  }

  // Did the SMS really reach the phones? (read-only at Moolre)
  try {
    await checkDeliveries(admin);
    if (new Date().getUTCHours() === 3 && new Date().getUTCMinutes() === 11) {
      await admin.from("sms_delivery").delete().lt("created_at", new Date(Date.now() - 30 * 86400000).toISOString());
    }
  } catch (e: any) {
    console.log("sms delivery check failed", e && e.message);
  }

  // One read-only look at the Moolre SMS account, when asked for (msp_settings sms_check = "run")
  try {
    const { data: want } = await admin.from("msp_settings").select("value").eq("key", "sms_check").maybeSingle();
    if (want && want.value === "run") {
      await admin.from("msp_settings").upsert([{ key: "sms_check", value: await smsAccountCheck() }], { onConflict: "key" });
    }
  } catch (e: any) {
    console.log("sms account check failed", e && e.message);
  }

  // Customer ads the admin has started
  try {
    await sendCustomerAds(admin);
  } catch (e: any) {
    console.log("customer ads failed", e && e.message);
  }

  // Customers whose "1 January" SMS was blocked get it again (does nothing when none is queued)
  try {
    await sendResendQueue(admin);
  } catch (e: any) {
    console.log("sms resend failed", e && e.message);
  }

  if (!(await autoSendOn(admin))) return NextResponse.json({ ok: true, skipped: "Auto-send is off." });

  // Muviin money finished? Move Airtime and Instant Data to Moolre before sending what waits
  try {
    await autoSwitchToMoolre(admin);
  } catch (e: any) {
    console.log("auto switch check failed", e && e.message);
  }

  const telecelOn = (await telecelSettings(admin)).on;

  // Anything waiting? (cheap check first, so most runs do nothing)
  const { data: unsent } = await admin
    .from("orders")
    .select("id")
    .eq("status", "paid")
    .is("supplier_status", null)
    .or(supplierProducts(telecelOn))
    .limit(1);
  const { data: failed } = await admin
    .from("orders")
    .select("supplier_message, product_name")
    .eq("status", "paid")
    .eq("supplier_status", "failed")
    .is("supplier_order_id", null)
    .order("created_at", { ascending: true })
    .limit(200);
  const { data: sending } = await admin.from("orders").select("id").eq("supplier_status", "sending").limit(1);
  const waiting = (failed || []).filter(
    (o: any) => isRetryableFailure(o.supplier_message) && (telecelOn || supplierFor(o.product_name) !== "brosoleen")
  );
  // Orders waiting only for money in the Justice wallet: read the balance first, and leave them
  // alone until it covers the oldest one, which goes first (so Justice is not sent orders it must refuse).
  const poor = waiting.filter((o: any) => supplierFor(o.product_name) === "justice" && isBalanceFailure(o.supplier_message));
  let holdJustice = false;
  if (poor.length) {
    const need = neededFor(poor[0].supplier_message);
    const bal: any = need > 0 ? await justiceBalance() : null;
    // Balance could not be read: try the old way, but only every 5 minutes
    if (bal) holdJustice = bal.ok ? bal.cedis < need : new Date().getUTCMinutes() % 5 !== 0;
  }
  const retryable = waiting.length - (holdJustice ? poor.length : 0);
  if (!(unsent && unsent.length) && !retryable && !(sending && sending.length)) {
    return NextResponse.json({ ok: true, waiting: 0 });
  }

  const summary = await sendPaidBatch({ timeMs: 45000, max: 40, holdJustice });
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
