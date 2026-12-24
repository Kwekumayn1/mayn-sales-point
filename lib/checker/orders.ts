// Results Checker orders: create, follow up with CheckerPort, pay the
// vendor's fixed profit once, and (if the admin allows) text the customer.
// Prices and profits are set by the admin per service, the same for every
// vendor. No parent/sub-vendor sharing applies here.
import { sendSms } from "@/lib/sms/provider";
import { getFeeSettings, percentCharge, round2 } from "@/lib/payments/fees";
import {
  cpCreateVoucher,
  cpCreateResult,
  cpCorrection,
  cpStatus,
  siteUrl,
} from "@/lib/suppliers/checkerport";
import type { CpReply } from "@/lib/suppliers/checkerport";

export type Service = {
  key: string;
  kind: "voucher" | "result";
  label: string;
  cp_name: string;
  price_name: string;
  price: number;
  vendor_profit: number;
  active: boolean;
  sort: number;
};

export const MAX_PER_PHONE_PER_HOUR = 5;

export async function loadServices(admin: any, onlyActive: boolean): Promise<Service[]> {
  let q = admin.from("checker_services").select("*").order("sort");
  if (onlyActive) q = q.eq("active", true).gt("price", 0);
  const { data } = await q;
  return (data || []).map((s: any) => ({ ...s, price: Number(s.price), vendor_profit: Number(s.vendor_profit) }));
}

export async function getCheckerSettings(admin: any): Promise<{ sms: boolean; ussd: boolean }> {
  try {
    const { data } = await admin.from("checker_settings").select("*").eq("id", 1).maybeSingle();
    return { sms: !!(data && data.sms_enabled), ussd: !data || data.ussd_enabled !== false };
  } catch {
    return { sms: false, ussd: false };
  }
}

// A vendor by storefront name (or id)
export async function resolveVendor(admin: any, key: string): Promise<{ id: string; name: string } | null> {
  const k = String(key || "").trim().toLowerCase();
  if (!k) return null;
  const isId = /^[0-9a-f-]{36}$/.test(k);
  const { data } = await admin
    .from("profiles")
    .select("*")
    .eq(isId ? "id" : "storefront_slug", k)
    .maybeSingle();
  if (!data) return null;
  const name = String(data.full_name || data.business_name || data.name || data.storefront_slug || "Vendor");
  return { id: String(data.id), name };
}

export function localNumber(p: string): string | null {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 12 && d.indexOf("233") === 0) d = "0" + d.slice(3);
  if (d.length === 9) d = "0" + d;
  return /^0[235][0-9]{8}$/.test(d) ? d : null;
}

function newReference(): string {
  const r = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "MSPC-" + Date.now().toString(36).toUpperCase() + r;
}

// Which extra details an instant-result service needs
export function needsYear(cpName: string): boolean {
  return cpName !== "ShsPlacement";
}
export function needsDob(cpName: string): boolean {
  return cpName === "WasscePrivate" || cpName === "ShsPlacement";
}

export type CreateInput = {
  vendorId: string;
  serviceKey: string;
  phone: string;
  indexNumber?: string;
  year?: string;
  dob?: string;
  channel: "web" | "ussd";
};
export type CreateResult =
  | { ok: true; reference: string; token: string }
  | { ok: false; error: string };

export async function createCheckerOrder(admin: any, inp: CreateInput): Promise<CreateResult> {
  const services = await loadServices(admin, true);
  const s = services.find((x) => x.key === inp.serviceKey);
  if (!s) return { ok: false, error: "This service is not available right now." };
  const phone = localNumber(inp.phone);
  if (!phone) return { ok: false, error: "Enter a valid MoMo number, e.g. 0241234567." };

  let indexNumber = "";
  let year = "";
  let dob = "";
  if (s.kind === "result") {
    indexNumber = String(inp.indexNumber || "").replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z0-9/-]{6,20}$/.test(indexNumber)) return { ok: false, error: "Enter a valid index number." };
    if (needsYear(s.cp_name)) {
      year = String(inp.year || "").trim();
      const y = Number(year);
      if (!/^[0-9]{4}$/.test(year) || y < 1990 || y > new Date().getFullYear()) {
        return { ok: false, error: "Enter the exam year, e.g. 2025." };
      }
    }
    if (needsDob(s.cp_name)) {
      dob = String(inp.dob || "").trim();
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dob)) return { ok: false, error: "Enter the date of birth." };
    }
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from("checker_orders")
    .select("id", { count: "exact", head: true })
    .eq("phone", phone)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_PER_PHONE_PER_HOUR) {
    return { ok: false, error: "Too many requests from this number. Please try again later." };
  }

  // Service charge (PaySwitch % + USSD subscription %) added to what the customer pays.
  // Not shown on the menus; CheckerPort's MoMo prompt shows the total.
  const fee = percentCharge(s.price, await getFeeSettings(admin));
  const charge = round2(s.price + fee);

  const reference = newReference();
  const ins = await admin
    .from("checker_orders")
    .insert({
      reference,
      vendor_id: inp.vendorId,
      service_key: s.key,
      kind: s.kind,
      channel: inp.channel,
      price: s.price,
      vendor_profit: s.vendor_profit,
      fee,
      phone,
      index_number: indexNumber || null,
      exam_year: year || null,
      dob: dob || null,
      message: "Waiting for MoMo approval",
    })
    .select("reference, view_token")
    .single();
  if (ins.error || !ins.data) {
    console.error("checker insert failed:", ins.error && ins.error.message);
    return { ok: false, error: "Could not start your request. Please try again." };
  }

  const r: CpReply =
    s.kind === "voucher"
      ? await cpCreateVoucher({ platform: s.cp_name, phone, price: charge, reference })
      : await cpCreateResult({
          type: s.cp_name,
          phone,
          price: charge,
          reference,
          indexNumber,
          year: year || undefined,
          dob: dob || undefined,
        });

  if (!r.ok && r.status !== "NETWORK") {
    console.error("CheckerPort create refused:", r.errorCode, r.message);
    await admin
      .from("checker_orders")
      .update({ status: "failed", message: r.message.slice(0, 300), status_code: r.errorCode || null, updated_at: new Date().toISOString() })
      .eq("reference", reference);
    return { ok: false, error: friendlyError(r) };
  }
  return { ok: true, reference, token: String(ins.data.view_token) };
}

