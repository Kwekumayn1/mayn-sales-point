import { createAdminClient } from "@/lib/supabase/admin";
import {
  justicePlaceOrder,
  justiceGetOrder,
  mapStatus,
  normalizePhone,
  parseSizeGb,
  networkOf,
  beneficiaryOf,
} from "@/lib/suppliers/justice";
import { xpresPlaceOrder, xpresGetOrder, mapXpresStatus } from "@/lib/suppliers/xpres";
import {
  muviinBuyData,
  muviinGetStatus,
  muviinBuyAirtime,
  muviinGetAirtimeStatus,
  mapMuviinStatus,
} from "@/lib/suppliers/muviin";
import { mapMoolreSale, moolreBuyAirtime, moolreBuyData, moolreSaleStatus, networkKey } from "@/lib/suppliers/moolre-sales";
import { partsStatus } from "@/lib/suppliers/bmi-parts";
import { brosoleenGetOrder, brosoleenPlaceOrder, mapBrosoleenStatus, telecelSettings } from "@/lib/suppliers/brosoleen";
import { alertVendor } from "@/lib/sms/order-alerts";

// Which supplier handles an order:
//   MTN data        -> Justice Data Shop ("justice"), network MTN
//   AT BigTime data -> Justice Data Shop ("justice"), network AIRTELTIGO_BIGTIME
//   ATishare data   -> XpresPortal ("xpres")
//   Telecel data    -> Brosoleen ("brosoleen"), with its own on/off switch on the Supplier orders page
//   Instant Data    -> Muviin ("muviin"), packages linked on the admin Instant Data page
//   Airtime         -> Muviin ("muviin"), any amount (see create_airtime_order)
// Instant Data and Airtime can each be switched to Moolre ("moolre") on the admin Instant Data
// page. supplierFor() still says "muviin" for them; resellerFor() gives the one really in use.
const ORDER_FIELDS =
  "id, order_number, status, product_name, variant_id, variant_name, custom_field_values, supplier_status, supplier_order_id";

// Paid orders a supplier can take (used to find orders waiting to be sent)
export const SUPPLIER_PRODUCTS =
  "product_name.ilike.%instant data%,product_name.ilike.airtime%,product_name.ilike.%mtn%,product_name.ilike.%ishare%,product_name.ilike.%airtel%,product_name.ilike.at%,product_name.ilike.%bigtime%,product_name.ilike.%big time%";

// The same list, plus Telecel only while its own switch is on
export function supplierProducts(telecelOn: boolean): string {
  return SUPPLIER_PRODUCTS + (telecelOn ? ",product_name.ilike.%telecel%data%" : "");
}

// Normal Telecel data. Not Instant Data or airtime.
export function isTelecelData(productName: any): boolean {
  const p = String(productName || "");
  return /telecel.*\bdata\b/i.test(p) && !isInstantData(p) && !isAirtime(p);
}

export function isBigTime(productName: any): boolean {
  return /big\s*time/i.test(String(productName || ""));
}

export function isAtIshare(productName: any): boolean {
  const p = String(productName || "");
  if (/big\s*time/i.test(p)) return false;
  return /ishare|airtel/i.test(p) || /^\s*at\b/i.test(p);
}

// Instant Data products (any network) go to Muviin
export function isInstantData(productName: any): boolean {
  return /instant\s*data/i.test(String(productName || ""));
}

// Airtime orders (product "Airtime")
export function isAirtime(productName: any): boolean {
  return /^airtime\b/i.test(String(productName || "").trim());
}

// Normal MTN data (sent through Justice). Not Instant Data, airtime, BigTime or MTN SIM fees.
export function isMtnData(productName: any): boolean {
  return /\bdata\b/i.test(String(productName || "")) && supplierFor(productName) === "justice" && networkOf(productName) === "MTN";
}

export function supplierFor(productName: any): "justice" | "xpres" | "muviin" | "brosoleen" | "" {
  if (isInstantData(productName) || isAirtime(productName)) return "muviin";
  if (networkOf(productName) === "MTN") return "justice";
  if (isBigTime(productName)) return "justice";
  if (isAtIshare(productName)) return "xpres";
  if (isTelecelData(productName)) return "brosoleen";
  return "";
}

export function supplierLabel(s: any): string {
  if (s === "muviin") return "Muviin";
  if (s === "moolre") return "Moolre";
  if (s === "brosoleen") return "Brosoleen";
  return s === "xpres" ? "XpresPortal" : "Justice";
}

