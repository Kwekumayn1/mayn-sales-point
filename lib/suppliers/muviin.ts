// Muviin Airtime & Data API: the "Instant Data" products.
// Docs: POST https://core.muviin.co/src/api/v1/ with header
// "Authorization: Bearer <key>" and a JSON body { func, prod: "airtime", ... }.
// Answer: { status: 1, error: "null", data } on success,
//         { status: 0, error: { message, code }, data: "null" } on error.
// Vercel setting: MUVIIN_DATA_API_KEY (never in code or chat).

const BASE = process.env.MUVIIN_DATA_API_URL || "https://core.muviin.co/src/api/v1/";

type Call =
  | { kind: "nokey"; message: string }
  | { kind: "network"; message: string }
  | { kind: "ok"; data: any }
  | { kind: "error"; message: string; httpStatus: number };

async function call(body: Record<string, any>, ms = 15000): Promise<Call> {
  const key = process.env.MUVIIN_DATA_API_KEY || "";
  if (!key) return { kind: "nokey", message: "MUVIIN_DATA_API_KEY is not set in Vercel." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(BASE, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ prod: "airtime", ...body }),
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
    if (json && Number(json.status) === 1) return { kind: "ok", data: json.data };
    const e = json && json.error;
    const msg =
      e && typeof e === "object" && e.message
        ? String(e.message)
        : json
        ? "Muviin refused the request."
        : "Muviin answered HTTP " + res.status + ".";
    return { kind: "error", message: msg, httpStatus: res.status };
  } catch (err: any) {
    return {
      kind: "network",
      message: err && err.name === "AbortError" ? "Muviin took too long to answer." : "Could not reach Muviin.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function muviinReady(): boolean {
  return !!process.env.MUVIIN_DATA_API_KEY;
}

export type MuviinNetwork = { networkId: number; name: string };
export type MuviinBundle = {
  bundleId: number;
  type: string;
  bundle: string;
  price: number;
  maxPrice: number | null;
  isFlexi: boolean;
  validity: string;
  available: boolean;
  popular: boolean;
};

// Finds the list inside Muviin's answer, whatever it is called
function findList(d: any, depth = 0): any[] {
  if (Array.isArray(d)) return d;
  if (!d || typeof d !== "object" || depth > 3) return [];
  for (const k of Object.keys(d)) {
    const found = findList(d[k], depth + 1);
    if (found.length) return found;
  }
  return [];
}
const pick = (o: any, keys: string[]) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
  return undefined;
};

export async function muviinNetworks(): Promise<
  { ok: true; networks: MuviinNetwork[]; raw: string } | { ok: false; message: string }
> {
  const r = await call({ func: "GetDataNetworks" });
  if (r.kind !== "ok") return { ok: false, message: r.message };
  const raw = JSON.stringify(r.data ?? null).slice(0, 600);
  console.log("muviin GetDataNetworks answer:", raw);
  let list: any[] = findList(r.data);
  // Also accept { "3": "MTN", "4": "Telecel" } style answers
  if (list.length === 0 && r.data && typeof r.data === "object") {
    list = Object.keys(r.data)
      .filter((k) => /^\d+$/.test(k))
      .map((k) => ({ networkId: Number(k), name: String(r.data[k]) }));
  }
  const networks = list
    .map((n: any) => {
      if (typeof n !== "object") return null;
      const id = Number(pick(n, ["networkId", "network_id", "networkID", "NetworkId", "id", "ID"]));
      const name = pick(n, ["name", "networkName", "network_name", "network", "title", "label", "Name"]);
      return id ? { networkId: id, name: String(name ?? "Network " + id) } : null;
    })
    .filter(Boolean) as MuviinNetwork[];
  return { ok: true, networks, raw };
}

export async function muviinBundles(networkId: number): Promise<{ ok: true; bundles: MuviinBundle[] } | { ok: false; message: string }> {
  const r = await call({ func: "GetDataBundles", networkId: Number(networkId) });
  if (r.kind !== "ok") return { ok: false, message: r.message };
  if (findList(r.data).length === 0) console.log("muviin GetDataBundles answer:", JSON.stringify(r.data ?? null).slice(0, 600));
  const list: any[] = findList(r.data);
  return {
    ok: true,
    bundles: list.map((b) => ({
      bundleId: Number(b.bundleId),
      type: String(b.type || ""),
      bundle: String(b.bundle || ""),
      price: Number(b.price || 0),
      maxPrice: b.maxPrice === null || b.maxPrice === undefined ? null : Number(b.maxPrice),
      isFlexi: !!b.isFlexi,
      validity: String(b.validity || ""),
      available: b.available !== false,
      popular: !!b.popular,
    })),
  };
}

