// Paystack payment provider (talks to Paystack only; no database here).
// Used when the admin picks Paystack on the "Payment provider" page.
//
// Vercel setting (never put it in code or chat):
//   PAYSTACK_SECRET_KEY or PAYSTACK_LIVE_SECRET_KEY  (sk_live_... for real money, sk_test_... for testing)
// Optional:
//   PAYSTACK_EMAIL_DOMAIN  domain for the stand-in email Paystack requires when a
//                          customer has no email (USSD). Default: the site's own domain.
//
// Our Paystack references look like "PSK-123456789012" so the rest of the
// app can tell them apart from PaySwitch's 12-digit IDs.
import crypto from "crypto";

const BASE = "https://api.paystack.co";

// Accepts either name in Vercel: PAYSTACK_SECRET_KEY or PAYSTACK_LIVE_SECRET_KEY
function secret(): string {
  const raw = process.env.PAYSTACK_SECRET_KEY || process.env.PAYSTACK_LIVE_SECRET_KEY || "";
  return String(raw).trim().replace(/^["']|["']$/g, "").trim();
}

export function paystackReady(): boolean {
  return secret().length > 10;
}

export function paystackMode(): "live" | "test" | "" {
  const k = secret();
  if (k.indexOf("sk_live_") === 0) return "live";
  if (k.indexOf("sk_test_") === 0) return "test";
  return "";
}

export function isPaystackId(id: string): boolean {
  return /^PSK-[0-9]{12}$/.test(String(id || ""));
}

export function newPaystackId(): string {
  let id = String(Math.floor(1 + Math.random() * 9));
  for (let k = 0; k < 11; k++) id += String(Math.floor(Math.random() * 10));
  return "PSK-" + id;
}

async function call(path: string, method: "GET" | "POST", body?: any, ms = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { Authorization: "Bearer " + secret(), "Content-Type": "application/json", "Cache-Control": "no-cache" },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { http: res.status, json, text };
  } catch {
    return null; // timed out or no connection
  } finally {
    clearTimeout(timer);
  }
}

// GHS 4.89 -> 489 pesewas
function pesewas(amount: number | string): number {
  return Math.round(Number(amount) * 100);
}

// Paystack needs an email. USSD customers have none, so we use a stand-in.
export function standInEmail(phone: string): string {
  const site = String(process.env.SITE_URL || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const domain = String(process.env.PAYSTACK_EMAIL_DOMAIN || site || "maynsalespoint.com").trim();
  const digits = String(phone || "").replace(/\D/g, "") || "customer";
  return "customer" + digits + "@" + domain;
}

function goodEmail(e: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ""));
}

// Ghana numbers -> Paystack mobile money provider codes
export function paystackProviderFor(local: string): "mtn" | "vod" | "atl" | null {
  const p = String(local || "").slice(0, 3);
  if (["024", "054", "055", "059", "025", "053"].indexOf(p) !== -1) return "mtn";
  if (["020", "050"].indexOf(p) !== -1) return "vod";
  if (["026", "056", "027", "057"].indexOf(p) !== -1) return "atl";
  return null;
}

