// CheckerPort calls this when a voucher or result is ready.
// It sends our own API key in the x-api-key header, which we check.
// It may call more than once for the same order; that is safe here.
import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { timingSafeEqual } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyStatus, syncOpen } from "@/lib/checker/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function sameKey(given: string): boolean {
  const key = process.env.CHECKERPORT_API_KEY || "";
  if (!key || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!sameKey(request.headers.get("x-api-key") || "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: any = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const data = body && body.data ? body.data : body;
  const ref = String((data && (data.referenceId || data.reference)) || (body && body.referenceId) || "");
  if (!ref) return NextResponse.json({ ok: true, note: "no referenceId" });

  const admin: any = createAdminClient();
  const { data: row } = await admin.from("checker_orders").select("*").eq("reference", ref).maybeSingle();
  if (!row) return NextResponse.json({ ok: true, note: "unknown reference" });

  const status = String((body && body.status) || "SUCCESS").toUpperCase();
  await applyStatus(admin, row, {
    ok: status === "SUCCESS" || status === "PENDING",
    status,
    message: String((body && body.message) || ""),
    errorCode: String((body && body.errorCode) || ""),
    data,
  });
  // Also follow up any other open orders (in case a call was missed)
  waitUntil(syncOpen(admin, 5).catch(() => 0));
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "checkerport webhook" });
}

// END OF FILE
      
