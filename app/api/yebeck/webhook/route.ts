import { NextResponse } from "next/server";
import { yebeckRecord, yebeckSignatureOk } from "@/lib/payments/yebeck";
import { rowForWebhook } from "@/lib/payments/yebeck-pay";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Yebeck calls this (set it in Yebeck: Settings > Webhook endpoint).
// We only act on correctly signed messages, and even then we ask Yebeck for
// the real status before crediting anything.
export async function POST(request: Request) {
  const raw = await request.text();
  if (!yebeckSignatureOk(raw, request.headers.get("x-yebeck-signature"))) {
    console.log("yebeck webhook: bad or missing signature");
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let event: any = {};
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const rec = yebeckRecord(event);
  const row = await rowForWebhook(rec);
  if (!row) {
    console.log("yebeck webhook", event && event.event, String(rec.reference || ""), "not one of our payments");
    return NextResponse.json({ ok: true });
  }
  if (row.status === "approved") return NextResponse.json({ ok: true, note: "already confirmed" });
  const result = await checkTransaction(row);
  console.log("yebeck webhook", event && event.event, row.transaction_id, row.reference, result);
  return NextResponse.json({ ok: true });
}

// END OF FILE