function friendlyError(r: CpReply): string {
  if (r.errorCode === "SERVICE_UNAVAILABLE") return "This service is down for now. Please try again later.";
  if (r.errorCode === "INPUT_INVALID") return "Some details are not right: " + r.message;
  return "Could not start your request. Please try again later.";
}

// Correct the index number / date of birth / year when CheckerPort asks
export async function correctCheckerOrder(
  admin: any,
  row: any,
  fix: { indexNumber?: string; dob?: string; year?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (row.status !== "needs_input") return { ok: false, error: "Nothing to correct." };
  const indexNumber = fix.indexNumber ? String(fix.indexNumber).replace(/\s+/g, "").toUpperCase() : "";
  const dob = fix.dob ? String(fix.dob).trim() : "";
  const year = fix.year ? String(fix.year).trim() : "";
  if (indexNumber && !/^[A-Z0-9/-]{6,20}$/.test(indexNumber)) return { ok: false, error: "Enter a valid index number." };
  if (dob && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dob)) return { ok: false, error: "Enter the date of birth." };
  if (year && !/^[0-9]{4}$/.test(year)) return { ok: false, error: "Enter the exam year." };
  if (!indexNumber && !dob && !year) return { ok: false, error: "Enter the corrected details." };

  const r = await cpCorrection({ reference: row.reference, indexNumber, dob, year });
  if (!r.ok && r.status !== "NETWORK") return { ok: false, error: r.message || "Correction was refused." };
  const upd: any = { status: "pending", status_code: null, message: "Checking again", updated_at: new Date().toISOString() };
  if (indexNumber) upd.index_number = indexNumber;
  if (dob) upd.dob = dob;
  if (year) upd.exam_year = year;
  await admin.from("checker_orders").update(upd).eq("reference", row.reference);
  return { ok: true };
}

const FAIL_WORDS = /fail|declin|cancel|expire|reject|insufficient/i;

function paymentFailed(d: any): boolean {
  if (!d) return false;
  const p = d.payment || {};
  const words = [d.paymentStatus, d.status, p.status, p.paymentStatus].filter(Boolean).map(String);
  return words.some((w) => FAIL_WORDS.test(w));
}

// Applies a CheckerPort status (from status-check or the webhook body)
export async function applyStatus(admin: any, row: any, r: CpReply): Promise<void> {
  const now = new Date().toISOString();
  if (r.status === "NETWORK") return;
  const upd: any = { synced_at: now };

  if (!r.ok) {
    const ageMin = (Date.now() - new Date(row.created_at).getTime()) / 60000;
    const neverCreated = r.errorCode === "INVALID_REFERENCE_ID";
    if (row.status !== "complete" && (!neverCreated || ageMin > 5)) {
      upd.status = "failed";
      upd.message = (r.message || "Failed").slice(0, 300);
      upd.updated_at = now;
    }
    await admin.from("checker_orders").update(upd).eq("reference", row.reference);
    return;
  }

  const d = r.data || {};
  const ss = String(d.serviceStatus || "").toLowerCase();
  if (d.vouchers) upd.vouchers = d.vouchers;
  if (d.result) upd.result = d.result;
  if (d.payment) upd.payment = d.payment;
  if (d.serviceStatus) upd.service_status = String(d.serviceStatus);
  upd.status_code = d.statusCode ? String(d.statusCode) : null;

  let next = row.status;
  if (ss === "complete") next = "complete";
  else if (row.status !== "complete") {
    if (ss === "pending-input") next = "needs_input";
    else if (paymentFailed(d)) next = "failed";
    else next = "pending";
  }
  if (next !== row.status) upd.updated_at = now;
  upd.status = next;
  upd.message =
    next === "complete"
      ? "Done"
      : next === "needs_input"
        ? "Please correct the details"
        : next === "failed"
          ? String(d.message || r.message || "Payment not completed").slice(0, 300)
          : row.message;
  await admin.from("checker_orders").update(upd).eq("reference", row.reference);

  if (next === "complete") {
    await creditProfit(admin, row.reference);
    await sendCheckerSms(admin, row.reference);
  }
}

