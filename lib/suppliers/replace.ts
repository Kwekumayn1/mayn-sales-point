// Replace the number on a QUEUED MTN order (Justice).
// MTN queues an order while it verifies a number new to MTN UP2U. A vendor whose
// customer can't wait gives a new MTN number: we cancel the queued order at
// Justice (Justice refunds our Justice wallet), then send the SAME order again
// with the new number. The order keeps its number, price, status and profits,
// so no wallet is touched and the vendor never sees "Cancelled".
import { createAdminClient } from "@/lib/supabase/admin";
import {
  justiceCancelOrder,
  justiceGetOrder,
  justicePlaceOrder,
  normalizePhone,
  parseSizeGb,
  networkOf as productNetwork,
} from "@/lib/suppliers/justice";
import { syncOne } from "@/lib/suppliers/dispatch";
import { ghanaLocal, networkOf as phoneNetwork } from "@/lib/phone";
import { OPEN_REFUND, queuedLongEnough } from "@/lib/suppliers/queue-rules";

const MAX_REPLACES = 3;
const MAX_CODE_TRIES = 5;
const STALE_MS = 2 * 60 * 1000; // a replace that stopped midway can be resumed after 2 minutes

const FIELDS =
  "id, order_number, vendor_id, status, product_name, variant_name, custom_field_values, supplier, supplier_status, supplier_order_id, supplier_message, replace_started_at, queued_at, supplier_sent_at, created_at";

type Result = { ok: boolean; message: string };

// The key in custom_field_values that holds the number (orders have one field)
function phoneKey(cf: any): string {
  const keys = Object.keys(cf || {});
  for (const k of keys) if (normalizePhone(cf[k])) return k;
  return keys.length === 1 ? keys[0] : "";
}

// Orders paid by a customer who received the "payment received" SMS carry a private code.
// The vendor must get that code from the customer to replace the number.
// Wallet (Buy for a Customer) orders and orders paid before codes existed need no code.
// Admins never need a code. 5 wrong tries lock the order (admin only after that).
export async function checkOrderCode(admin: any, orderNumber: string, given: string, isAdmin: boolean): Promise<Result> {
  if (isAdmin) return { ok: true, message: "" };
  const { data: c } = await admin
    .from("order_codes")
    .select("code, sms_sent, wrong_tries")
    .eq("order_number", orderNumber)
    .maybeSingle();
  if (!c || !c.sms_sent) return { ok: true, message: "" };
  if ((c.wrong_tries || 0) >= MAX_CODE_TRIES) {
    return { ok: false, message: "Too many wrong codes. This order is locked; please contact the admin." };
  }
  const g = String(given || "").replace(/\D/g, "");
  if (!g) return { ok: false, message: "Enter the customer's code from their payment SMS." };
  if (g === String(c.code)) return { ok: true, message: "" };
  const tries = (c.wrong_tries || 0) + 1;
  await admin.from("order_codes").update({ wrong_tries: tries }).eq("order_number", orderNumber);
  const left = MAX_CODE_TRIES - tries;
  return {
    ok: false,
    message:
      left > 0
        ? "Wrong code. Ask the customer for the code in their payment SMS. " + left + " tries left."
        : "Wrong code. This order is now locked; please contact the admin.",
  };
}