// One switch (on the admin Supplier orders page) controls auto-send for both suppliers
export async function autoSendOn(admin: any): Promise<boolean> {
  const { data } = await admin.from("msp_settings").select("value").eq("key", "justice_auto_send").maybeSingle();
  return !!data && data.value === "on";
}

// Who delivers Airtime / Instant Data right now
export async function resellerFor(admin: any, productName: any): Promise<"muviin" | "moolre"> {
  const key = isAirtime(productName) ? "airtime_supplier" : "instant_supplier";
  const { data } = await admin.from("msp_settings").select("value").eq("key", key).maybeSingle();
  return data && data.value === "moolre" ? "moolre" : "muviin";
}

export function planFor(order: any) {
  const supplier = supplierFor(order.product_name);
  const size = parseSizeGb(order.variant_name);
  const phone = normalizePhone(beneficiaryOf(order.custom_field_values));
  if (!supplier) return { ok: false, note: "Not an MTN, AT BigTime, ATishare, Telecel or Instant Data order." };
  if (supplier === "muviin") {
    if (!phone) return { ok: false, note: "Beneficiary number is missing or not a valid 10-digit number." };
    return { ok: true, supplier, network: "", size: 0, phone };
  }
  if (!size) return { ok: false, note: "No GB size found in the option name." };
  if (!phone) return { ok: false, note: "Beneficiary number is missing or not a valid 10-digit number." };
  if (supplier === "brosoleen") return { ok: true, supplier, network: "TELECEL", size, phone };
  const network =
    supplier === "xpres" ? "AT" : networkOf(order.product_name) === "MTN" ? "MTN" : "AIRTELTIGO_BIGTIME";
  return { ok: true, supplier, network, size, phone };
}