export async function syncChecker(admin: any, reference: string): Promise<void> {
  const { data: row } = await admin.from("checker_orders").select("*").eq("reference", reference).maybeSingle();
  if (!row) return;
  const r = await cpStatus(reference);
  await applyStatus(admin, row, r);
}

// Pays the vendor's fixed profit once (safe to call many times)
export async function creditProfit(admin: any, reference: string): Promise<boolean> {
  const { data: claimed } = await admin
    .from("checker_orders")
    .update({ profit_credited: true })
    .eq("reference", reference)
    .eq("status", "complete")
    .eq("profit_credited", false)
    .gt("vendor_profit", 0)
    .select("vendor_id, vendor_profit, service_key")
    .maybeSingle();
  if (!claimed) return false;
  const ins = await admin.from("wallet_transactions").insert({
    vendor_id: claimed.vendor_id,
    wallet_type: "profit",
    amount: Number(claimed.vendor_profit),
    reason: "Results checker sale " + reference,
  });
  if (ins.error) {
    console.error("checker profit credit failed:", ins.error.message);
    await admin.from("checker_orders").update({ profit_credited: false }).eq("reference", reference);
    return false;
  }
  return true;
}

// Serial and PIN pairs from CheckerPort's voucher list
export function voucherPairs(v: any): { serial: string; pin: string }[] {
  const list: any[] = Array.isArray(v) ? v : v ? [v] : [];
  return list.map((x) => {
    if (typeof x === "string") return { serial: x, pin: "" };
    return {
      serial: String(x.serial ?? x.serialNumber ?? x.serial_number ?? x.serialNo ?? ""),
      pin: String(x.pin ?? x.pinCode ?? x.pin_code ?? x.voucherPin ?? x.code ?? ""),
    };
  });
}

async function sendCheckerSms(admin: any, reference: string): Promise<void> {
  const st = await getCheckerSettings(admin);
  if (!st.sms) return;
  const { data: row } = await admin
    .from("checker_orders")
    .update({ sms_sent: true })
    .eq("reference", reference)
    .eq("sms_sent", false)
    .select("*, checker_services(label)")
    .maybeSingle();
  if (!row) return;
  const label = (row.checker_services && row.checker_services.label) || "Results Checker";
  let text = "";
  if (row.kind === "voucher") {
    const pairs = voucherPairs(row.vouchers).filter((p) => p.serial || p.pin);
    if (pairs.length === 0) {
      await admin.from("checker_orders").update({ sms_sent: false }).eq("reference", reference);
      return;
    }
    text = label + "\n" + pairs.map((p) => "Serial: " + p.serial + "\nPIN: " + p.pin).join("\n") + "\nThank you.";
  } else {
    text = "Your " + label.replace(" (instant)", "") + " is ready: " + siteUrl() + "/checker?r=" + row.reference + "&t=" + row.view_token;
  }
  try {
    const ok = await sendSms("233" + String(row.phone).slice(1), text.slice(0, 300), reference);
    if (!ok) await admin.from("checker_orders").update({ sms_sent: false }).eq("reference", reference);
  } catch {
    await admin.from("checker_orders").update({ sms_sent: false }).eq("reference", reference);
  }
}

// Follows up open orders (pending for over a minute) and unpaid profits
export async function syncOpen(admin: any, limit: number): Promise<number> {
  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const stale = new Date(Date.now() - 60 * 1000).toISOString();
  const { data: rows } = await admin
    .from("checker_orders")
    .select("reference, synced_at")
    .in("status", ["pending", "needs_input"])
    .gte("created_at", since)
    .lte("created_at", stale)
    .order("created_at", { ascending: true })
    .limit(limit);
  let n = 0;
  for (const r of rows || []) {
    if (r.synced_at && new Date(r.synced_at).getTime() > Date.now() - 60 * 1000) continue;
    await syncChecker(admin, r.reference);
    n++;
  }
  const { data: unpaid } = await admin
    .from("checker_orders")
    .select("reference")
    .eq("status", "complete")
    .eq("profit_credited", false)
    .gt("vendor_profit", 0)
    .limit(20);
  for (const u of unpaid || []) await creditProfit(admin, u.reference);
  return n;
}

// END OF FILE
  