export async function replaceQueuedNumber(p: {
  orderNumber: string;
  newPhone: string;
  code?: string;
  userId: string;
  isAdmin: boolean;
}): Promise<Result> {
  const admin: any = createAdminClient();
  const { data: order } = await admin.from("orders").select(FIELDS).eq("order_number", p.orderNumber).maybeSingle();
  if (!order || (order.vendor_id !== p.userId && !p.isAdmin)) return { ok: false, message: "Order not found." };

  const codeOk = await checkOrderCode(admin, order.order_number, p.code || "", p.isAdmin);
  if (!codeOk.ok) return codeOk;

  // Orders made before 5 Dec have no supplier saved; Justice was the only supplier then
  // (the delivery sync treats an empty supplier as Justice the same way).
  const supplier = order.supplier || "justice";
  if (supplier !== "justice" || productNetwork(order.product_name) !== "MTN") {
    return { ok: false, message: "Only MTN data orders can have their number replaced." };
  }
  const size = parseSizeGb(order.variant_name);
  if (!size) return { ok: false, message: "This order has no GB size, so it can't be resent. Please contact the admin." };

  const newPhone = ghanaLocal(p.newPhone);
  if (!newPhone) return { ok: false, message: "Enter a valid 10-digit number, e.g. 0241234567." };
  if (phoneNetwork(newPhone) !== "mtn") return { ok: false, message: "The new number must be an MTN number." };

  const cf: any = order.custom_field_values || {};
  const key = phoneKey(cf);
  if (!key) return { ok: false, message: "Could not find the number on this order. Please contact the admin." };
  const oldPhone = normalizePhone(cf[key]) || String(cf[key] || "");
  if (oldPhone === newPhone) return { ok: false, message: "That is the same number. Enter a different MTN number." };

  const { count } = await admin
    .from("order_replacements")
    .select("id", { count: "exact", head: true })
    .eq("order_id", order.id)
    .in("outcome", ["sent", "failed", "review"]);
  if ((count || 0) >= MAX_REPLACES) {
    return { ok: false, message: "This order was already replaced " + MAX_REPLACES + " times. Please contact the admin." };
  }

  const started = order.replace_started_at ? new Date(order.replace_started_at).getTime() : 0;
  const stale = order.supplier_status === "replacing" && Date.now() - started > STALE_MS;
  if (order.supplier_status === "replacing" && !stale) {
    return { ok: false, message: "This order is being replaced right now. Wait a minute and refresh." };
  }

  // A replace that stopped after Justice cancelled but before the new number was sent:
  // we can't tell if the new order reached Justice, so the admin checks it.
  if (stale && !order.supplier_order_id) {
    await admin
      .from("orders")
      .update({
        supplier_status: "review",
        supplier_message: "Number replace stopped midway. Check Justice for an order to " + newPhone + " before sending again.",
        replace_started_at: null,
      })
      .eq("id", order.id)
      .eq("supplier_status", "replacing");
    return { ok: false, message: "This replace stopped midway. The admin will check it. Please contact the admin." };
  }

  if (!stale) {
    // Queued at Justice for 7+ hours (many clear by themselves before that)
    const gate = queuedLongEnough(order);
    if (!gate.ok) return gate;
    const { data: openRefund } = await admin
      .from("refund_requests")
      .select("id")
      .eq("order_id", order.id)
      .in("status", OPEN_REFUND)
      .limit(1);
    if (openRefund && openRefund.length) {
      return { ok: false, message: "A refund is requested for this order, so the number can't be replaced." };
    }
  }
  const oldId = String(order.supplier_order_id || "");
  if (!oldId) return { ok: false, message: "This order has no Justice reference. Please contact the admin." };

  // Fresh status from Justice: it must still be queued (or already cancelled by an earlier try)
  const g: any = await justiceGetOrder(oldId);
  if (!g.ok) return { ok: false, message: "Could not reach Justice. Please try again in a moment." };
  const st = String(g.status || "").toUpperCase();
  const alreadyCancelled = st === "CANCELLED" || st === "CANCELED";
  if (!alreadyCancelled && st.indexOf("QUEUE") === -1) {
    if (!stale) await syncOne(order);
    return { ok: false, message: "This order is no longer queued (now " + (st || "unknown") + "), so it can't be replaced." };
  }

  // Claim the order so two taps can never replace it twice
  const now = new Date().toISOString();
  let claim = admin
    .from("orders")
    .update({ supplier_status: "replacing", replace_started_at: now })
    .eq("id", order.id)
    .eq("supplier_order_id", oldId);
  claim = stale
    ? claim.eq("supplier_status", "replacing").eq("replace_started_at", order.replace_started_at)
    : claim.eq("supplier_status", "sent");
  const { data: claimed } = await claim.select("id");
  if (!claimed || claimed.length === 0) return { ok: false, message: "This order is being replaced right now. Refresh in a minute." };

  const giveBack = async () => {
    await admin
      .from("orders")
      .update({ supplier_status: "sent", replace_started_at: null })
      .eq("id", order.id)
      .eq("supplier_status", "replacing");
  };

  // 1) Cancel the queued order at Justice (refund goes to our Justice wallet)
  if (!alreadyCancelled) {
    const c: any = await justiceCancelOrder(oldId);
    if (c.outcome !== "cancelled") {
      const again: any = await justiceGetOrder(oldId);
      const st2 = String((again && again.status) || "").toUpperCase();
      if (!(again && again.ok && (st2 === "CANCELLED" || st2 === "CANCELED"))) {
        await giveBack();
        await admin.from("order_replacements").insert({
          order_id: order.id, old_phone: oldPhone, new_phone: newPhone, old_supplier_order_id: oldId,
          outcome: "not_cancelled", note: String(c.message || ""), by_user: p.userId,
        });
        return { ok: false, message: "Justice did not cancel the queued order (" + c.message + "). Nothing was changed." };
      }
    }
  }

  // 2) Cancelled. Put the new number on the order before sending.
  const newCf = { ...cf, [key]: newPhone };
  const { data: moved } = await admin
    .from("orders")
    .update({ custom_field_values: newCf, supplier_order_id: null, supplier_message: "REPLACED" })
    .eq("id", order.id)
    .eq("supplier_status", "replacing")
    .select("id");
  if (!moved || moved.length === 0) return { ok: false, message: "Something changed on this order. Please contact the admin." };
  const { data: rep } = await admin
    .from("order_replacements")
    .insert({
      order_id: order.id, old_phone: oldPhone, new_phone: newPhone, old_supplier_order_id: oldId,
      outcome: "cancelled", by_user: p.userId,
    })
    .select("id")
    .maybeSingle();
  const repId = rep ? rep.id : null;

  // 3) Send the same order to Justice with the new number
  const site = String(process.env.SITE_URL || "").replace(/\/+$/, "");
  const placed: any = await justicePlaceOrder({
    phone: newPhone,
    size,
    network: "MTN",
    callback: site ? site + "/api/justice/webhook" : undefined,
  });

  let patch: any;
  let outcome = "sent";
  let message = "Done. The order was resent to " + newPhone + ".";
  if (placed.outcome === "sent") {
    patch = {
      supplier_status: "sent",
      supplier_order_id: placed.id,
      supplier_message: placed.status,
      supplier_sent_at: new Date().toISOString(),
      queued_at: null, // a new queue (if any) starts its own 7 hours
    };
  } else if (placed.outcome === "rejected") {
    outcome = "failed";
    message = "The queued order was cancelled, but Justice refused the new number. The admin will resend it.";
    patch = { supplier_status: "failed", supplier_message: "Replaced to " + newPhone + ", Justice refused: " + placed.message };
  } else {
    outcome = "review";
    message = "The queued order was cancelled. We could not confirm the resend; the admin will check it.";
    patch = {
      supplier_status: "review",
      supplier_message: "Replaced to " + newPhone + ": " + placed.message + " Check Justice before sending again.",
    };
  }
  patch.replace_started_at = null;
  await admin.from("orders").update(patch).eq("id", order.id).eq("supplier_status", "replacing");
  if (repId) {
    await admin
      .from("order_replacements")
      .update({ outcome, new_supplier_order_id: placed.id || null, note: String(placed.status || placed.message || "") })
      .eq("id", repId);
  }
  return { ok: outcome === "sent", message };
}

// END OF FILE
