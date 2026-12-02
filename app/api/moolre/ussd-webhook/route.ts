import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { confirmUssdMomo } from "@/lib/payments/ussd-pay";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Moolre calls this after a vendor pays for USSD sessions with MoMo.
// The body is never trusted: the payment is always re-checked with Moolre.
function pickReference(p: any): string {
  const places = [p, p && p.data, p && p.payload, p && p.transaction];
  const keys = ["externalref", "externalRef", "external_ref", "reference", "ref", "id"];
  for (const o of places) {
    if (!o || typeof o !== "object") continue;
    for (const k of keys) {
      const v = o[k];
      if (typeof v === "string" && v.startsWith("MSP-U-")) return v;
    }
  }
  return "";
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(request: Request) {
  let payload: any = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const reference = pickReference(payload);
  console.log("ussd-webhook", reference || "(no reference)");
  if (!reference) return NextResponse.json({ ok: true, note: "no USSD reference" });

  const admin: any = createAdminClient();
  const { data: row } = await admin
    .from("ussd_momo_orders")
    .select("id, reference, amount, status")
    .eq("reference", reference)
    .maybeSingle();
  if (!row) return NextResponse.json({ ok: true, note: "purchase not found" });
  if (row.status !== "pending_payment") return NextResponse.json({ ok: true, note: "already handled" });

  let last = "error";
  for (let i = 0; i < 3; i++) {
    const r = await confirmUssdMomo(admin, row);
    last = r.code;
    if (r.code === "paid_ok" || r.code === "already_done") return NextResponse.json({ ok: true, note: "sessions added" });
    if (r.code === "paid_mismatch") return NextResponse.json({ ok: true, note: "amount mismatch" });
    if (i < 2) await wait(2000);
  }
  console.log("ussd-webhook not confirmed:", reference, last);
  return NextResponse.json({ ok: false, note: "not confirmed" }, { status: 503 });
}

// END OF FILE
