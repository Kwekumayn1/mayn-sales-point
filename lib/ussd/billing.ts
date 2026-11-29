// USSD session billing, the vendor key from the dialled code,
// and the low-sessions SMS reminder.

import { sendSms } from "@/lib/sms/provider";

export const UNAVAILABLE_TEXT =
  "This vendor's USSD service is unavailable right now. Please try again later.";

const DEFAULT_BASE_CODE = "*426*240#";

export const DEFAULT_ALERT_MESSAGE =
  "Mayn Sales Point: you have {{balance}} USSD sessions left. Buy more on My USSD so customers can keep reaching you on {{ussd_code}} with ID {{vendor_id}}.";

function groupsOf(code: string): string[] {
  return String(code || "")
    .replace(/^\*/, "")
    .replace(/#$/, "")
    .split("*")
    .filter((g) => g !== "");
}

// Your own code (*426*240#) is the base. Only something extra after it,
// like *426*240*116#, is read as a vendor key. The base code on its own
// is never mistaken for a vendor.
export function extractVendorKey(body: any): string {
  const base = groupsOf(process.env.USSD_BASE_CODE || DEFAULT_BASE_CODE);
  const candidates = [String(body?.ussdString ?? ""), String(body?.code ?? "")];
  for (const c of candidates) {
    const s = c.trim();
    if (!/^\*[0-9*]+#$/.test(s)) continue;
    const g = groupsOf(s);
    if (g.length !== base.length + 1) continue;
    let same = true;
    for (let i = 0; i < base.length; i++) {
      if (g[i] !== base[i]) same = false;
    }
    const key = g[base.length];
    if (same && /^[0-9]{1,8}$/.test(key)) return key;
  }
  return "";
}

// 233XXXXXXXXX, or "" when not a valid Ghana number
function toIntl(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length === 12) return d;
  if (d.charAt(0) === "0" && d.length === 10) return "233" + d.slice(1);
  if (d.length === 9) return "233" + d;
  return "";
}

export function buildAlertMessage(
  template: string,
  balance: number,
  vendorCode: string,
  ussdCode: string
): string {
  const t = template && template.trim() ? template : DEFAULT_ALERT_MESSAGE;
  return t
    .split("{{balance}}")
    .join(String(balance))
    .split("{{vendor_id}}")
    .join(vendorCode)
    .split("{{ussd_code}}")
    .join(ussdCode)
    .trim();
}

// Sends the low-sessions SMS when the database says it is due
// (once until the vendor buys sessions again).
async function lowSessionAlert(admin: any, vendorId: string): Promise<void> {
  const { data, error } = await admin.rpc("ussd_claim_low_alert", { p_vendor: vendorId });
  if (error) {
    console.error("USSD low alert check failed:", error.message);
    return;
  }
  if (!data) return;
  const d: any = data;
  const phone = toIntl(String(d.phone || ""));
  if (!phone) {
    await admin.from("ussd_low_alerts").update({ sent: false }).eq("vendor_id", vendorId);
    return;
  }
  const message = buildAlertMessage(
    String(d.message || ""),
    Number(d.balance) || 0,
    String(d.vendor_code || ""),
    String(d.ussd_code || DEFAULT_BASE_CODE)
  );
  const ok = await sendSms(phone, message, "ussdlow-" + vendorId + "-" + Date.now());
  await admin.from("ussd_low_alerts").update({ sent: ok }).eq("vendor_id", vendorId);
  console.log("USSD low-session alert", { vendorId, sent: ok });
}

// Waits for the job, but never longer than ms
function withTimeout(p: Promise<void>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    p.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      }
    );
  });
}

// Charges one session to the vendor (once per Uzo session ID).
// Returns false only when the vendor has no sessions left.
// If anything goes wrong with billing, customers are NOT blocked.
export async function chargeSession(
  admin: any,
  vendorId: string,
  sessionId: string
): Promise<boolean> {
  let ok = true;
  try {
    const { data, error } = await admin.rpc("ussd_charge_session", {
      p_vendor: vendorId,
      p_session: sessionId,
    });
    if (error) {
      console.error("USSD charge error:", error.message);
      return true;
    }
    ok = data === true;
  } catch (e: any) {
    console.error("USSD charge crashed:", e && e.message);
    return true;
  }

  // Low-sessions reminder. It never holds the customer's menu
  // for more than a few seconds.
  await withTimeout(lowSessionAlert(admin, vendorId), 3500);
  return ok;
}

// END OF FILE
