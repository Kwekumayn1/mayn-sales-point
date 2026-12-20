// Rules shared by "Replace number" and "Refund" on queued MTN orders.
import { networkOf as productNetwork } from "@/lib/suppliers/justice";

export const QUEUE_WAIT_MS = 7 * 60 * 60 * 1000; // Replace / Refund open 7 hours after the order is queued
export const OPEN_REFUND = ["pending", "refunding", "sending"];

// Shared by Replace and Refund: a Justice MTN order that has sat in QUEUED for 7+ hours
export function queuedLongEnough(order: any): { ok: boolean; message: string } {
  const supplier = order.supplier || "justice"; // orders before 5 Dec have no supplier saved
  if (supplier !== "justice" || productNetwork(order.product_name) !== "MTN") {
    return { ok: false, message: "Only MTN data orders can be replaced or refunded." };
  }
  if (!(order.supplier_status === "sent" && /QUEUE/i.test(String(order.supplier_message || "")))) {
    return { ok: false, message: "Only orders queued for MTN number verification can be replaced or refunded." };
  }
  const since = new Date(order.queued_at || order.supplier_sent_at || order.created_at).getTime();
  const wait = since + QUEUE_WAIT_MS - Date.now();
  if (wait > 0) {
    const mins = Math.ceil(wait / 60000);
    return { ok: false, message: "Many queued orders clear by themselves. Replace and refund open in " + mins + " minute(s)." };
  }
  return { ok: true, message: "" };
}

// END OF FILE
