// Cash refunds for MTN orders stuck in QUEUED at Justice (7+ hours).
// Vendor asks (with the customer's code from the payment SMS, when one was sent).
// Straight away the order is cancelled at Justice; only when that is confirmed are
// all profit/team shares on the order taken back from every vendor in the chain.
// The admin then only sends the money to the payer's number and taps Money sent.
// If Justice can't cancel (order no longer queued), the request is rejected at once.
// "Buy for a Customer" orders go straight back to the purchase wallet.
// A request whose cancel couldn't be confirmed stays Pending: the admin retries with Refund.
import { createAdminClient } from "@/lib/supabase/admin";
import { justiceCancelOrder, justiceGetOrder, normalizePhone } from "@/lib/suppliers/justice";
import { checkOrderCode } from "@/lib/suppliers/replace";
import { OPEN_REFUND, queuedLongEnough } from "@/lib/suppliers/queue-rules";

type Result = { ok: boolean; message: string };

// Admin switch on the Refunds page: while on, vendors can't request refunds (Replace still works)
export async function refundsPaused(admin: any): Promise<boolean> {
  const { data } = await admin.from("msp_settings").select("value").eq("key", "refunds_paused").maybeSingle();
  return !!data && String(data.value) === "on";
}

export const PAUSED = "Refunds are paused for now. You can replace the number instead.";

export const NOT_COVERED =
  "Cash refund isn't available for this order because the profit earned on it can't be fully taken back. You can replace the number instead.";

// Every vendor who earned on the order can give their share back (wallet + pending withdrawals)
async function sharesCovered(admin: any, orderId: string): Promise<boolean> {
  const { data, error } = await admin.rpc("msp_refund_coverable", { p_order_id: orderId });
  if (error) {
    console.log("refund coverable check failed", orderId, error.message);
    return false; // unsure -> no cash refund (admin never carries the cost)
  }
  return data === true;
}

const ORDER_FIELDS =
  "id, order_number, vendor_id, status, product_name, variant_name, unit_price, custom_field_values, supplier, supplier_status, supplier_order_id, supplier_message, supplier_sent_at, queued_at, created_at";


async function payerOf(admin: any, orderNumber: string): Promise<string> {
  const { data: p } = await admin.from("order_payers").select("payer_number, source").eq("order_number", orderNumber).maybeSingle();
  if (p && p.payer_number && p.source !== "wallet") return String(p.payer_number);
  const { data: u } = await admin.from("ussd_orders").select("msisdn").eq("order_number", orderNumber).maybeSingle();
  if (u && u.msisdn) {
    const d = String(u.msisdn).replace(/\D/g, "");
    return d.startsWith("233") ? "0" + d.slice(3) : d;
  }
  return "";
}

// Vendor asks for a refund
export async function requestRefund(p: {
  orderNumber: string;
  code: string;
  reason: string;
  userId: string;
  isAdmin: boolean;
}): Promise<Result> {
  const admin: any = createAdminClient();
  const { data: order } = await admin.from("orders").select(ORDER_FIELDS).eq("order_number", p.orderNumber).maybeSingle();
  if (!order || (order.vendor_id !== p.userId && !p.isAdmin)) return { ok: false, message: "Order not found." };

  // Vendors don't type a reason any more
  const reason = String(p.reason || "").trim().slice(0, 200) || "Refund requested";
  if (await refundsPaused(admin)) return { ok: false, message: PAUSED };

  const gate = queuedLongEnough(order);
  if (!gate.ok) return gate;

  const { data: open } = await admin
    .from("refund_requests")
    .select("id, status")
    .eq("order_id", order.id)
    .in("status", OPEN_REFUND.concat(["refunded"]));
  if (open && open.length) return { ok: false, message: "A refund was already requested for this order." };

  if (!(await sharesCovered(admin, order.id))) return { ok: false, message: NOT_COVERED };

  const codeOk = await checkOrderCode(admin, order.order_number, p.code, p.isAdmin);
  if (!codeOk.ok) return codeOk;

  // Paid from the vendor's purchase wallet ("Buy for a Customer")?
  const { data: wp } = await admin
    .from("wallet_transactions")
    .select("id")
    .eq("related_order_id", order.id)
    .eq("wallet_type", "purchase")
    .like("reason", "Wallet purchase%")
    .limit(1);
  const kind = wp && wp.length ? "wallet" : "momo";
  const cf: any = order.custom_field_values || {};
  const beneficiary = Object.values(cf).map((v: any) => normalizePhone(v)).find((x: any) => !!x) || "";

  const { data: req, error } = await admin
    .from("refund_requests")
    .insert({
      order_id: order.id,
      order_number: order.order_number,
      vendor_id: order.vendor_id,
      kind,
      amount: Number(order.unit_price || 0),
      payer_number: kind === "momo" ? await payerOf(admin, order.order_number) : null,
      beneficiary,
      reason,
    })
    .select("id")
    .maybeSingle();
  if (error || !req) {
    return { ok: false, message: error && error.code === "23505" ? "A refund was already requested for this order." : "Could not save the request. Try again." };
  }

  // Cancel at Justice now, then take back the shares (wallet orders also get their money back)
  const done = await processRefund(req.id);
  if (!done.ok) {
    if (/could not (reach|confirm)|busy|try again/i.test(done.message)) {
      return { ok: true, message: "Refund requested. Justice could not be confirmed right now, so the admin will finish it." };
    }
    return done;
  }
  if (kind === "wallet") {
    return { ok: true, message: "Refunded. The order was cancelled and GH\u20B5" + Number(order.unit_price).toFixed(2) + " is back in your purchase wallet." };
  }
  return {
    ok: true,
    message: "Refund approved. The order was cancelled and the admin will send GH\u20B5" + Number(order.unit_price).toFixed(2) + " to the number that paid.",
  };
}