// ---------------------------------------------------------------
// 1) Payment page
// ---------------------------------------------------------------
export async function paystackInitialize(p: {
  id: string;
  email: string;
  amount: string;
  callbackUrl: string;
  reference: string;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const r = await call("/transaction/initialize", "POST", {
    email: goodEmail(p.email) ? p.email : standInEmail(""),
    amount: pesewas(p.amount),
    currency: "GHS",
    reference: p.id,
    callback_url: p.callbackUrl,
    metadata: { msp_reference: p.reference },
  });
  if (!r) return { ok: false, message: "Could not reach Paystack." };
  const url = r.json && r.json.data && r.json.data.authorization_url;
  if (r.json && r.json.status === true && url) return { ok: true, url: String(url) };
  return { ok: false, message: "Paystack: " + String((r.json && r.json.message) || "HTTP " + r.http) };
}

// ---------------------------------------------------------------
// 2) MoMo prompt (USSD)
// ---------------------------------------------------------------
export async function paystackCharge(p: {
  id: string;
  payer: string;
  amount: string;
  reference: string;
}): Promise<{ kind: "sent" } | { kind: "otp" } | { kind: "uncertain" } | { kind: "error"; message: string }> {
  const provider = paystackProviderFor(p.payer);
  if (!provider) return { kind: "error", message: "Network not supported for this number" };
  const r = await call(
    "/charge",
    "POST",
    {
      email: standInEmail(p.payer),
      amount: pesewas(p.amount),
      currency: "GHS",
      reference: p.id,
      mobile_money: { phone: p.payer, provider },
      metadata: { msp_reference: p.reference },
    },
    20000
  );
  const st = r && r.json && r.json.data ? String(r.json.data.status || "") : "";
  console.log("Paystack prompt reply", {
    ref: p.reference,
    provider,
    amount: pesewas(p.amount),
    http: r ? r.http : "no answer",
    status: st,
    message: r && r.json ? String(r.json.message || "").slice(0, 160) : "",
    display: r && r.json && r.json.data ? String(r.json.data.display_text || "").slice(0, 160) : "",
  });
  if (!r) return { kind: "uncertain" };
  if (r.json && r.json.status === true) {
    if (["pay_offline", "pending", "success", "processing", "ongoing"].indexOf(st) !== -1) return { kind: "sent" };
    // Paystack texted the customer a one-time code: USSD asks for it next
    if (st === "send_otp") return { kind: "otp" };
    return { kind: "uncertain" };
  }
  if (r.http >= 500) return { kind: "uncertain" };
  return { kind: "error", message: String((r.json && (r.json.data && r.json.data.message)) || (r.json && r.json.message) || "Request refused") };
}

// Sends the code the customer typed. After it, the MoMo prompt follows.
export async function paystackSubmitOtp(p: {
  id: string;
  otp: string;
}): Promise<{ kind: "sent" } | { kind: "otp" } | { kind: "uncertain" } | { kind: "error"; message: string }> {
  const r = await call("/charge/submit_otp", "POST", { otp: p.otp, reference: p.id }, 20000);
  const st = r && r.json && r.json.data ? String(r.json.data.status || "") : "";
  console.log("Paystack OTP reply", {
    id: p.id,
    http: r ? r.http : "no answer",
    status: st,
    message: r && r.json ? String(r.json.message || "").slice(0, 160) : "",
    display: r && r.json && r.json.data ? String(r.json.data.display_text || r.json.data.message || "").slice(0, 160) : "",
  });
  if (!r) return { kind: "uncertain" };
  if (r.json && r.json.status === true) {
    if (["pay_offline", "pending", "success", "processing", "ongoing"].indexOf(st) !== -1) return { kind: "sent" };
    if (st === "send_otp") return { kind: "otp" };
    if (st === "failed") {
      return { kind: "error", message: String((r.json.data && (r.json.data.message || r.json.data.gateway_response)) || "Payment failed") };
    }
    return { kind: "uncertain" };
  }
  if (r.http >= 500) return { kind: "uncertain" };
  // Wrong or expired code
  const msg = String((r.json && ((r.json.data && r.json.data.message) || r.json.message)) || "");
  if (/otp|code|token/i.test(msg)) return { kind: "otp" };
  return { kind: "error", message: msg || "Request refused" };
}

// ---------------------------------------------------------------
// 3) Status (same shape as PaySwitch's, so the rest of the app is unchanged)
// ---------------------------------------------------------------
function cleanPayer(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.indexOf("233") === 0 && d.length === 12) return "0" + d.slice(3);
  if (d.length === 10 && d.charAt(0) === "0") return d;
  if (d.length === 9) return "0" + d;
  return "";
}

export async function paystackStatus(id: string) {
  const r = await call("/transaction/verify/" + encodeURIComponent(id), "GET", undefined, 8000);
  if (!r) {
    return { ok: false, paid: false, final: false, code: "", status: "", reason: "", amount: "", payer: "", error: "Could not reach Paystack." };
  }
  const j = r.json || {};
  const d = j.data || {};
  const status = String(d.status || "").toLowerCase();
  // Not found yet = customer has not started paying: keep waiting
  if (j.status !== true) {
    const msg = String(j.message || "");
    const notFound = /not\s*found/i.test(msg) || r.http === 404 || r.http === 400;
    return {
      ok: !!r.json && notFound,
      paid: false,
      final: false,
      code: String(r.http),
      status: notFound ? "pending" : "",
      reason: msg,
      amount: "",
      payer: "",
      error: notFound ? undefined : "Paystack: " + (msg || "HTTP " + r.http),
    };
  }
  const paid = status === "success";
  // "abandoned" = page opened or prompt sent but not finished yet: keep waiting
  const failed = status === "failed" || status === "reversed";
  const auth = d.authorization || {};
  const payer = cleanPayer(auth.mobile_money_number || auth.sender_mobile_number || auth.account_name_number || "");
  return {
    ok: true,
    paid,
    final: paid || failed,
    code: status,
    status,
    reason: String(d.gateway_response || d.message || ""),
    amount: d.amount !== undefined && d.amount !== null ? (Number(d.amount) / 100).toFixed(2) : "",
    payer,
    error: undefined as string | undefined,
  };
}

// ---------------------------------------------------------------
// 4) Webhook signature and key test
// ---------------------------------------------------------------
export function paystackSignatureOk(rawBody: string, signature: string | null): boolean {
  if (!signature || !paystackReady()) return false;
  const want = crypto.createHmac("sha512", secret()).update(rawBody).digest("hex");
  const a = Buffer.from(want);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function paystackKeyTest(): Promise<{ ok: boolean; text: string }> {
  const r = await call("/balance", "GET", undefined, 8000);
  if (!r) return { ok: false, text: "Could not reach Paystack." };
  if (r.json && r.json.status === true) {
    const list: any[] = Array.isArray(r.json.data) ? r.json.data : [];
    const ghs = list.find((b) => String(b.currency) === "GHS") || list[0];
    const bal = ghs ? " Balance: " + String(ghs.currency || "") + " " + (Number(ghs.balance || 0) / 100).toFixed(2) + "." : "";
    return { ok: true, text: "Keys accepted (" + (paystackMode() || "unknown mode") + ")." + bal };
  }
  return { ok: false, text: "Paystack refused the key: " + String((r.json && r.json.message) || "HTTP " + r.http) };
}

// END OF FILE
