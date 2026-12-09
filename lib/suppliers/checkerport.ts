// CheckerPort API (results checker vouchers and instant results).
// The key lives only in Vercel: CHECKERPORT_API_KEY.
// CheckerPort sends the MoMo prompt to the customer itself and settles
// the money (minus its cost) to the CheckerPort account.

// CheckerPort only accepts whitelisted IPs on api.checkerport.com, and
// Vercel has no fixed IP. So, as CheckerPort advised, calls go through
// their proxy when CHECKERPORT_PROXY_KEY is set in Vercel:
//   base https://proxy.checkerport.com, headers agent-url + proxy-key.
const DIRECT = "https://api.checkerport.com";
const PROXY = "https://proxy.checkerport.com";

function viaProxy(): boolean {
  return !!process.env.CHECKERPORT_PROXY_KEY;
}

function baseUrl(): string {
  return (process.env.CHECKERPORT_BASE_URL || (viaProxy() ? PROXY : DIRECT)).replace(/\/+$/, "");
}

function headers(key: string): Record<string, string> {
  const h: Record<string, string> = {
    "x-api-key": key,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (viaProxy()) {
    h["agent-url"] = process.env.CHECKERPORT_AGENT_URL || "mayn.checkerport.com";
    h["proxy-key"] = process.env.CHECKERPORT_PROXY_KEY as string;
  }
  return h;
}

export function checkerportRoute(): string {
  return viaProxy() ? "proxy" : "direct";
}

// A refused request gets an HTML page back (e.g. Cloudflare). This pulls
// out the page title, the error number and the Ray ID for CheckerPort support.
function htmlSummary(status: number, text: string): string {
  const title = (text.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "";
  const code = (text.match(/Error code:?\s*(\d{3,4})/i) || text.match(/error-code[^>]*>\s*(\d{3,4})/i) || text.match(/Error\s*(\d{4})/i) || [])[1] || "";
  const ray = (text.match(/Ray ID:?\s*(?:<[^>]+>\s*)*([0-9a-f]{12,20})/i) || [])[1] || "";
  const parts = ["HTTP " + status + " (" + checkerportRoute() + ")"];
  if (/cloudflare/i.test(text)) parts.push("refused by Cloudflare");
  if (title) parts.push("title: " + title.replace(/\s+/g, " ").trim().slice(0, 80));
  if (code) parts.push("error " + code);
  if (ray) parts.push("Ray ID " + ray);
  if (!title && !code) parts.push(text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120));
  return parts.join(" | ");
}

export type CpReply = {
  ok: boolean; // status === "SUCCESS" or "PENDING"
  status: string; // SUCCESS | FAILED | PENDING | NETWORK
  message: string;
  errorCode: string;
  data: any;
};

export function checkerportReady(): boolean {
  return !!process.env.CHECKERPORT_API_KEY;
}

function errorText(json: any): string {
  if (!json) return "";
  const parts: string[] = [];
  if (json.message) parts.push(String(json.message));
  if (Array.isArray(json.errors)) {
    json.errors.forEach((e: any) => {
      if (typeof e === "string") parts.push(e);
      else if (e && (e.message || e.msg)) parts.push(String(e.message || e.msg));
    });
  } else if (json.errors && typeof json.errors === "object") {
    Object.keys(json.errors).forEach((k) => parts.push(k + ": " + String(json.errors[k])));
  }
  return parts.join(" | ");
}

async function call(method: "GET" | "POST", path: string, body?: any): Promise<CpReply> {
  const key = process.env.CHECKERPORT_API_KEY;
  if (!key) {
    return { ok: false, status: "FAILED", message: "CHECKERPORT_API_KEY is not set in Vercel.", errorCode: "NO_KEY", data: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(baseUrl() + path, {
      method,
      headers: headers(key),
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
    if (!json) {
      return { ok: false, status: "FAILED", message: htmlSummary(res.status, text), errorCode: "", data: null };
    }
    // The proxy's reply may not carry status "SUCCESS" exactly, so a 2xx
    // reply counts as success unless it clearly says it failed.
    const raw = String(json.status ?? "").toUpperCase();
    const code = String(json.errorCode || json.error_code || "");
    const failed =
      !res.ok ||
      raw === "FAILED" ||
      raw === "FAIL" ||
      raw === "ERROR" ||
      json.success === false ||
      (!!code && raw !== "SUCCESS" && raw !== "PENDING");
    const status = failed ? raw || "FAILED" : raw === "PENDING" ? "PENDING" : "SUCCESS";
    let snippet = "";
    try {
      snippet = JSON.stringify(json).slice(0, 200);
    } catch {
      snippet = "";
    }
    return {
      ok: !failed,
      status,
      message: errorText(json) || "HTTP " + res.status + " " + snippet,
      errorCode: code,
      data: json.data !== undefined && json.data !== null ? json.data : json,
    };
  } catch {
    // Timed out or dropped: we cannot know if it went through
    return { ok: false, status: "NETWORK", message: "No reply from CheckerPort.", errorCode: "", data: null };
  } finally {
    clearTimeout(timer);
  }
}

// CheckerPort wants 0XXXXXXXXX
export function cpPhone(p: string): string {
  const d = String(p || "").replace(/\D/g, "");
  if (d.length === 12 && d.indexOf("233") === 0) return "0" + d.slice(3);
  if (d.length === 9) return "0" + d;
  return d;
}

export function siteUrl(): string {
  let u = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "";
  if (!/^https:\/\//.test(u)) u = "https://mayn-sales-point-j59b.vercel.app";
  return u.replace(/\/+$/, "");
}

function hookUrl(): string {
  return siteUrl() + "/api/checkerport/webhook";
}

export function cpCreateVoucher(o: { platform: string; phone: string; price: number; reference: string }) {
  return call("POST", "/voucher-sale/create", {
    platform: o.platform,
    qty: 1,
    phoneNumber: cpPhone(o.phone),
    price: Number(o.price.toFixed(2)),
    webhookCallbackUrl: hookUrl(),
    referenceId: o.reference,
  });
}

export function cpCreateResult(o: {
  type: string;
  phone: string;
  price: number;
  reference: string;
  indexNumber: string;
  year?: string;
  dob?: string;
}) {
  const body: any = {
    type: o.type,
    indexNumber: o.indexNumber,
    phoneNumber: cpPhone(o.phone),
    price: Number(o.price.toFixed(2)),
    webhookCallbackUrl: hookUrl(),
    referenceId: o.reference,
  };
  if (o.year) body.year = o.year;
  if (o.dob) body.dob = o.dob;
  return call("POST", "/arc/create", body);
}

export function cpCorrection(o: { reference: string; indexNumber?: string; dob?: string; year?: string }) {
  const body: any = { referenceId: o.reference, webhookCallbackUrl: hookUrl() };
  if (o.indexNumber) body.indexNumber = o.indexNumber;
  if (o.dob) body.dob = o.dob;
  if (o.year) body.year = o.year;
  return call("POST", "/arc/correction", body);
}

export function cpStatus(reference: string) {
  return call("GET", "/status-check/" + encodeURIComponent(reference));
}

// Finds the price inside whatever shape CheckerPort replies with
function findNumber(v: any, depth: number): number | null {
  if (v === null || v === undefined || depth > 4) return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v === "string") {
    const t = v.replace(/[^0-9.]/g, "");
    return t && isFinite(Number(t)) ? Number(t) : null;
  }
  if (Array.isArray(v)) {
    for (const x of v) {
      const n = findNumber(x, depth + 1);
      if (n !== null) return n;
    }
    return null;
  }
  if (typeof v === "object") {
    const keys = Object.keys(v);
    const pref = keys.filter((k) => /price|amount|cost|value|charge/i.test(k) && !/name|currency|type/i.test(k));
    for (const k of pref) {
      const n = findNumber(v[k], depth + 1);
      if (n !== null) return n;
    }
    for (const k of keys) {
      if (typeof v[k] === "object") {
        const n = findNumber(v[k], depth + 1);
        if (n !== null) return n;
      }
    }
  }
  return null;
}

// CheckerPort's own cost for one unit of a service.
// note says what CheckerPort replied when the price cannot be read.
export async function cpServicePrice(serviceName: string): Promise<{ price: number | null; note: string }> {
  const r = await call("GET", "/service-price?serviceName=" + encodeURIComponent(serviceName));
  if (!r.ok) {
    return { price: null, note: (r.errorCode ? r.errorCode + ": " : "") + r.message };
  }
  const n = findNumber(r.data, 0);
  let raw = "";
  try {
    raw = JSON.stringify(r.data);
  } catch {
    raw = String(r.data);
  }
  raw = String(raw).slice(0, 400);
  if (n === null) return { price: null, note: "Could not read price from: " + raw };
  // Shows CheckerPort's full reply until the price field is confirmed
  return { price: n, note: "Full reply: " + raw };
}

// END OF FILE
    
