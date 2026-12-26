// Yebeck payment provider (talks to Yebeck only; no database here).
// Collections only: customers paying us. Nothing here can send money out.
//
// Vercel settings (never put these in code or chat):
//   YEBECK_SECRET_KEY       ybk_live_... for real money, ybk_test_... for testing
//   YEBECK_WEBHOOK_SECRET   signing secret from Yebeck: Settings > Webhook endpoint
//
// IMPORTANT: with a test key Yebeck answers "successful" to every payment without
// taking any money. So a test key can never be switched on for customers, and a
// payment is never treated as paid while a test key is in use.
import crypto from "crypto";

const BASE = "https://api.yebeck.com/api/v1";

function env(name: string): string {
  return String(process.env[name] || "").trim().replace(/^["']|["']$/g, "").trim();
}

export function yebeckMode(): "live" | "test" | "" {
  const k = env("YEBECK_SECRET_KEY");
  if (k.indexOf("ybk_live_") === 0 && k.length > 15) return "live";
  if (k.indexOf("ybk_test_") === 0 && k.length > 15) return "test";
  return "";
}

// Only a live key may take customer payments
export function yebeckReady(): boolean {
  return yebeckMode() === "live";
}

export function yebeckWebhookReady(): boolean {
  return env("YEBECK_WEBHOOK_SECRET").length > 7;
}

export function isYebeckId(id: string): boolean {
  return /^YBK-[0-9]{12}$/.test(String(id || ""));
}

export function newYebeckId(): string {
  let id = String(crypto.randomInt(1, 10));
  for (let k = 0; k < 11; k++) id += String(crypto.randomInt(0, 10));
  return "YBK-" + id;
}

export type YebeckNetwork = "mtn" | "telecel" | "at";

export function yebeckNetworkFor(local: string): YebeckNetwork | null {
  const p = String(local || "").slice(0, 3);
  if (["024", "025", "053", "054", "055", "059"].indexOf(p) !== -1) return "mtn";
  if (["020", "050"].indexOf(p) !== -1) return "telecel";
  if (["026", "027", "056", "057"].indexOf(p) !== -1) return "at";
  return null;
}

async function call(path: string, method: "GET" | "POST", body?: any, ms = 15000, idempotencyKey?: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const headers: Record<string, string> = {
      Authorization: "Bearer " + env("YEBECK_SECRET_KEY"),
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const res = await fetch(BASE + path, {
      method,
      headers,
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
    return { http: res.status, json };
  } catch {
    return null; // timed out or no connection
  } finally {
    clearTimeout(timer);
  }
}

// The transaction inside an answer or a webhook, wherever it is wrapped
export function yebeckRecord(j: any): any {
  if (!j || typeof j !== "object") return {};
  for (const c of [j.data && j.data.transaction, j.data && j.data.collection, j.data, j.transaction, j.collection, j]) {
    if (c && typeof c === "object" && !Array.isArray(c) && c.reference) return c;
  }
  return j.data && typeof j.data === "object" ? j.data : {};
}

function messageOf(r: { http: number; json: any } | null): string {
  if (!r) return "no answer";
  const j = r.json || {};
  let m = String(j.message || "");
  if (j.errors && typeof j.errors === "object") {
    const first: any = Object.values(j.errors)[0];
    const t = Array.isArray(first) ? first[0] : first;
    if (t) m += (m ? " " : "") + String(t);
  }
  return (m || "HTTP " + r.http).slice(0, 200);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type YebeckCollect =
  | { kind: "sent"; ref: string }
  | { kind: "uncertain" }
  | { kind: "error"; message: string };

// Sends the MoMo prompt. "id" is our own ID and also the Idempotency-Key, so asking
// twice with the same id can never charge the customer twice.
export async function yebeckCollect(p: {
  id: string;
  payer: string;
  network: YebeckNetwork;
  amount: number | string;
  reference: string;
  tries?: number;
}): Promise<YebeckCollect> {
  if (!yebeckReady()) return { kind: "error", message: "Yebeck live key is not set" };
  const body = {
    amount: Math.round(Number(p.amount) * 100) / 100,
    network: p.network,
    customer_msisdn: p.payer,
    narration: "Payment " + p.reference,
  };
  const tries = p.tries || 2;
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) await wait(2000);
    const r = await call("/collections", "POST", body, 12000, p.id);
    const rec = yebeckRecord(r && r.json);
    console.log("Yebeck prompt reply", {
      ref: p.reference,
      id: p.id,
      network: p.network,
      attempt,
      http: r ? r.http : "no answer",
      status: String(rec.status || ""),
      yebeckRef: String(rec.reference || ""),
      message: messageOf(r),
    });
    if (r && r.http >= 200 && r.http < 300 && r.json && r.json.success !== false) {
      // Even "failed" is kept with its reference; the status check settles it
      if (rec.reference) return { kind: "sent", ref: String(rec.reference) };
      return { kind: "uncertain" };
    }
    // 4xx (not 408/409/429) = refused, nothing was created
    if (r && r.http >= 400 && r.http < 500 && [408, 409, 429].indexOf(r.http) === -1) {
      return { kind: "error", message: messageOf(r) };
    }
    // No answer, still being processed (409) or server trouble: ask again with the same key
  }
  return { kind: "uncertain" };
}

function localNumber(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.indexOf("233") === 0 && d.length === 12) return "0" + d.slice(3);
  if (d.length === 10 && d.charAt(0) === "0") return d;
  return "";
}

// Status by Yebeck's own reference (same shape as PaySwitch's)
export async function yebeckStatus(ref: string) {
  const none = { ok: false, paid: false, final: false, code: "", status: "", reason: "", amount: "", payer: "" };
  const mode = yebeckMode();
  if (!mode) return { ...none, error: "Yebeck key is not set." };
  if (mode === "test") return { ...none, error: "Yebeck test key in use: payments are not confirmed." };
  const r = await call("/collections/" + encodeURIComponent(ref), "GET", undefined, 8000);
  if (!r) return { ...none, error: "Could not reach Yebeck." };
  const rec = yebeckRecord(r.json);
  const status = String(rec.status || "").toLowerCase();
  console.log("Yebeck status reply", { ref, http: r.http, status, amount: rec.amount, fee: rec.fee ?? rec.charge ?? rec.charges, message: messageOf(r), reason: String(rec.failure_reason || rec.reason || "").slice(0, 120) });
  if (r.http < 200 || r.http >= 300 || !r.json || r.json.success === false || !status) {
    return { ...none, code: String(r.http), error: "Yebeck: " + messageOf(r) };
  }
  // The answer must be about the payment we asked for
  if (rec.reference && String(rec.reference) !== ref) return { ...none, error: "Yebeck answered about another payment." };
  const paid = status === "successful";
  const failed = status === "failed" || status === "reversed";
  const amt = rec.amount;
  return {
    ok: true,
    paid,
    final: paid || failed,
    code: status,
    status,
    reason: String(rec.failure_reason || rec.reason || ""),
    amount: amt !== undefined && amt !== null && amt !== "" && Number.isFinite(Number(amt)) ? Number(amt).toFixed(2) : "",
    payer: localNumber(rec.customer_msisdn || rec.msisdn),
    error: undefined as string | undefined,
  };
}

// X-Yebeck-Signature: "t=...,v1=..." where v1 = HMAC-SHA256(t + "." + raw body)
export function yebeckSignatureOk(rawBody: string, header: string | null, nowMs = Date.now()): boolean {
  if (!header || !yebeckWebhookReady()) return false;
  const t = (header.match(/(?:^|[,;\s])t=([0-9]+)/) || [])[1];
  const v1 = (header.match(/(?:^|[,;\s])v1=([0-9a-fA-F]{64})/) || [])[1];
  if (!t || !v1) return false;
  const sent = Number(t) > 1e12 ? Number(t) : Number(t) * 1000;
  if (Math.abs(nowMs - sent) > 5 * 60 * 1000) return false;
  const want = crypto.createHmac("sha256", env("YEBECK_WEBHOOK_SECRET")).update(t + "." + rawBody).digest("hex");
  const a = Buffer.from(want);
  const b = Buffer.from(v1.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Is the key accepted? (reads the balance, changes nothing)
export async function yebeckKeyTest(): Promise<{ ok: boolean; text: string }> {
  const mode = yebeckMode();
  if (!mode) return { ok: false, text: "YEBECK_SECRET_KEY is missing, or does not start with ybk_live_ or ybk_test_." };
  const r = await call("/account-balance", "GET", undefined, 8000);
  if (!r) return { ok: false, text: "Could not reach Yebeck." };
  if (r.http >= 200 && r.http < 300 && r.json && r.json.success !== false) {
    const d = r.json.data || {};
    const bal = Number.isFinite(Number(d.available)) ? " Available balance: GHS " + Number(d.available).toFixed(2) + "." : "";
    const note = mode === "test" ? " This is a TEST key, so it cannot be switched on for customers." : "";
    return { ok: true, text: "Key accepted (" + mode + ")." + bal + note };
  }
  return { ok: false, text: "Yebeck refused the key: " + messageOf(r) };
}

// END OF FILE
