// A BMI order can be made of several Brosoleen packages (e.g. 15GB bought = 10GB + 1GB).
// Every package is one row in bmi_parts, bought one by one, each with its own reference and status:
//   waiting -> buying -> sent -> delivered | failed      unsure = nobody can tell if Brosoleen took it
// A package is claimed before it is bought, so it can never be bought twice.
import { brosoleenGetOrder, brosoleenPlaceOrder, mapBrosoleenStatus } from "@/lib/suppliers/brosoleen";

export type Pack = { net: number; gb: number; cost: number };
export const MAX_PARTS = 4;

const now = () => new Date().toISOString();
const list = async (admin: any, orderId: string): Promise<any[]> => {
  const { data } = await admin.from("bmi_parts").select("*").eq("order_id", orderId).order("part");
  return data || [];
};

export async function saveParts(admin: any, orderId: string, parts: Pack[]): Promise<string> {
  await admin.from("bmi_parts").delete().eq("order_id", orderId);
  const big = [...parts].sort((a, b) => b.gb - a.gb); // the biggest first: if it is refused, nothing else was bought
  const { error } = await admin
    .from("bmi_parts")
    .insert(big.map((p, i) => ({ order_id: orderId, part: i + 1, network_id: p.net, gb: p.gb, cost: p.cost, state: "waiting", tries: 0 })));
  return error ? String(error.message || "Could not save the packages.") : "";
}

const DONE = ["sent", "delivered"];
export const partsText = (parts: any[]) =>
  parts
    .map((p) => Number(p.gb) + "GB " + (p.state === "delivered" ? "delivered" : p.state === "sent" ? "sent" : p.state === "unsure" ? "NOT SURE" : "not sent"))
    .join(", ");

// Buys what is still missing. Stops at the first refusal or unclear answer.
export async function buyParts(admin: any, p: { orderId: string; orderNumber: string; phone: string; unit: number; unsureToo?: boolean }) {
  const open = p.unsureToo ? ["waiting", "failed", "unsure"] : ["waiting", "failed"];
  let message = "";
  for (const part of (await list(admin, p.orderId)).filter((x) => open.includes(x.state))) {
    const set = (patch: any) => admin.from("bmi_parts").update({ ...patch, updated_at: now() }).eq("order_id", p.orderId).eq("part", part.part);
    const tries = Number(part.tries || 0) + 1;
    const { data: mine } = await set({ state: "buying", tries }).eq("state", part.state).select("part");
    if (!mine || !mine.length) continue;
    const r: any = await brosoleenPlaceOrder({
      phone: p.phone, sizeGb: Number(part.gb), networkId: part.network_id, gbUnit: p.unit,
      reference: p.orderNumber + "-B" + part.part + (tries > 1 ? "-" + tries : ""),
    });
    if (r.outcome === "sent") {
      await set({ state: "sent", txn_id: r.id, note: null });
      continue;
    }
    message = String(r.message || "");
    await set({ state: r.outcome === "rejected" ? "failed" : "unsure", note: message.slice(0, 300) });
    break;
  }
  const parts = await list(admin, p.orderId);
  const first = parts.find((x) => x.txn_id && DONE.includes(x.state));
  return {
    parts, message,
    all: parts.length > 0 && parts.every((x) => DONE.includes(x.state)),
    none: parts.every((x) => x.state === "waiting" || x.state === "failed"),
    firstId: first ? String(first.txn_id) : null,
  };
}

// The status of the whole order from its packages. null = this order has no packages of its own.
export async function partsStatus(admin: any, orderId: string, supplierOrderId: string): Promise<any> {
  const parts = await list(admin, orderId);
  if (!parts.some((x) => x.txn_id === supplierOrderId)) return null;
  for (const x of parts.filter((y) => y.state === "sent")) {
    const g: any = await brosoleenGetOrder(x.txn_id);
    if (!g.ok) continue;
    const m = mapBrosoleenStatus(g.status);
    if (m === "pending") continue;
    x.state = m === "completed" ? "delivered" : "failed";
    await admin.from("bmi_parts").update({ state: x.state, note: g.status, updated_at: now() }).eq("order_id", orderId).eq("part", x.part).eq("state", "sent");
  }
  const count = (s: string) => parts.filter((x) => x.state === s).length;
  if (count("delivered") === parts.length) return { ok: true, status: "DELIVERED", mapped: "completed" };
  if (count("failed") === parts.length) return { ok: true, status: "FAILED", mapped: "failed" };
  if (count("sent")) return { ok: true, status: parts.length > 1 ? "PENDING (" + partsText(parts) + ")" : "PENDING", mapped: "pending" };
  return { ok: true, status: partsText(parts), mapped: "partly" };
}

// END OF FILE
