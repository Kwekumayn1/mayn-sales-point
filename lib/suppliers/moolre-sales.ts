// Moolre Sales API: airtime and data bundles, paid from our Moolre wallet.
// Docs: https://docs.moolre.com/guides/sales
// Vercel settings (never in code or chat):
//   MOOLRE_PRIVATE_KEY    the private API key of the paying wallet
//   MOOLRE_API_USER       the Moolre username (already there)
//   MOOLRE_SALES_ACCOUNT  the wallet linked to "Sell on Our Platform"
//                         (optional: MOOLRE_ACCOUNT_NUMBER is used when it is missing)
const BASE = "https://api.moolre.com/open/sales/";

const secret = () => String(process.env.MOOLRE_PRIVATE_KEY || "").trim();
const wallet = () => String(process.env.MOOLRE_SALES_ACCOUNT || process.env.MOOLRE_ACCOUNT_NUMBER || "").trim();

// What is still missing in Vercel ("" = ready). A sandbox key never delivers anything, so it does not count.
export function moolreSalesMissing(): string {
  if (!secret()) return "MOOLRE_PRIVATE_KEY is not set in Vercel.";
  if (/^sbx_/i.test(secret())) return "MOOLRE_PRIVATE_KEY is a sandbox (test) key. Use the live private key.";
  if (!process.env.MOOLRE_API_USER) return "MOOLRE_API_USER is not set in Vercel.";
  if (!wallet()) return "MOOLRE_SALES_ACCOUNT is not set in Vercel.";
  return "";
}

type Reply =
  | { kind: "json"; code: string; ok: boolean; message: string; data: any }
  | { kind: "noconnect"; message: string }
  | { kind: "unclear"; message: string };

async function call(path: string, body: Record<string, any>, ms = 20000): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(BASE + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-USER": String(process.env.MOOLRE_API_USER || ""),
        "X-API-KEY": secret(),
      },
      body: JSON.stringify({ accountnumber: wallet(), ...body }),
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let j: any = null;
    try {
      j = JSON.parse(text);
    } catch {
      j = null;
    }
    if (!j || typeof j !== "object") return { kind: "unclear", message: "Moolre answered HTTP " + res.status + "." };
    const msg = Array.isArray(j.message) ? j.message.join(" ") : String(j.message || "");
    return { kind: "json", code: String(j.code || "").toUpperCase(), ok: String(j.status) === "1", message: msg, data: j.data };
  } catch (e: any) {
    const why = String((e && e.cause && e.cause.code) || "");
    // The connection never opened, so Moolre never got the request
    if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"].indexOf(why) !== -1) {
      return { kind: "noconnect", message: "Moolre unreachable (could not connect, " + why + "). Not sent." };
    }
    return { kind: "unclear", message: e && e.name === "AbortError" ? "Moolre took too long to answer." : "Moolre's answer was lost." };
  } finally {
    clearTimeout(timer);
  }
}

// Answers that clearly mean "nothing was sold". ASL06 (unknown) and ASL08 (reference already
// used) are NOT here: a sale may exist, so those are never sent again blindly.
const REFUSED = ["ASL00", "ASL01", "ASL02", "ASL03", "ASL04", "ASL05", "ASL09", "ASL10", "ASL12", "ASL13", "ASL14", "ASL15"];
const LOW_FUNDS = /insufficient|not enough|low balance/i;

type Placed =
  | { outcome: "sent"; id: string; status: string }
  | { outcome: "rejected"; message: string }
  | { outcome: "unknown"; message: string };