// Sends ONE paid order to its supplier. Safe to call many times: an order is
// claimed first, so it can never be sent twice.
// opts.retry: a deliberate re-send after a confirmed failure, so XpresPortal
// gets a fresh reference (the old one would just return the failed order).
export async function dispatchOrder(orderId: string, opts?: { force?: boolean; retry?: boolean }) {
  const admin: any = createAdminClient();

  const { data: order } = await admin.from("orders").select(ORDER_FIELDS).eq("id", orderId).maybeSingle();
  if (!order) return { result: "skipped", note: "Order not found." };
  if (order.status !== "paid" || order.supplier_status) {
    return { result: "skipped", note: "Already handled." };
  }
  if (!(opts && opts.force) && !(await autoSendOn(admin))) {
    return { result: "skipped", note: "Auto-send is off." };
  }

  // Telecel has its own switch. While it is off, only the admin's "Send now" sends (used for testing).
  const telecel = supplierFor(order.product_name) === "brosoleen" ? await telecelSettings(admin) : null;
  if (telecel && !telecel.on && !(opts && opts.force)) return { result: "skipped", note: "Telecel auto-send is off." };
  if (telecel && (!telecel.networkId || !telecel.gbUnit)) {
    return { result: "skipped", note: "Save the Telecel settings on the Supplier orders page first." };
  }

  const plan: any = planFor(order);
  if (!plan.ok) return await noteSkip(admin, order.id, plan.note);

  // Instant Data: find the Muviin bundle linked to this package
  let bundleId = 0;
  let moolreBundle = "";
  let moolreNet = "";
  let reseller = plan.supplier === "muviin" ? await resellerFor(admin, order.product_name) : "";
  const airtime = plan.supplier === "muviin" && isAirtime(order.product_name);
  const cf: any = order.custom_field_values || {};
  const airtimeAmount = Number(cf["Airtime amount"] || 0);
  const airtimeNetwork = String(cf["Network"] || "").toLowerCase();
  if (airtime) {
    if (!(airtimeAmount >= 1) || ["mtn", "telecel", "at"].indexOf(airtimeNetwork) < 0) {
      return await noteSkip(admin, order.id, "This airtime order has no amount or network.");
    }
  } else if (plan.supplier === "muviin") {
    const { data: link } = await admin
      .from("muviin_bundles")
      .select("bundle_id, network, moolre_bundle")
      .eq("variant_id", order.variant_id)
      .maybeSingle();
    bundleId = link ? Number(link.bundle_id) : 0;
    // Moolre-only packages (no Muviin bundle) always go through Moolre; an old package Moolre
    // does not have still goes through Muviin.
    if (link && link.moolre_bundle && !bundleId) reseller = "moolre";
    if (link && !link.moolre_bundle && bundleId) reseller = "muviin";
    if (reseller === "moolre") {
      moolreBundle = String((link && link.moolre_bundle) || "");
      moolreNet = networkKey(link && link.network);
      if (!moolreBundle || !moolreNet) {
        return await noteSkip(admin, order.id, "This Instant Data package is not linked to a Moolre bundle yet.");
      }
    } else if (!bundleId) return await noteSkip(admin, order.id, "This Instant Data package is not linked to a Muviin bundle yet.");
  }

  // Claim the order. If someone else already did, stop.
  const { data: claimed } = await admin
    .from("orders")
    .update({ supplier_status: "sending", supplier: reseller || plan.supplier, supplier_claimed_at: new Date().toISOString() })
    .eq("id", order.id)
    .is("supplier_status", null)
    .select("id");
  if (!claimed || claimed.length === 0) return { result: "skipped", note: "Already being sent." };

  const name = supplierLabel(reseller || plan.supplier);
  let placed: any;
  if (plan.supplier === "muviin") {
    const extRef = opts && opts.retry ? order.order_number + "-R" + Date.now().toString(36) : order.order_number;
    if (reseller === "moolre") {
      placed = airtime
        ? await moolreBuyAirtime({ phone: plan.phone, amount: airtimeAmount, network: airtimeNetwork, extRef })
        : await moolreBuyData({ phone: plan.phone, bundle: moolreBundle, network: moolreNet, extRef });
    } else placed = airtime
      ? await muviinBuyAirtime({ phone: plan.phone, amount: airtimeAmount, network: airtimeNetwork, extRef })
      : await muviinBuyData({ bundleId, phone: plan.phone, extRef });
  } else if (plan.supplier === "xpres") {
    const reference =
      opts && opts.retry ? order.order_number + "-R" + Date.now().toString(36) : order.order_number;
    placed = await xpresPlaceOrder({ phone: plan.phone, size: plan.size, reference });
  } else if (plan.supplier === "brosoleen" && telecel) {
    placed = await brosoleenPlaceOrder({
      phone: plan.phone,
      sizeGb: plan.size,
      networkId: telecel.networkId,
      gbUnit: telecel.gbUnit,
      reference: opts && opts.retry ? order.order_number + "-R" + Date.now().toString(36) : order.order_number,
    });
  } else {
    const site = String(process.env.SITE_URL || "").replace(/\/+$/, "");
    placed = await justicePlaceOrder({
      phone: plan.phone,
      size: plan.size,
      network: plan.network,
      callback: site ? site + "/api/justice/webhook" : undefined,
    });
  }

  if (placed.outcome === "sent") {
    await admin
      .from("orders")
      .update({
        supplier_status: "sent",
        supplier_order_id: placed.id,
        supplier_message: placed.status,
        supplier_sent_at: new Date().toISOString(),
        status: "processed",
      })
      .eq("id", order.id);
    return { result: "sent", note: name + ": " + placed.status };
  }

  if (placed.outcome === "rejected") {
    await admin
      .from("orders")
      .update({ supplier_status: "failed", supplier_message: placed.message })
      .eq("id", order.id);
    return { result: "failed", note: name + ": " + placed.message };
  }

  // Unknown: we cannot tell if the supplier received it. Never auto-retry.
  await admin
    .from("orders")
    .update({
      supplier_status: "review",
      supplier_message: placed.message + " Check " + name + " before sending again.",
    })
    .eq("id", order.id);
  return { result: "review", note: name + ": " + placed.message };
}

// Saves why an order was not sent, without changing its status, so the admin can check it
async function noteSkip(admin: any, id: string, note: string) {
  await admin.from("orders").update({ supplier_message: "Not sent: " + note }).eq("id", id).is("supplier_status", null);
  return { result: "skipped", note };
}