export async function muviinBalance(): Promise<{ ok: true; balance: number } | { ok: false; message: string }> {
  const r = await call({ func: "GetAccountBalance" }, 8000);
  if (r.kind !== "ok") return { ok: false, message: r.message };
  console.log("muviin GetAccountBalance answer:", JSON.stringify(r.data ?? null).slice(0, 300));
  const d = r.data;
  const v =
    typeof d === "number" || typeof d === "string"
      ? d
      : pick(d, ["balance", "walletBalance", "wallet_balance", "accountBalance", "amount", "Balance"]);
  return { ok: true, balance: Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0 };
}

// outcome: "sent" (accepted, taken from the Muviin balance),
// "rejected" (Muviin clearly refused: NOT placed), "unknown" (cannot tell: never auto-retry)
export async function muviinBuyData(p: { bundleId: number; phone: string; extRef: string }) {
  const r = await call({ func: "BuyData", bundleId: Number(p.bundleId), phone: p.phone, extRef: p.extRef }, 20000);
  console.log("muviin BuyData", p.extRef, r.kind, r.kind === "ok" ? JSON.stringify(r.data).slice(0, 300) : (r as any).message);
  if (r.kind === "ok") {
    const st = String((r.data && r.data.dataStatus) || "pending");
    return { outcome: "sent" as const, id: p.extRef, status: st.toUpperCase() };
  }
  if (r.kind === "error" && r.httpStatus < 500) {
    return { outcome: "rejected" as const, message: "Muviin: " + r.message };
  }
  return { outcome: "unknown" as const, message: "Muviin: " + r.message };
}

// Muviin's explanation for a status, whatever the field is called
function reasonOf(d: any): string {
  if (!d || typeof d !== "object") return "";
  const v = pick(d, ["reason", "message", "statusMessage", "status_message", "remark", "remarks", "description", "responseMessage", "comment", "note", "error"]);
  const t = typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
  return t && t !== "null" ? t.slice(0, 200) : "";
}

export async function muviinGetStatus(
  extRef: string
): Promise<{ ok: true; status: string; reason: string } | { ok: false; message: string }> {
  const r = await call({ func: "GetDataStatus", extRef }, 10000);
  if (r.kind !== "ok") return { ok: false, message: r.message };
  const st = String((r.data && (r.data.status || r.data.dataStatus)) || "pending").toUpperCase();
  if (mapMuviinStatus(st) !== "completed") console.log("muviin GetDataStatus", extRef, JSON.stringify(r.data ?? null).slice(0, 500));
  return { ok: true, status: st, reason: reasonOf(r.data) };
}

// Airtime: any amount GHS 1-500. network is "mtn", "telecel" or "at".
export async function muviinBuyAirtime(p: { phone: string; amount: number; network: string; extRef: string }) {
  const r = await call(
    {
      func: "BuyAirtime",
      phone: p.phone,
      amount: Math.round(Number(p.amount) * 100) / 100,
      network: p.network,
      extRef: p.extRef,
    },
    20000
  );
  console.log("muviin BuyAirtime", p.extRef, r.kind, r.kind === "ok" ? JSON.stringify(r.data).slice(0, 200) : (r as any).message);
  if (r.kind === "ok") {
    const st = String((r.data && (r.data.airtimeStatus || r.data.status)) || "pending");
    return { outcome: "sent" as const, id: p.extRef, status: st.toUpperCase() };
  }
  if (r.kind === "error" && r.httpStatus < 500) {
    return { outcome: "rejected" as const, message: "Muviin: " + r.message };
  }
  return { outcome: "unknown" as const, message: "Muviin: " + r.message };
}

export async function muviinGetAirtimeStatus(
  extRef: string
): Promise<{ ok: true; status: string; reason: string } | { ok: false; message: string }> {
  const r = await call({ func: "GetAirtimeStatus", extRef }, 10000);
  if (r.kind !== "ok") return { ok: false, message: r.message };
  const d = r.data || {};
  const st = String(d.airtimeStatus || d.status || "pending").toUpperCase();
  if (mapMuviinStatus(st) !== "completed") console.log("muviin GetAirtimeStatus", extRef, JSON.stringify(r.data ?? null).slice(0, 500));
  return { ok: true, status: st, reason: reasonOf(d) };
}

export function mapMuviinStatus(s: any): "completed" | "failed" | "pending" {
  const t = String(s || "").toLowerCase();
  if (t === "success" || t === "successful" || t === "delivered" || t === "completed") return "completed";
  if (t === "failed" || t === "reversed" || t === "refunded" || t === "cancelled") return "failed";
  return "pending";
}

// "1.2GB" -> 1.2 ; "500MB" -> 0.5
export function bundleSizeGb(name: string): number {
  const m = String(name || "").match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2].toLowerCase() === "mb" ? Math.round((n / 1024) * 100) / 100 : n;
}

// END OF FILE
     
