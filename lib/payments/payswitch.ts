// PaySwitch (TheTeller) payment provider adapter.
// Used only when the admin switches payments to PaySwitch on the
// "Payment provider" page. Moolre stays the default.
//
// Vercel settings (never put these in code or chat):
//   PAYSWITCH_MERCHANT_ID, PAYSWITCH_API_USER, PAYSWITCH_API_KEY
//   PAYSWITCH_TEST = "true" only for test.theteller.net
//   Optional, only if PaySwitch gives you different addresses:
//   PAYSWITCH_CHECKOUT_URL, PAYSWITCH_PROCESS_URL, PAYSWITCH_STATUS_URL (use {id})
import { createAdminClient } from "@/lib/supabase/admin";
import {
  paystackReady,
  isPaystackId,
  newPaystackId,
  paystackInitialize,
  paystackCharge,
  paystackSubmitOtp,
  paystackStatus,
} from "@/lib/payments/paystack";
import { yebeckReady, isYebeckId, newYebeckId, yebeckNetworkFor } from "@/lib/payments/yebeck";
import { yebeckSend, yebeckStatusFor } from "@/lib/payments/yebeck-pay";

// Paystack payments use the same records (payswitch_tx) with IDs like "PSK-123456789012".
// Yebeck payments too, with IDs like "YBK-123456789012".
export type Provider = "moolre" | "payswitch" | "paystack" | "yebeck";

// ---------------------------------------------------------------
// Which provider takes NEW payments (admin switch, cached 20 seconds)
// ---------------------------------------------------------------
// Two separate switches:
//   "web"  = payment pages (website checkout, wallet top-ups, own products, USSD session packs)
//   "ussd" = the MoMo prompt sent to customers who buy on USSD
// Each can be Moolre or PaySwitch. If a switch was never set, the older single
// "payment_provider" setting is used.
export type Channel = "web" | "ussd";
const cached: Record<string, { p: Provider; at: number }> = {};

export function providerKey(channel: Channel): string {
  return channel === "ussd" ? "payment_provider_ussd" : "payment_provider_web";
}

export async function activeProvider(channel: Channel = "web"): Promise<Provider> {
  const c = cached[channel];
  if (c && Date.now() - c.at < 20000) return c.p;
  let p: Provider = "moolre";
  try {
    const admin: any = createAdminClient();
    const { data } = await admin
      .from("msp_settings")
      .select("key, value")
      .in("key", [providerKey(channel), "payment_provider"]);
    const rows: any[] = data || [];
    const own = rows.find((r) => r.key === providerKey(channel));
    const old = rows.find((r) => r.key === "payment_provider");
    const v = own ? own.value : old ? old.value : "moolre";
    if (v === "payswitch" && payswitchReady()) p = "payswitch";
    if (v === "paystack" && paystackReady()) p = "paystack";
    if (v === "yebeck" && yebeckReady()) p = "yebeck";
  } catch {
    p = "moolre";
  }
  cached[channel] = { p, at: Date.now() };
  return p;
}

export function forgetProviderCache() {
  delete cached.web;
  delete cached.ussd;
}

export function payswitchReady(): boolean {
  return !!(process.env.PAYSWITCH_MERCHANT_ID && process.env.PAYSWITCH_API_USER && process.env.PAYSWITCH_API_KEY);
}

