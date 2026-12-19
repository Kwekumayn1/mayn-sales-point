import { NextResponse } from "next/server";
import { paystackSignatureOk } from "@/lib/payments/paystack";
import { transactionById } from "@/lib/payments/payswitch";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Paystack calls this (set it in Paystack: Settings > API Keys & Webhooks).
// We only act on messages signed with your secret key, and even then we ask
// Paystack for the real status before crediting anything.
export async function POST(request: Request) {
  const raw = await request.text();
  if (!paystackSignatureOk(raw, request.headers.get("x-paystack-signature"))) {
    console.log("paystack webhook: bad or missing signature");
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let event: any = {};
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const ref = String((event && event.data && event.data.reference) || "");
  const row = await transactionById(ref);
  if (!row) {
    console.log("paystack webhook", event && event.event, ref, "unknown reference");
    return NextResponse.json({ ok: true });
  }
  if (row.status === "approved") return NextResponse.json({ ok: true, note: "already confirmed" });
  const result = await checkTransaction(row);
  console.log("paystack webhook", event && event.event, row.transaction_id, row.reference, result);
  return NextResponse.json({ ok: true, note: result });
}

// END OF FILE
