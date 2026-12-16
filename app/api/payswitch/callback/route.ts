import { NextResponse } from "next/server";
import { transactionById } from "@/lib/payments/payswitch";
import { checkTransaction, watchTransaction } from "@/lib/payments/payswitch-confirm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PaySwitch calls this when a MoMo prompt payment changes, and our own
// USSD code calls it to watch a new prompt. The message itself is never
// trusted: the real status is always asked from PaySwitch.
async function handle(input: any) {
  const id = String((input && (input.transaction_id || input.transactionId || input.t || input.id)) || "");
  const row = await transactionById(id);
  if (!row) return NextResponse.json({ ok: true, note: "unknown transaction" });
  if (row.status === "approved") return NextResponse.json({ ok: true, note: "already confirmed" });
  const watch = input && (input.watch === true || input.watch === "true");
  const result = watch ? await watchTransaction(row) : await checkTransaction(row);
  console.log("payswitch callback", row.transaction_id, row.reference, watch ? "watch" : "check", result);
  return NextResponse.json({ ok: true, note: result });
}

export async function POST(request: Request) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    try {
      const form = await request.formData();
      body = Object.fromEntries(form.entries());
    } catch {
      body = {};
    }
  }
  const url = new URL(request.url);
  if (!body.transaction_id && url.searchParams.get("transaction_id")) body.transaction_id = url.searchParams.get("transaction_id");
  return handle(body);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  return handle({ transaction_id: url.searchParams.get("transaction_id") || url.searchParams.get("t") || "" });
}

// END OF FILE