async function sell(path: "airtime" | "data", fields: Record<string, any>, extRef: string): Promise<Placed> {
  const missing = moolreSalesMissing();
  if (missing) return { outcome: "rejected", message: "Moolre: " + missing };
  const r = await call(path, { type: 1, currency: "GHS", externalref: extRef, ...fields });
  console.log("moolre sale", path, extRef, r.kind, r.kind === "json" ? r.code + " " + r.message.slice(0, 200) : r.message);
  if (r.kind === "noconnect") return { outcome: "rejected", message: r.message };
  if (r.kind === "json") {
    if (r.code === "ASL11") return { outcome: "sent", id: extRef, status: "PENDING" };
    if (REFUSED.indexOf(r.code) !== -1 || (!r.ok && r.code !== "ASL06" && r.code !== "ASL08" && LOW_FUNDS.test(r.message))) {
      return { outcome: "rejected", message: "Moolre: " + (r.message || r.code) };
    }
  }
  // Not clear: ask Moolre about this same reference before giving up
  await new Promise((ok) => setTimeout(ok, 2500));
  const s = await moolreSaleStatus(extRef);
  if (s.ok && s.tx !== 3) return { outcome: "sent", id: extRef, status: s.status };
  // Moolre said no, with a reason, and has no sale under this reference: nothing was sold
  if (s.ok && s.tx === 3 && r.kind === "json" && !r.ok && r.code !== "ASL06" && r.code !== "ASL08") {
    return { outcome: "rejected", message: "Moolre: " + (r.message || r.code) };
  }
  return { outcome: "unknown", message: r.kind === "json" ? "Moolre: " + (r.message || r.code) : r.message };
}

export function moolreBuyAirtime(p: { phone: string; amount: number; network: string; extRef: string }): Promise<Placed> {
  return sell(
    "airtime",
    { channel: p.network.toUpperCase(), receiver: p.phone, amount: Number(p.amount).toFixed(2), reference: "Airtime " + p.extRef },
    p.extRef
  );
}

export function moolreBuyData(p: { phone: string; bundle: string; network: string; extRef: string }): Promise<Placed> {
  return sell(
    "data",
    { channel: p.network.toUpperCase(), receiver: p.phone, bundle: p.bundle, reference: "Data " + p.extRef },
    p.extRef
  );
}

// tx: 0 pending, 1 sent, 2 failed and refunded, 3 not found
export async function moolreSaleStatus(
  extRef: string
): Promise<{ ok: true; tx: number; status: string } | { ok: false; message: string }> {
  const missing = moolreSalesMissing();
  if (missing) return { ok: false, message: missing };
  const r = await call("status", { type: 1, idtype: 1, id: extRef }, 10000);
  if (r.kind !== "json") return { ok: false, message: r.message };
  const d = r.data && typeof r.data === "object" && !Array.isArray(r.data) ? r.data : {};
  let tx = d.txstatus === undefined || d.txstatus === null || d.txstatus === "" ? -1 : Number(d.txstatus);
  if (tx === -1) tx = r.code === "ASS04" ? 3 : -1;
  if ([0, 1, 2, 3].indexOf(tx) === -1) return { ok: false, message: r.message || "Moolre gave no clear status (" + r.code + ")." };
  // "charged" and "discount" show what really left the wallet
  console.log("moolre sale status", extRef, tx, "amount", d.amount, "discount", d.discount, "charged", d.charged, "refund", d.refundid || "");
  return { ok: true, tx, status: ["PENDING", "SUCCESS", "FAILED", "NOT FOUND"][tx] };
}

export function mapMoolreSale(tx: number): "completed" | "failed" | "pending" {
  return tx === 1 ? "completed" : tx === 2 ? "failed" : "pending";
}

export type MoolreBundle = { bundle: string; network: string; price: number; data: string; mb: number; validity: string; category: string };

// Lists the bundles Moolre sells (read only: nothing is bought). Also used as the key test.
export async function moolreBundles(): Promise<{ ok: true; bundles: MoolreBundle[] } | { ok: false; message: string }> {
  const missing = moolreSalesMissing();
  if (missing) return { ok: false, message: missing };
  const r = await call("bundles", {}, 15000);
  if (r.kind !== "json") return { ok: false, message: r.message };
  if (!r.ok || !r.data || typeof r.data !== "object") {
    console.log("moolre bundles refused", r.code, r.message);
    return { ok: false, message: (r.message || "Moolre refused the request.") + (r.code ? " (" + r.code + ")" : "") };
  }
  const bundles: MoolreBundle[] = [];
  for (const net of ["mtn", "telecel", "at"]) {
    for (const b of Array.isArray(r.data[net]) ? r.data[net] : []) {
      if (!b || !b.bundle) continue;
      bundles.push({
        bundle: String(b.bundle),
        network: net,
        price: Number(b.price) || 0,
        data: String(b.data || ""),
        mb: Number(b.data_mb) || 0,
        validity: String(b.validity || ""),
        category: String(b.category || ""),
      });
    }
  }
  return { ok: true, bundles };
}