// Ask the supplier for the latest status of one sent order and update ours.
export async function syncOne(order: any) {
  const admin: any = createAdminClient();
  if (!order || !order.supplier_order_id) return { ok: false, note: "No supplier order id." };

  let supplier = order.supplier;
  if (supplier === undefined || order.product_name === undefined) {
    const { data: row } = await admin.from("orders").select("supplier, product_name").eq("id", order.id).maybeSingle();
    if (supplier === undefined) supplier = row ? row.supplier : null;
    if (order.product_name === undefined) order = { ...order, product_name: row ? row.product_name : "" };
  }

  let got: any;
  let mapped: "completed" | "failed" | "pending";
  if (supplier === "moolre") {
    const m = await moolreSaleStatus(order.supplier_order_id);
    if (!m.ok) return { ok: false, note: m.message };
    got = { status: m.tx === 2 ? "FAILED (Moolre returned the money)" : m.status };
    mapped = mapMoolreSale(m.tx);
  } else if (supplier === "muviin") {
    got = isAirtime(order.product_name)
      ? await muviinGetAirtimeStatus(order.supplier_order_id)
      : await muviinGetStatus(order.supplier_order_id);
    if (!got.ok) return { ok: false, note: got.message };
    mapped = mapMuviinStatus(got.status);
  } else if (supplier === "xpres") {
    got = await xpresGetOrder(order.supplier_order_id);
    if (!got.ok) return { ok: false, note: got.message };
    mapped = mapXpresStatus(got.status);
  } else if (supplier === "brosoleen") {
    // BMI orders can be several packages: one status for all of them
    got = (await partsStatus(admin, order.id, order.supplier_order_id)) || (await brosoleenGetOrder(order.supplier_order_id));
    if (!got.ok) return { ok: false, note: got.message };
    if (got.mapped === "partly") {
      await admin
        .from("orders")
        .update({ supplier_status: "review", supplier_message: "BMI partly sent: " + got.status + ". Finish it under Instant MTN packages." })
        .eq("id", order.id)
        .eq("supplier_status", "sent");
      await admin.from("bmi_sends").update({ state: "part", note: got.status }).eq("order_id", order.id);
      return { ok: true, note: got.status, mapped: "pending" };
    }
    mapped = got.mapped || mapBrosoleenStatus(got.status);
  } else {
    got = await justiceGetOrder(order.supplier_order_id);
    if (!got.ok) return { ok: false, note: got.message };
    mapped = mapStatus(got.status);
  }

  // What the order said before this check, so vendor SMS alerts go out only on a real change
  const { data: before } = await admin
    .from("orders")
    .select("status, supplier_status, supplier_order_id, queued_at")
    .eq("id", order.id)
    .maybeSingle();
  // The number is being replaced or the order refunded, or this answer is about an old
  // (cancelled) supplier order: ignore it
  if (
    before &&
    (before.supplier_status === "replacing" ||
      before.supplier_status === "refunding" ||
      before.supplier_order_id !== order.supplier_order_id)
  ) {
    return { ok: false, note: "Order is being replaced or refunded, or was resent; old status ignored." };
  }
  // Justice moved the order out of QUEUED: a refund still waiting for the admin is no longer valid
  if (String(got.status || "").toUpperCase().indexOf("QUEUE") === -1) {
    await admin
      .from("refund_requests")
      .update({
        status: "rejected",
        admin_note: "Justice moved the order to " + String(got.status || "another status") + " before the refund.",
        decided_at: new Date().toISOString(),
      })
      .eq("order_id", order.id)
      .eq("status", "pending");
  }

  if (mapped === "completed") {
    await admin
      .from("orders")
      .update({ supplier_status: "completed", supplier_message: got.status, status: "delivered" })
      .eq("id", order.id)
      .eq("supplier_order_id", order.supplier_order_id)
      .not("supplier_status", "in", "(replacing,refunding)");
    if (before && before.status !== "delivered") await alertVendor(order.id, "delivered");
  } else if (mapped === "failed") {
    const why = supplier === "muviin" ? (got.reason ? " - " + got.reason : " (no reason given by Muviin)") : "";
    await admin
      .from("orders")
      .update({ supplier_status: "failed", supplier_message: got.status + why, status: "paid" })
      .eq("id", order.id)
      .eq("supplier_order_id", order.supplier_order_id)
      .not("supplier_status", "in", "(replacing,refunding)");
  } else {
    const isQueued = String(got.status || "").toUpperCase().indexOf("QUEUE") !== -1;
    const upd: any = { supplier_message: got.status };
    // Remember when it was first seen queued (Replace / Refund open 7 hours later)
    if (isQueued && before && !before.queued_at) upd.queued_at = new Date().toISOString();
    await admin
      .from("orders")
      .update(upd)
      .eq("id", order.id)
      .eq("supplier_order_id", order.supplier_order_id)
      .not("supplier_status", "in", "(replacing,refunding)");
    // Justice "QUEUED": MTN is verifying a number new to MTN UP2U
    if (String(got.status || "").toUpperCase().indexOf("QUEUE") !== -1) await alertVendor(order.id, "queued");
  }
  return { ok: true, note: got.status, mapped };
}

// END OF FILE
