// XpresPortal API v2: ATishare data orders.
// Docs: base https://api.xpresportal.app/v2, header x-api-key, success = { success: true, data }.
// Orders are placed through /orders/bulk with OUR order number as the reference,
// so if a send is ever repeated, XpresPortal returns the same order instead of billing twice.

const BASE = "https://api.xpresportal.app/v2";

type Call =
  | { kind: "nokey"; message: string }
  | { kind: "network"; message: string }
  | { kind: "http"; httpStatus: number; json: any };

async function call(method: "GET" | "POST", path: string, body?: any): Promise<Call> {
  const key = process.env.XPRES_API_KEY || "";
  if (!key) return { kind: "nokey", message: "XPRES_API_KEY is not set on the server." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { "x-api-key": key, "Content-Type": "application/json" },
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
    const msg = e && e.name === "AbortError" ? "XpresPortal took too long to answer." : "Could not reach XpresPortal.";
    return { kind: "network", message: msg };
  } finally {
    clearTimeout(timer);
  }
}

function errText(r: Call): string {
  if (r.kind !== "http") return r.message;
  const e = r.json && r.json.error;
  const m = e && (e.message || e.code);
  return String(m || "XpresPortal answered HTTP " + r.httpStatus + ".");
}

// ---- which XpresPortal offer is ATishare ----

let offerCache: { slug: string; at: number } | null = null;

// Uses XPRES_AT_OFFER if set; otherwise finds the AT offer in the catalog
// (one whose name or slug mentions "ishare", or the only AT data offer).
export async function atOfferSlug(): Promise<{ ok: true; slug: string } | { ok: false; message: string }> {
  const fixed = String(process.env.XPRES_AT_OFFER || "").trim();
  if (fixed) return { ok: true, slug: fixed };
  if (offerCache && Date.now() - offerCache.at < 10 * 60 * 1000) return { ok: true, slug: offerCache.slug };

  const r = await call("GET", "/catalog?network=at");
  if (r.kind !== "http" || !r.json || r.json.success !== true) {
    return { ok: false, message: "Could not read the XpresPortal catalog: " + errText(r) };
  }
  const offers: any[] = (r.json.data && r.json.data.offers) || [];
  const atData = offers.filter((o) => String(o.kind || "data") === "data");
  const named = atData.filter((o) => /ishare/i.test(String(o.name || "") + " " + String(o.slug || "") + " " + String(o.offerSlug || "")));
  const pick = named.length === 1 ? named[0] : atData.length === 1 ? atData[0] : null;
  if (!pick) {
    const list = atData.map((o) => String(o.offerSlug || o.slug)).join(", ");
    return { ok: false, message: "Several AT offers found (" + (list || "none") + "). Set XPRES_AT_OFFER in Vercel." };
  }
  const slug = String(pick.offerSlug || pick.slug || pick.id);
  offerCache = { slug, at: Date.now() };
  return { ok: true, slug };
}

// ---- API calls ----

// outcome: "sent" (accepted and paid from the XpresPortal wallet),
// "rejected" (clearly NOT placed), "unknown" (cannot tell: never auto-retry)
export async function xpresPlaceOrder(p: { phone: string; size: number; reference: string }) {
  const offer = await atOfferSlug();
  if (!offer.ok) return { outcome: "rejected", message: offer.message };

  const r = await call("POST", "/orders/bulk", {
    reference: p.reference,
    offerSlug: offer.slug,
    items: [{ msisdn: p.phone, data: p.size + "GB" }],
  });
  if (r.kind === "nokey") return { outcome: "rejected", message: r.message };
  if (r.kind === "network") return { outcome: "unknown", message: r.message };

  const j = r.json;
  if (j && j.success === true && j.data) {
    const d = j.data;
    const line = Array.isArray(d.orders) && d.orders[0] ? d.orders[0] : null;
    if (line && line.publicId) {
      return {
        outcome: "sent",
        id: String(line.publicId),
        status: String(line.status || "pending"),
        message: d.idempotent ? "Already placed earlier (same reference)." : "Order placed",
      };
    }
    const why =
      (Array.isArray(d.skipped) && d.skipped[0] && d.skipped[0].reason) ||
      (Array.isArray(d.rejected) && d.rejected[0] && d.rejected[0].reason) ||
      "";
    if (why) return { outcome: "rejected", message: "XpresPortal: " + String(why) };
    return { outcome: "unknown", message: "XpresPortal accepted the request but returned no order line." };
  }
  if (r.httpStatus >= 400 && r.httpStatus < 500) return { outcome: "rejected", message: errText(r) };
  return { outcome: "unknown", message: errText(r) };
}

// identifier: the line publicId (ORD_...) or our order number (the reference)
export async function xpresGetOrder(identifier: string) {
  const r = await call("GET", "/orders/" + encodeURIComponent(identifier));
  if (r.kind !== "http") return { ok: false, message: r.message };
  const j = r.json;
  if (j && j.success === true && j.data) {
    const d = j.data;
    const status = d.status || (d.group && d.group.status) || "";
    return { ok: true, status: String(status) };
  }
  return { ok: false, message: errText(r) };
}

export async function xpresBalance() {
  const r = await call("GET", "/wallet");
  if (r.kind !== "http") return { ok: false, message: r.message };
  const j = r.json;
  if (j && j.success === true && j.data) {
    return { ok: true, cedis: Number(j.data.available ?? j.data.balance ?? 0) };
  }
  return { ok: false, message: errText(r) };
}

export function mapXpresStatus(s: any): "completed" | "failed" | "pending" {
  const u = String(s || "").toLowerCase();
  if (["processed", "completed", "delivered", "success", "successful"].includes(u)) return "completed";
  if (["failed", "cancelled", "canceled", "refunded", "rejected"].includes(u)) return "failed";
  return "pending";
}

// END OF FILE
