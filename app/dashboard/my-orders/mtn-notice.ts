// While the MTN portal is down, waiting MTN data orders show one calm line instead of
// "waiting for the network" or "delivery failed". The text and dates come from the database
// (mtn_delivery_notice), which stops giving them once the end time has passed.
export type MtnNotice = { text: string; from: string } | null;

export function mtnNoticeFor(r: any, notice: MtnNotice, queued: boolean): string {
  if (!notice || !notice.text || queued) return "";
  const product = String(r.product || "");
  if (!/^\s*mtn\s+data/i.test(product) || /instant/i.test(product)) return "";
  if (r.status !== "paid" && r.status !== "processed") return "";
  if (new Date(r.created_at).getTime() < new Date(notice.from).getTime()) return "";
  const s = String(r.supplier_status || "");
  if (s === "" || s === "sending" || s === "sent") return notice.text;
  // Refused only because our supplier balance is empty, or the supplier was unreachable:
  // still waiting, and sent by itself later. Any other failure keeps its own message.
  if (s === "failed" && /insufficient|available:\s*-?[\d.]|unreachable \(could not connect/i.test(String(r.supplier_message || ""))) {
    return notice.text;
  }
  return "";
}

// END OF FILE