async function reject(admin: any, id: string, note: string, fromStatus: string[]) {
  await admin
    .from("refund_requests")
    .update({ status: "rejected", admin_note: note, decided_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", fromStatus);
}

// Admin taps Refund (or a wallet refund runs straight away)
export async function processRefund(id: string): Promise<Result> {
  const admin: any = createAdminClient();
  const { data: r } = await admin.from("refund_requests").select("*").eq("id", id).maybeSingle();
  if (!r) return { ok: false, message: "Refund request not found." };
  if (r.status !== "pending") return { ok: false, message: "This request is already " + r.status + "." };

  const { data: order } = await admin.from("orders").select(ORDER_FIELDS).eq("id", r.order_id).maybeSingle();
  const oldId = order ? String(order.supplier_order_id || "") : "";
  if (!order || !oldId || order.supplier_status !== "sent") {
    await reject(admin, id, "The order is no longer waiting at Justice.", ["pending"]);
    return { ok: false, message: "Can't refund: the order is no longer waiting at Justice." };
  }

  // Shares must still be fully recoverable (a vendor may have withdrawn since the request)
  if (!(await sharesCovered(admin, order.id))) {
    await reject(admin, id, "Profit on this order can't be fully taken back. Replace the number instead.", ["pending"]);
    return { ok: false, message: NOT_COVERED };
  }

  // Fresh status: must still be queued
  const g: any = await justiceGetOrder(oldId);
  if (!g.ok) return { ok: false, message: "Could not reach Justice. Try again in a moment." };
  const st = String(g.status || "").toUpperCase();
  if (st.indexOf("QUEUE") === -1) {
    await reject(admin, id, "Justice moved the order to " + (st || "another status") + " before the refund.", ["pending"]);
    return { ok: false, message: "Can't refund: Justice now shows the order as " + (st || "changed") + ", so it is no longer queued." };
  }

  // Claim the request and the order (no double taps, no Replace at the same time)
  const { data: claimed } = await admin
    .from("refund_requests")
    .update({ status: "refunding" })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (!claimed || !claimed.length) return { ok: false, message: "This request is being handled already." };
  const { data: lock } = await admin
    .from("orders")
    .update({ supplier_status: "refunding" })
    .eq("id", order.id)
    .eq("supplier_status", "sent")
    .eq("supplier_order_id", oldId)
    .select("id");
  if (!lock || !lock.length) {
    await admin.from("refund_requests").update({ status: "pending" }).eq("id", id).eq("status", "refunding");
    return { ok: false, message: "The order is busy (maybe a number replace). Try again in a minute." };
  }
  const unlock = async () => {
    await admin.from("orders").update({ supplier_status: "sent" }).eq("id", order.id).eq("supplier_status", "refunding");
  };

  // Cancel at Justice (Justice refunds our Justice wallet)
  const c: any = await justiceCancelOrder(oldId);
  if (c.outcome !== "cancelled") {
    const again: any = await justiceGetOrder(oldId);
    const st2 = String((again && again.status) || "").toUpperCase();
    if (!(again && again.ok && (st2 === "CANCELLED" || st2 === "CANCELED"))) {
      await unlock();
      if (c.outcome === "refused") {
        await reject(admin, id, "Justice did not cancel the order: " + c.message, ["refunding"]);
        return { ok: false, message: "Can't refund: Justice did not cancel the order (" + c.message + ")." };
      }
      await admin.from("refund_requests").update({ status: "pending" }).eq("id", id).eq("status", "refunding");
      return { ok: false, message: "Could not confirm the cancel at Justice. Nothing was changed; try again." };
    }
  }

  // Cancelled: take back all shares, mark the order Refunded (one database step)
  const { data: res, error } = await admin.rpc("msp_refund_complete", { p_request: id });
  if (error) {
    console.log("refund complete failed", r.order_number, error.message);
    return { ok: false, message: "Cancelled at Justice, but saving failed: " + error.message + ". Tap Refund again." };
  }
  const debited = res && res.debited ? Number(res.debited) : 0;
  return {
    ok: true,
    message:
      r.kind === "wallet"
        ? "Refunded to the vendor's purchase wallet."
        : "Cancelled at Justice. GH\u20B5" + debited.toFixed(2) + " in shares taken back. Now send GH\u20B5" +
          Number(r.amount).toFixed(2) + " to " + (r.payer_number || "the customer") + ", then tap Money sent.",
  };
}

// A "refunding" request whose step stopped midway (e.g. timeout) can be finished from the admin page
export async function resumeRefund(id: string): Promise<Result> {
  const admin: any = createAdminClient();
  const { data: r } = await admin.from("refund_requests").select("*").eq("id", id).maybeSingle();
  if (!r || r.status !== "refunding") return { ok: false, message: "Nothing to resume." };
  const { data: order } = await admin.from("orders").select("supplier_order_id").eq("id", r.order_id).maybeSingle();
  const oldId = order ? String(order.supplier_order_id || "") : "";
  if (oldId) {
    const g: any = await justiceGetOrder(oldId);
    const st = String((g && g.status) || "").toUpperCase();
    if (!(g && g.ok && (st === "CANCELLED" || st === "CANCELED"))) {
      await admin.from("orders").update({ supplier_status: "sent" }).eq("id", r.order_id).eq("supplier_status", "refunding");
      await admin.from("refund_requests").update({ status: "pending" }).eq("id", id).eq("status", "refunding");
      return { ok: false, message: "Justice has not cancelled it. The request is back to Pending; tap Refund again." };
    }
  }
  const { error } = await admin.rpc("msp_refund_complete", { p_request: id });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: "Finished. Now send the money and tap Money sent." };
}

export async function markRefundSent(id: string): Promise<Result> {
  const admin: any = createAdminClient();
  const { data } = await admin
    .from("refund_requests")
    .update({ status: "refunded", decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "sending")
    .select("id");
  return data && data.length ? { ok: true, message: "Marked as refunded." } : { ok: false, message: "Only refunds waiting for the money can be marked sent." };
}

// Reject = the refund is called off (e.g. P2P issues). Nothing else happens: shares already
// taken back stay taken and the order stays cancelled; the admin handles it from there.
export async function rejectRefund(id: string, note: string): Promise<Result> {
  const n = String(note || "").trim() || "Refund cancelled because of P2P issues.";
  const admin: any = createAdminClient();
  const { data } = await admin
    .from("refund_requests")
    .update({ status: "rejected", admin_note: n, decided_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["pending", "sending"])
    .select("id");
  return data && data.length
    ? { ok: true, message: "Rejected." }
    : { ok: false, message: "Only Pending or Send-the-money requests can be rejected." };
}

export async function setRefundsPaused(on: boolean): Promise<Result> {
  const admin: any = createAdminClient();
  const { error } = await admin
    .from("msp_settings")
    .upsert({ key: "refunds_paused", value: on ? "on" : "off" }, { onConflict: "key" });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: on ? "Refund requests are paused." : "Refund requests are open again." };
}

// END OF FILE
