// Everything that happens once an order is confirmed paid:
// remember who paid, send the order to Justice, and text the payer.
// Each part is separate, so one failing never stops the others.
import { fetchMoolrePayer, cleanPayer } from "@/lib/payments/moolre-payer";
import { dispatchOrder, isInstantData, isMtnData } from "@/lib/suppliers/dispatch";
import { ghanaLocal } from "@/lib/phone";
import { sendSms } from "@/lib/sms/provider";
import { paidWhatsapp } from "@/lib/whatsapp/moolre";
import { moolreSmsBalance } from "@/lib/sms/moolre-balance";
import { exactPriceItem, getFeeSettings, orderTotalDue } from "@/lib/payments/fees";
import { randomInt } from "crypto";

type PaidOrder = { id: string; order_number: string; unit_price: any };

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      }
    );
  });
}

async function findPayer(admin: any, orderNumber: string, callbackPayer: string): Promise<string> {
  let payer = "";
  try {
    payer = await fetchMoolrePayer(orderNumber);
  } catch {
    payer = "";
  }
  if (!payer) payer = cleanPayer(callbackPayer);
  if (!payer) {
    // USSD orders: the number that dialled
    try {
      const { data } = await admin
        .from("ussd_orders")
        .select("msisdn")
        .eq("order_number", orderNumber)
        .maybeSingle();
      if (data && data.msisdn) payer = cleanPayer(data.msisdn);
    } catch {
      // no USSD record
    }
  }
  return payer;
}

// The phone number of the vendor who owns the order ("" if none saved)
async function vendorPhoneOf(admin: any, orderId: string): Promise<string> {
  try {
    const { data: o } = await admin.from("orders").select("vendor_id").eq("id", orderId).maybeSingle();
    if (!o || !o.vendor_id) return "";
    const { data: p } = await admin.from("profiles").select("phone").eq("id", o.vendor_id).maybeSingle();
    return p && p.phone ? String(p.phone).trim() : "";
  } catch {
    return "";
  }
}

// The customer's private 6-digit code for this order (made once, kept by the server only).
// The customer gives it to the vendor to replace the number on a queued order.
export async function orderCode(admin: any, orderNumber: string): Promise<string> {
  try {
    const fresh = String(randomInt(0, 1000000)).padStart(6, "0");
    await admin.from("order_codes").upsert(
      { order_number: orderNumber, code: fresh },
      { onConflict: "order_number", ignoreDuplicates: true }
    );
    const { data } = await admin.from("order_codes").select("code").eq("order_number", orderNumber).maybeSingle();
    return data && data.code ? String(data.code) : "";
  } catch {
    return "";
  }
}

// Sends the "payment received" SMS once per order
async function isAirtimeOrder(admin: any, orderId: string): Promise<boolean> {
  try {
    const [{ data: o }, { data: av }] = await Promise.all([
      admin.from("orders").select("variant_id").eq("id", orderId).maybeSingle(),
      admin.rpc("msp_airtime_variant"),
    ]);
    return !!o && !!o.variant_id && !!av && String(o.variant_id) === String(av);
  } catch {
    return false;
  }
}

// Temporary SMS wording for MTN data buyers while the MTN portal is down.
// msp_settings: mtn_notice_sms (the text) and mtn_notice_until (it stops by itself then).
async function mtnNoticeText(admin: any, orderId: string): Promise<string> {
  try {
    const { data } = await admin.from("msp_settings").select("key, value").in("key", ["mtn_notice_sms", "mtn_notice_until"]);
    const get = (k: string) => String(((data || []).find((r: any) => r.key === k) || {}).value || "");
    const until = Date.parse(get("mtn_notice_until"));
    if (!get("mtn_notice_sms") || !(until > Date.now())) return "";
    const { data: o } = await admin.from("orders").select("product_name").eq("id", orderId).maybeSingle();
    return o && isMtnData(o.product_name) ? get("mtn_notice_sms") : "";
  } catch {
    return "";
  }
}

