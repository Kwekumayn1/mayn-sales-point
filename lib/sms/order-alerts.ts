// SMS alerts to the VENDOR who made a sale, for supplier orders
// (MTN, AT BigTime and ATishare data):
//   "delivered" - the order was marked delivered
//   "queued"    - Justice put an MTN order in the queue (MTN UP2U verification)
// Each order gets each alert at most ONCE (table vendor_order_sms).
// The admin turns this on or off on the Supplier orders page.
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSms } from "@/lib/sms/provider";
import { normalizePhone, parseSizeGb } from "@/lib/suppliers/justice";

export type AlertKind = "delivered" | "queued";

const SETTING_KEY = "vendor_order_sms";

// The admin's on/off choice (cached for 30 seconds)
let cached: { on: boolean; at: number } | null = null;

export async function vendorAlertsOn(admin: any): Promise<boolean> {
  if (cached && Date.now() - cached.at < 30000) return cached.on;
  let on = false;
  try {
    const { data } = await admin.from("msp_settings").select("value").eq("key", SETTING_KEY).maybeSingle();
    on = !!data && data.value === "on";
  } catch {
    on = false;
  }
  cached = { on, at: Date.now() };
  return on;
}

export async function setVendorAlerts(admin: any, on: boolean): Promise<string> {
  const { error } = await admin
    .from("msp_settings")
    .upsert({ key: SETTING_KEY, value: on ? "on" : "off" }, { onConflict: "key" });
  if (error) return error.message;
  cached = { on, at: Date.now() };
  return "";
}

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

// "5GB", "Telecel 5GB", "AT BigTime 10GB", "ATishare 2GB". MTN is never named: networks block such SMS.
function packLabel(productName: any, variantName: any): string {
  const p = String(productName || "");
  let net = "";
  if (/big\s*time/i.test(p)) net = "AT BigTime ";
  else if (/telecel|vodafone/i.test(p)) net = "Telecel ";
  else if (!/mtn|^airtime/i.test(p)) net = "ATishare ";
  const size = parseSizeGb(variantName) || parseSizeGb(p);
  return size ? net + size + "GB" : net.trim();
}

// Builds the text and keeps it within one SMS (160 characters).
// It names the ORDER ID, never the customer's phone number.
export function alertText(kind: AlertKind, orderNumber: string, pack: string): string {
  const id = orderNumber || "your order";
  const make = (withPack: boolean) => {
    const sale = "Your sale " + id + (withPack && pack ? " (" + pack + ")" : "");
    if (kind === "delivered") {
      return sale + " is marked delivered successfully. Revert to admin for support if customer reports otherwise.";
    }
    return (
      sale +
      " is marked queued. See My Orders to explain to customer, or replace the number if they can't wait."
    );
  };
  const full = make(true);
  return full.length <= 160 ? full : make(false).slice(0, 160);
}

// Sends one alert for one order. Never throws. Returns a short note.
export async function alertVendor(orderId: string, kind: AlertKind): Promise<string> {
  try {
    const admin: any = createAdminClient();
    if (!(await vendorAlertsOn(admin))) return "off";

    const { data: o } = await admin
      .from("orders")
      .select("id, order_number, vendor_id, product_name, variant_name, supplier, supplier_status")
      .eq("id", orderId)
      .maybeSingle();
    if (!o || !o.vendor_id) return "no vendor";

    // The queued explanation in My Orders is for MTN orders at Justice
    if (kind === "queued") {
      const done = o.supplier_status === "completed" || o.supplier_status === "failed";
      if (done || o.supplier === "xpres" || !/mtn/i.test(String(o.product_name || ""))) return "not an MTN queue";
    }

    const { data: v } = await admin.from("profiles").select("phone, role").eq("id", o.vendor_id).maybeSingle();
    if (!v) return "no vendor";
    if (v.role === "admin" || v.role === "super_admin") return "admin sale";
    const local = normalizePhone(v.phone);
    if (!local) return "vendor has no valid phone";

    // Claim this alert first, so it can never be sent twice
    const { error: claimErr } = await admin
      .from("vendor_order_sms")
      .insert({ order_id: o.id, kind, vendor_id: o.vendor_id, phone: local });
    if (claimErr) return claimErr.code === "23505" ? "already sent" : "claim failed: " + claimErr.message;

    // Served with another size from the instant packages: say the size that was really sent
    let pack = packLabel(o.product_name, o.variant_name);
    if (kind === "delivered" && o.supplier === "brosoleen") {
      const { data: b } = await admin.from("bmi_sends").select("from_gb, to_gb").eq("order_id", o.id).eq("state", "sent").maybeSingle();
      if (b) pack = Number(b.to_gb) + "GB for " + Number(b.from_gb) + "GB";
    }
    const text = alertText(kind, String(o.order_number || ""), pack);
    const ok = await withTimeout(sendSms("233" + local.slice(1), text, (kind === "delivered" ? "vd-" : "vq-") + o.id), 8000, false);
    await admin.from("vendor_order_sms").update({ sent: ok }).eq("order_id", o.id).eq("kind", kind);
    console.log("vendor " + kind + " SMS", o.id, ok ? "sent" : "not sent");
    return ok ? "sent" : "not sent";
  } catch (e: any) {
    console.log("vendor alert error", e && e.message);
    return "error";
  }
}

// END OF FILE
      