// Saves Moolre's current price on every linked package. A bundle Moolre no longer sells gets no price,
// so instant_apply() switches that package off. Returns true when something changed.
export async function refreshMoolrePrices(admin: any, list: MoolreBundle[]): Promise<boolean> {
  if (!list.some((b) => b.network === "mtn" && b.price > 0)) return false; // an empty list is a fault, not news
  const { data } = await admin
    .from("muviin_bundles")
    .select("variant_id, network, moolre_bundle, moolre_price")
    .not("moolre_bundle", "is", null);
  let changed = false;
  for (const p of (data || []) as any[]) {
    const b = list.find((x) => x.bundle === p.moolre_bundle && x.network === networkKey(p.network));
    const price = b && b.price > 0 ? b.price : null;
    if ((p.moolre_price === null ? null : Number(p.moolre_price)) === price) continue;
    await admin.from("muviin_bundles").update({ moolre_price: price }).eq("variant_id", p.variant_id);
    changed = true;
  }
  return changed;
}

// "8.48GB" -> 8683.5, "406.89MB" -> 406.89
export function sizeMb(name: any): number {
  const m = String(name || "").match(/(\d+(?:\.\d+)?)\s*(g|m)i?b/i);
  return m ? Number(m[1]) * (m[2].toLowerCase() === "g" ? 1024 : 1) : 0;
}

export function networkKey(name: any): string {
  const n = String(name || "").toLowerCase();
  return n.includes("mtn") ? "mtn" : /telecel|vodafone/.test(n) ? "telecel" : /airtel|tigo|\bat\b/.test(n) ? "at" : "";
}

// Package type for the USSD type menu. Only words the USSD gateway already accepts are used;
// anything else is "Data" (shown as Normal).
export function bundleType(b: MoolreBundle): string {
  const m = (b.category + " " + b.bundle).match(/video|social|midnight|kokrokoo/i);
  return m ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : "Data";
}

// "1.5 GB", 30 days -> "1.5GiB 30 days Data" (GB is written GiB, like the other Instant Data packages)
export function bundleName(b: MoolreBundle): string {
  const size = b.data.replace(/(\d+)\.(\d*?)0+(?=\s*[gm]i?b)/i, (_m, a, c) => a + (c ? "." + c : "")).replace(/\s+/g, "").replace(/gb$/i, "GiB");
  const days = /no|none|never/i.test(b.validity) ? "" : b.validity.trim().toLowerCase().slice(0, 9);
  return [size, days, bundleType(b)].filter(Boolean).join(" ");
}

// The one Moolre bundle that is clearly the same package: same network, same price, same size
// (within 1.5%). Two equally good candidates = no guess, the admin chooses.
export function matchBundle(pkg: { network: any; bundle: any; cost: any; bundle_type?: any }, list: MoolreBundle[]): MoolreBundle | null {
  const net = networkKey(pkg.network);
  const mb = sizeMb(pkg.bundle);
  if (!net || !mb) return null;
  let hits = list.filter(
    (b) => b.network === net && Math.abs(b.price - Number(pkg.cost)) < 0.011 && b.mb > 0 && Math.abs(b.mb - mb) / mb <= 0.015
  );
  if (hits.length > 1) {
    const t = String(pkg.bundle_type || "").toLowerCase();
    const same = hits.filter((b) => t && (b.category + " " + b.bundle).toLowerCase().includes(t));
    hits = same.length ? same : hits;
  }
  return hits.length === 1 ? hits[0] : null;
}

// END OF FILE