// ---------------------------------------------------------------
// Addresses and headers
// ---------------------------------------------------------------
function isTest() {
  return process.env.PAYSWITCH_TEST === "true";
}
function checkoutUrl() {
  return process.env.PAYSWITCH_CHECKOUT_URL || (isTest() ? "https://test.theteller.net/checkout/initiate" : "https://checkout.theteller.net/initiate");
}
// Direct mobile money prompt (PaySwitch "Mobile money -> Request a payment" docs, Dec 2026)
function processUrl() {
  return process.env.PAYSWITCH_PROCESS_URL || (isTest() ? "https://test.theteller.net/api/transaction/process" : "https://gateway.theteller.net/api/transaction/process");
}
// Status of a direct prompt (same gateway as the prompt)
function promptStatusUrl(id: string) {
  const t =
    process.env.PAYSWITCH_PROMPT_STATUS_URL ||
    (isTest() ? "https://test.theteller.net/api/transaction/{id}/status" : "https://gateway.theteller.net/api/transaction/{id}/status");
  return t.replace("{id}", id);
}
function statusUrl(id: string) {
  const t =
    process.env.PAYSWITCH_STATUS_URL ||
    (isTest()
      ? "https://test.theteller.net/v1.1/users/transactions/{id}/status"
      : "https://prod.theteller.net/v1.1/users/transactions/{id}/status");
  return t.replace("{id}", id);
}
// Vercel values without stray spaces, quotes or line breaks from copy-paste
function env(name: string): string {
  return String(process.env[name] || "").trim().replace(/^["']|["']$/g, "").trim();
}

// Shape of the merchant ID, never the ID itself (for the logs)
export function merchantIdShape(): string {
  const raw = String(process.env.PAYSWITCH_MERCHANT_ID || "");
  const v = env("PAYSWITCH_MERCHANT_ID");
  return (
    "length " + v.length +
    ", starts with TTM-: " + (/^TTM-/i.test(v) ? "yes" : "no") +
    ", had extra spaces: " + (raw !== v ? "yes" : "no")
  );
}

// The gateway (direct prompt) identifies the merchant by the API username + key only;
// the older endpoints (checkout status) also take a Merchant-Id header.
function headers(withMerchant = true): Record<string, string> {
  const token = Buffer.from(env("PAYSWITCH_API_USER") + ":" + env("PAYSWITCH_API_KEY")).toString("base64");
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-cache",
    Authorization: "Basic " + token,
  };
  if (withMerchant) h["Merchant-Id"] = env("PAYSWITCH_MERCHANT_ID");
  return h;
}

function siteUrl(): string {
  return String(process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
}

// GHS 5.99 -> "000000000599"
export function tellerAmount(amount: number | string): string {
  const p = Math.round(Number(amount) * 100);
  return String(p).padStart(12, "0");
}

// PaySwitch network codes
export function rSwitchFor(local: string): string | null {
  const p = String(local || "").slice(0, 3);
  if (["024", "025", "053", "054", "055", "059"].indexOf(p) !== -1) return "MTN";
  if (["020", "050"].indexOf(p) !== -1) return "VDF";
  if (["026", "056"].indexOf(p) !== -1) return process.env.PAYSWITCH_AT_SWITCH || "ATL";
  if (["027", "057"].indexOf(p) !== -1) return process.env.PAYSWITCH_AT_SWITCH || "TGO";
  return null;
}

async function call(
  url: string,
  method: "GET" | "POST",
  body?: any,
  ms = 15000,
  withMerchant = true
): Promise<{ http: number; json: any; text: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      method,
      headers: headers(withMerchant),
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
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

// ---------------------------------------------------------------
// Our record of each PaySwitch payment (12-digit transaction ID <-> our reference)
// ---------------------------------------------------------------
async function newTransaction(
  reference: string,
  kind: string,
  amount: number,
  extra: Record<string, any>,
  makeId?: () => string
): Promise<string> {
  const admin: any = createAdminClient();
  for (let i = 0; i < 5; i++) {
    let id = "";
    if (makeId) id = makeId();
    else {
      id = String(Math.floor(1 + Math.random() * 9));
      for (let k = 0; k < 11; k++) id += String(Math.floor(Math.random() * 10));
    }
    const { error } = await admin
      .from("payswitch_tx")
      .insert({ transaction_id: id, reference, kind, amount, ...extra });
    if (!error) return id;
    if (error.code !== "23505") throw new Error("Could not save the PaySwitch payment: " + error.message);
  }
  throw new Error("Could not create a PaySwitch transaction ID.");
}

export async function transactionsFor(reference: string): Promise<any[]> {
  try {
    const admin: any = createAdminClient();
    const { data } = await admin
      .from("payswitch_tx")
      .select("transaction_id, reference, kind, amount, payer, redirect, status, created_at, provider_ref")
      .eq("reference", reference)
      .order("created_at", { ascending: false })
      .limit(5);
    return data || [];
  } catch {
    return [];
  }
}

export async function transactionById(id: string): Promise<any | null> {
  const m = String(id || "").match(/(PSK-|YBK-)?[0-9]{12}/);
  if (!m) return null;
  const admin: any = createAdminClient();
  const { data } = await admin.from("payswitch_tx").select("*").eq("transaction_id", m[0]).maybeSingle();
  return data || null;
}

export async function setTransactionStatus(id: string, status: string, payer?: string) {
  try {
    const admin: any = createAdminClient();
    const row: any = { status, updated_at: new Date().toISOString() };
    if (payer) row.payer = payer;
    await admin.from("payswitch_tx").update(row).eq("transaction_id", id);
  } catch {
    // record keeping only
  }
}

// ---------------------------------------------------------------
// 1) Payment page (website checkout, wallet top-up, own products, USSD packs)
// ---------------------------------------------------------------
export async function payswitchCheckout(p: { reference: string; email: string; amount: string; redirect: string }) {
  const id = await newTransaction(p.reference, "page", Number(p.amount), { redirect: p.redirect });
  const r = await call(checkoutUrl(), "POST", {
    merchant_id: env("PAYSWITCH_MERCHANT_ID"),
    transaction_id: id,
    desc: "Payment " + p.reference,
    amount: tellerAmount(p.amount),
    // PaySwitch adds ?code=..&status=.. to this; our return page ignores the extras
    redirect_url: siteUrl() + "/api/payswitch/return?t=" + id,
    email: p.email,
  });
  const url = r && r.json ? r.json.checkout_url : "";
  if (!url) {
    const why = r ? (r.json && (r.json.reason || r.json.message)) || r.text.slice(0, 200) : "no answer";
    await setTransactionStatus(id, "failed");
    throw new Error("PaySwitch did not give a payment page (" + why + ")");
  }
  return { authorizationUrl: String(url) };
}

// Paystack payment page (same job as payswitchCheckout)
export async function paystackCheckout(p: { reference: string; email: string; amount: string; redirect: string }) {
  const id = await newTransaction(p.reference, "page", Number(p.amount), { redirect: p.redirect }, newPaystackId);
  const r = await paystackInitialize({
    id,
    email: p.email,
    amount: p.amount,
    reference: p.reference,
    // Paystack adds ?trxref=..&reference=.. to this; our return page uses t
    callbackUrl: siteUrl() + "/api/payswitch/return?t=" + id,
  });
  if (!r.ok) {
    await setTransactionStatus(id, "failed");
    throw new Error("Paystack did not give a payment page (" + r.message + ")");
  }
  return { authorizationUrl: r.url };
}

// Yebeck has no payment page of its own, so the customer goes to ours
export async function yebeckCheckout(p: { reference: string; amount: string; redirect: string }) {
  const site = siteUrl();
  if (!site) throw new Error("SITE_URL is not set in Vercel.");
  const id = await newTransaction(p.reference, "page", Number(p.amount), { redirect: p.redirect }, newYebeckId);
  return { authorizationUrl: site + "/pay/yebeck?t=" + id };
}

// ---------------------------------------------------------------
// 2) Direct MoMo prompt (USSD). No OTP step on PaySwitch or Paystack.
// ---------------------------------------------------------------
export type SwitchPrompt = { kind: "sent" } | { kind: "otp" } | { kind: "uncertain" } | { kind: "error"; message: string };

export async function paystackPrompt(p: { payer: string; amount: string; reference: string }): Promise<SwitchPrompt> {
  const id = await newTransaction(p.reference, "prompt", Number(p.amount), { payer: p.payer }, newPaystackId);
  const r = await paystackCharge({ id, payer: p.payer, amount: p.amount, reference: p.reference });
  if (r.kind === "otp") {
    // Waiting for the code the customer will type on USSD
    await setTransactionStatus(id, "otp");
    return r;
  }
  // Keep checking in the background until the customer approves
  void startWatching(id);
  if (r.kind === "error") await setTransactionStatus(id, "failed");
  return r;
}

export async function yebeckPrompt(p: { payer: string; amount: string; reference: string }): Promise<SwitchPrompt> {
  const network = yebeckNetworkFor(p.payer);
  if (!network) return { kind: "error", message: "Network not supported for this number" };
  const id = await newTransaction(p.reference, "prompt", Number(p.amount), { payer: p.payer, status: "pending" }, newYebeckId);
  const r = await yebeckSend({ transaction_id: id, amount: p.amount, reference: p.reference }, p.payer, network);
  if (r.kind === "error") return r;
  void startWatching(id);
  return r.kind === "sent" ? { kind: "sent" } : r;
}

// The customer typed a code for an order. If that order is waiting for a
// Paystack code, send it to Paystack; otherwise return null (not Paystack).
export async function paystackOtpFor(reference: string, otp: string): Promise<SwitchPrompt | null> {
  let row: any = null;
  try {
    const admin: any = createAdminClient();
    const { data } = await admin
      .from("payswitch_tx")
      .select("transaction_id, status")
      .eq("reference", reference)
      .like("transaction_id", "PSK-%")
      .eq("status", "otp")
      .order("created_at", { ascending: false })
      .limit(1);
    row = data && data[0];
  } catch {
    row = null;
  }
  if (!row) return null;
  const id = String(row.transaction_id);
  const r = await paystackSubmitOtp({ id, otp });
  if (r.kind === "otp") return r; // wrong or expired code: still waiting
  await setTransactionStatus(id, r.kind === "error" ? "failed" : "pending");
  if (r.kind !== "error") void startWatching(id);
  return r;
}

export async function payswitchPrompt(p: { payer: string; amount: string; reference: string }): Promise<SwitchPrompt> {
  const rs = rSwitchFor(p.payer);
  if (!rs) return { kind: "error", message: "Network not supported for this number" };
  const id = await newTransaction(p.reference, "prompt", Number(p.amount), { payer: p.payer });
  // Exactly the documented body: local number, GHS, no merchant_id (the login identifies us)
  const r = await call(
    processUrl(),
    "POST",
    {
      transaction_id: id,
      amount: tellerAmount(p.amount),
      desc: "Payment " + p.reference,
      processing_code: "000200",
      "r-switch": rs,
      subscriber_number: String(p.payer),
      currency: "GHS",
      callback_url: siteUrl() + "/api/payswitch/callback",
    },
    30000,
    false
  );
  console.log("PaySwitch prompt reply", {
    ref: p.reference,
    network: rs,
    amount: tellerAmount(p.amount),
    http: r ? r.http : "no answer",
    code: r && r.json ? r.json.code : "",
    reason: r && r.json ? String(r.json.reason || "").slice(0, 120) : "",
    answer: r ? String(r.text || "").slice(0, 400) : "",
    merchantId: merchantIdShape(),
  });

  // Keep checking in the background until the customer approves
  void startWatching(id);

  if (!r) return { kind: "uncertain" };
  const code = r.json ? String(r.json.code || "") : "";
  // 101 = pending (prompt sent, waiting for the customer); 000 = already approved
  if (code === "000" || code === "101" || code === "111" || /sent|pending/i.test(String(r.json && r.json.status))) return { kind: "sent" };
  await setTransactionStatus(id, "failed");
  return { kind: "error", message: (code ? code + " " : "") + String((r.json && r.json.reason) || "Request refused") };
}

// Asks our own callback page to watch this payment for about 50 seconds
async function startWatching(id: string) {
  const base = siteUrl();
  if (!base) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    await fetch(base + "/api/payswitch/callback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction_id: id, watch: true }),
      signal: controller.signal,
    });
  } catch {
    // the watcher keeps running on its own
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------
// 3) Status of one transaction
// ---------------------------------------------------------------
export type SwitchStatus = {
  ok: boolean;
  paid: boolean;
  final: boolean; // true when it can no longer change (paid or failed)
  code: string;
  status: string;
  reason: string;
  amount: string;
  payer: string;
  error?: string;
};

function cedis(v: any): string {
  if (v === undefined || v === null || v === "") return "";
  const s = String(v);
  if (/^[0-9]{12}$/.test(s)) return (Number(s) / 100).toFixed(2);
  return String(Number(s));
}

export async function payswitchStatus(id: string): Promise<SwitchStatus> {
  // Paystack records live in the same table: ask Paystack for those
  if (isPaystackId(id)) return await paystackStatus(id);
  if (isYebeckId(id)) return await yebeckStatusFor(await transactionById(id));
  // Direct prompts live on the gateway; checkout-page payments on the older status address
  const tx = await transactionById(id);
  const isPrompt = !!tx && tx.kind === "prompt";
  const r = isPrompt
    ? await call(promptStatusUrl(id), "GET", undefined, 8000, false)
    : await call(statusUrl(id), "GET", undefined, 8000);
  if (isPrompt) console.log("PaySwitch prompt status", id, r ? r.http : "no answer", r ? String(r.text || "").slice(0, 300) : "");
  if (!r) return { ok: false, paid: false, final: false, code: "", status: "", reason: "", amount: "", payer: "", error: "Could not reach PaySwitch." };
  const j = r.json || {};
  const code = String(j.code || "");
  const status = String(j.status || "").toLowerCase();
  const paid = code === "000" || status === "approved" || status === "successful" || status === "success";
  // "Transaction not found" = customer has not finished paying yet: keep waiting
  // 101 pending (customer hasn't approved yet), 100 declined (final)
  const pending =
    code === "101" || code === "111" || code === "107" || /pending|processing/.test(status) || code === "" || /not\s*found/i.test(String(j.reason || "") + " " + status);
  const d = String(j.subscriber_number || "").replace(/\D/g, "");
  const payer = d.indexOf("233") === 0 && d.length === 12 ? "0" + d.slice(3) : d.length === 10 && d.charAt(0) === "0" ? d : "";
  return {
    ok: !!r.json,
    paid,
    final: paid || (!!r.json && !pending),
    code,
    status,
    reason: String(j.reason || ""),
    amount: cedis(j.amount),
    payer,
    error: r.json ? undefined : "PaySwitch sent an unreadable answer (HTTP " + r.http + ").",
  };
}

// END OF FILE
  