async function sendPaidSms(admin: any, order: PaidOrder, payer: string) {
  const s = await getFeeSettings(admin);
  if (!s.paidSmsEnabled || !payer) return;

  // Airtime: no customer SMS (no service charge covers it, and its code is never needed)
  if (await isAirtimeOrder(admin, order.id)) return;
  // Instant Data: no customer SMS at all, whichever supplier it goes through
  const { data: item } = await admin.from("orders").select("variant_id, product_name").eq("id", order.id).maybeSingle();
  if (item && isInstantData(item.product_name)) return;
  // Any other item sold at Moolre's exact price: the same, no charge covers an SMS
  if (item && (await exactPriceItem(admin, item.variant_id))) return;

  const claim = await admin
    .from("paid_sms_log")
    .insert({ order_number: order.order_number, phone: payer });
  if (claim.error) return; // already sent (or being sent) for this order

  const total = await orderTotalDue(admin, order.order_number, order.unit_price);
  const vendorPhone = await vendorPhoneOf(admin, order.id);
  const notice = await mtnNoticeText(admin, order.id);
  const template = notice || s.paidSmsTemplate;
  const message = template
    ? template
        .split("{vendor_phone}")
        .join((notice && ghanaLocal(vendorPhone)) || vendorPhone || "your vendor")
        .split("{amount}")
        .join("GH" + total.toFixed(2))
        .split("{order}")
        .join(order.order_number)
    : "Mayn Sales Point: Payment of GH" +
      total.toFixed(2) +
      " received for order " +
      order.order_number +
      ". Your order is being processed. Thank you!";
  const code = await orderCode(admin, order.order_number);
  let text = message;
  if (code) {
    text = message.indexOf("{code}") >= 0 ? message.split("{code}").join(code) : message + " Code: " + code;
  }
  const intl = "233" + payer.slice(1);
  const ok = await withTimeout(sendSms(intl, text, "paid-" + order.order_number), 8000, false);
  await admin.from("paid_sms_log").update({ sent: ok }).eq("order_number", order.order_number);
  // The code is only required later if the customer really received it
  if (code && ok) await admin.from("order_codes").update({ sms_sent: true }).eq("order_number", order.order_number);
  console.log("paid SMS", order.order_number, ok ? "sent" : "not sent");
  await withTimeout(paidWhatsapp(admin, payer, order.order_number, ghanaLocal(vendorPhone) || vendorPhone, code || ""), 10000, undefined);
}

// One-time resend of a missed order SMS, worded in msp_settings sms_resend_text (table sms_resend, state "queued"). Every order is claimed before sending, so nobody can
// get it twice; one that fails is left as "failed" and never retried by itself.
export async function sendResendQueue(admin: any, max = 25, timeMs = 12000): Promise<number> {
  const { data } = await admin.from("sms_resend").select("order_number, phone").eq("state", "queued").order("order_number").limit(max);
  const rows: any[] = data || [];
  if (!rows.length) return 0;
  const { data: t } = await admin.from("msp_settings").select("value").eq("key", "sms_resend_text").maybeSingle();
  const wording = String((t && t.value) || "");
  if (!wording) return 0;
  const bal = await moolreSmsBalance();
  if (bal.ok && Number(bal.balance) < rows.length) {
    console.log("sms resend waiting: SMS credit is", bal.balance);
    return 0;
  }
  const started = Date.now();
  let sent = 0;
  const one = async (r: any) => {
    const done = (state: string, note = "") =>
      admin.from("sms_resend").update({ state, note, done_at: new Date().toISOString() }).eq("order_number", r.order_number);
    const { data: mine } = await admin
      .from("sms_resend")
      .update({ state: "sending" })
      .eq("order_number", r.order_number)
      .eq("state", "queued")
      .select("order_number");
    if (!mine || !mine.length) return;
    const { data: o } = await admin.from("orders").select("id, status").eq("order_number", r.order_number).maybeSingle();
    if (!o || (o.status !== "paid" && o.status !== "processed")) return void (await done("skipped", "order is no longer waiting"));
    const code = await orderCode(admin, r.order_number);
    if (!code) return void (await done("failed", "no code"));
    const vendor = await vendorPhoneOf(admin, o.id);
    const text = wording.split("{vendor_phone}").join(ghanaLocal(vendor) || vendor || "your vendor").split("{code}").join(code);
    const ok = await withTimeout(sendSms("233" + String(r.phone).slice(1), text, "paid-" + r.order_number), 8000, false);
    await done(ok ? "sent" : "failed", ok ? "" : "not confirmed by Moolre");
    if (ok) {
      sent++;
      // Now the customer really has the message and the code
      await admin.from("paid_sms_log").update({ sent: true }).eq("order_number", r.order_number);
      await admin.from("order_codes").update({ sms_sent: true }).eq("order_number", r.order_number);
    }
  };
  for (let i = 0; i < rows.length && Date.now() - started < timeMs; i += 5) await Promise.all(rows.slice(i, i + 5).map(one));
  console.log("sms resend", sent, "sent of", rows.length);
  return sent;
}

export async function afterOrderPaid(admin: any, order: PaidOrder, callbackPayer?: string) {
  let payer = "";
  try {
    payer = await findPayer(admin, order.order_number, callbackPayer || "");
    if (payer) {
      await admin
        .from("order_payers")
        .upsert(
          { order_number: order.order_number, payer_number: payer, source: "moolre" },
          { onConflict: "order_number" }
        );
    }
  } catch (e: any) {
    console.log("saving payer failed", order.order_number, e && e.message);
  }

  // Send the order to Justice (does nothing unless auto-send is ON)
  try {
    const sent: any = await dispatchOrder(order.id);
    console.log("justice dispatch", order.order_number, sent.result, sent.note);
  } catch (e: any) {
    console.log("justice dispatch crashed", order.order_number, e && e.message);
  }

  try {
    await sendPaidSms(admin, order, payer);
  } catch (e: any) {
    console.log("paid SMS crashed", order.order_number, e && e.message);
  }
}

// END OF FILE
