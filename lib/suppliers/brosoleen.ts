// Brosoleen API v1: Telecel data orders.
// Docs: documenter.getpostman.com/view/9357868/2sB34eKi5E, header x-api-key, max 60 calls a minute.
// The docs do not say which network id is Telecel, or show what most answers look like, so:
//  - the network id is chosen by the admin from Brosoleen's own list (never guessed), and
//  - a status is only believed when it is on the transaction itself. The outer "status" / "success"
//    only says that the question was answered, NOT that the data was delivered.

const BASE = "https://agent.brosoleen.com/api/v1";

// Errors that mean the connection was never opened, so nothing reached Brosoleen
const NO_CONNECT = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"];

type Call =
  | { kind: "nokey" | "network" | "unreachable"; message: string }
  | { kind: "http"; httpStatus: number; json: any };

async function call(method: "GET" | "POST", path: string, body?: any): Promise<Call> {
  const key = String(process.env.BROSOLEEN_API_KEY || "").trim();
  if (!key) return { kind: "nokey", message: "BROSOLEEN_API_KEY is not set in Vercel." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { "x-api-key": key, Accept: "application/json", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { kind: "http", httpStatus: res.status, json };
  } catch (e: any) {
    if (e && e.name === "AbortError") return { kind: "network", message: "Brosoleen took too long to answer." };
    const code = String((e && e.cause && (e.cause.code || e.cause.errno)) || (e && e.code) || "");
    if (NO_CONNECT.includes(code)) {
      return { kind: "unreachable", message: "Brosoleen unreachable (could not connect, " + code + "). Not sent." };
    }
    return { kind: "network", message: "Could not reach Brosoleen." };
  } finally {
    clearTimeout(timer);
  }
}

function errText(r: Call): string {
  if (r.kind !== "http") return r.message;
  const j = r.json || {};
  const first = j.errors && typeof j.errors === "object" ? Object.values(j.errors).flat()[0] : "";
  const m = first || j.message || (typeof j.error === "string" ? j.error : j.error && j.error.message);
  return String(m || "Brosoleen answered HTTP " + r.httpStatus + ".").slice(0, 300);
}

function saysNo(j: any): boolean {
  return !!j && (j.success === false || j.status === false || /^(error|fail(ed)?|false)$/i.test(String(j.status ?? "")));
}

// ---- settings (saved on the admin Supplier orders page) ----

export type TelecelSettings = { on: boolean; networkId: number; gbUnit: number };

export async function telecelSettings(admin: any): Promise<TelecelSettings> {
  const { data } = await admin
    .from("msp_settings")
    .select("key, value")
    .in("key", ["telecel_auto", "telecel_network_id", "telecel_gb_unit"]);
  const get = (k: string) => String(((data || []).find((r: any) => r.key === k) || {}).value || "");
  const networkId = Number(get("telecel_network_id")) || 0;
  const unit = Number(get("telecel_gb_unit"));
  const gbUnit = unit === 1000 || unit === 1024 ? unit : 0;
  return { on: get("telecel_auto") === "on" && networkId > 0 && gbUnit > 0, networkId, gbUnit };
}

// ---- API calls ----

// outcome: "sent" (accepted), "rejected" (clearly NOT placed), "unknown" (cannot tell: never auto-retry)
export async function brosoleenPlaceOrder(p: { phone: string; sizeGb: number; networkId: number; gbUnit: number; reference: string }) {
  const r = await call("POST", "/buy-other-package", {
    recipient_msisdn: p.phone,
    network_id: p.networkId,
    shared_bundle: Math.round(p.sizeGb * p.gbUnit),
    trx_ref: p.reference,
  });
  // "network": it may have arrived, so nobody can tell. No key / no connection: certainly not sent.
  if (r.kind !== "http") return { outcome: r.kind === "network" ? "unknown" : "rejected", message: r.message };

  const j: any = r.json;
  const id = j && (j.transaction_code || j.transaction_id || (j.data && (j.data.transaction_code || j.data.transaction_id)));
  if (r.httpStatus < 300 && j && !saysNo(j) && id) {
    return { outcome: "sent", id: String(id), status: "PENDING", message: String(j.message || "Order placed") };
  }
  console.log("brosoleen order not accepted", p.reference, r.httpStatus, JSON.stringify(j).slice(0, 500));
  if (r.httpStatus < 500 && (r.httpStatus >= 400 || saysNo(j))) return { outcome: "rejected", message: errText(r) };
  return { outcome: "unknown", message: "Unclear answer: " + errText(r) };
}

// The transaction inside an answer, whatever it is wrapped in. Never the outer envelope.
function transactionIn(j: any, id: string): any {
  if (!j || typeof j !== "object") return null;
  for (const k of ["data", "transaction", "order", "result"]) {
    let v = j[k];
    if (v && !Array.isArray(v) && typeof v === "object") v = v.transaction || v.order || v.data || v;
    if (Array.isArray(v)) v = v.find((x: any) => JSON.stringify(x || "").includes(id)) || null;
    if (v && typeof v === "object") return v;
  }
  return null;
}

export async function brosoleenGetOrder(id: string) {
  const r = await call("POST", "/fetch-other-network-transaction", { transaction_id: id });
  if (r.kind !== "http") return { ok: false, message: r.message };
  const t = transactionIn(r.json, id);
  let status = "";
  // Seen in real use: the transaction is the answer itself, and each order_items entry has the delivery status
  const own = r.json && String(r.json.transaction_code || "") === id ? r.json : t;
  const items: string[] = (own && Array.isArray(own.order_items) ? own.order_items : []).map((x: any) => String((x && x.status) || "").trim()).filter(Boolean);
  if (r.httpStatus < 300 && items.length) {
    status = items.find((x) => mapBrosoleenStatus(x) === "failed") || items.find((x) => mapBrosoleenStatus(x) === "pending") || items[0];
  } else if (r.httpStatus < 300 && t) {
    for (const k of ["order_status", "delivery_status", "transaction_status", "status"]) {
      if (typeof t[k] === "string" && t[k].trim()) {
        status = t[k].trim();
        break;
      }
    }
  }
  if (!status) {
    // Kept in the logs so the real answer can be read when something new appears
    console.log("brosoleen status unclear", id, r.httpStatus, JSON.stringify(r.json).slice(0, 800));
    return { ok: false, message: "Brosoleen gave no clear delivery status. " + errText(r) };
  }
  return { ok: true, status };
}

export function mapBrosoleenStatus(s: any): "completed" | "failed" | "pending" {
  const u = String(s || "").trim().toLowerCase();
  if (["completed", "complete", "delivered", "success", "successful"].includes(u)) return "completed";
  if (["failed", "fail", "cancelled", "canceled", "rejected", "refunded", "reversed"].includes(u)) return "failed";
  return "pending";
}

export async function brosoleenBalance() {
  const r = await call("GET", "/check-console-balance");
  if (r.kind !== "http") return { ok: false, message: r.message };
  const j = r.json;
  const box = (j && typeof j.data === "object" && j.data) || {};
  const v = (j && j.userConsoleWalletBalance) ?? box.userConsoleWalletBalance;
  // Seen in real use: a successful answer with null when the wallet shows no money. Counted as zero, so nothing is bought.
  if (r.httpStatus < 300 && j && j.userConsoleWalletBalance === null && /success/i.test(String(j.status || ""))) return { ok: true, cedis: 0 };
  // The amount can come as 1234.5, "1,234.50" or "GHS 1,234.50"
  const m = (typeof v === "number" || typeof v === "string") ? String(v).trim().match(/^(?:GHS|GH\S|\u20B5)?\s*(-?[\d,]+(?:\.\d+)?)$/i) : null;
  const cedis = m ? Number(m[1].replace(/,/g, "")) : NaN;
  if (r.httpStatus >= 300 || !Number.isFinite(cedis)) {
    console.log("brosoleen balance unclear", r.httpStatus, JSON.stringify(j).slice(0, 300));
    return { ok: false, message: "The balance in Brosoleen's answer could not be read. " + errText(r) };
  }
  return { ok: true, cedis };
}

// Every { id, name } found in the networks answer
function networksIn(v: any, out: { id: number; name: string }[] = []): { id: number; name: string }[] {
  if (Array.isArray(v)) v.forEach((x) => networksIn(x, out));
  else if (v && typeof v === "object") {
    const id = Number(v.id ?? v.network_id);
    const name = v.name ?? v.network_name ?? v.network ?? v.title;
    if (id > 0 && typeof name === "string" && !out.some((n) => n.id === id)) out.push({ id, name });
    else Object.values(v).forEach((x) => networksIn(x, out));
  }
  return out;
}

// Read-only: asks for the networks and packages. Buys nothing.
export async function brosoleenCatalog() {
  const [n, p] = await Promise.all([call("GET", "/fetch-networks"), call("GET", "/fetch-data-packages")]);
  if (n.kind !== "http") return { ok: false, message: n.message, networks: [], raw: null };
  const raw = { networks: n.json, packages: p.kind === "http" ? p.json : p.message };
  const networks = n.httpStatus < 300 ? networksIn(n.json) : [];
  if (!networks.length) return { ok: false, message: "No networks in the answer: " + errText(n), networks, raw };
  return { ok: true, message: "", networks, raw };
}

// END OF FILE
