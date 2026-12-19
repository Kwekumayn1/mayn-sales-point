import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sweepPending } from "@/lib/payments/check-orders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every 2 hours by the database timer (pg_cron). It checks the waiting
// orders of the last 3 days with Paystack, PaySwitch and Moolre, and marks the
// confirmed ones paid. The caller must send the private token kept in the
// database (msp_settings "cron_token"), so nobody else can start it.
async function run(request: Request) {
  const admin: any = createAdminClient();
  const given = request.headers.get("x-msp-cron") || "";
  const { data } = await admin.from("msp_settings").select("value").eq("key", "cron_token").maybeSingle();
  const token = data && data.value ? String(data.value) : "";
  if (!token || given.length < 20 || given !== token) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const summary = await sweepPending(admin, { days: 3, source: "automatic" });
  return NextResponse.json({ ok: true, summary });
}

export async function POST(request: Request) {
  return run(request);
}

export async function GET(request: Request) {
  return run(request);
}

// END OF FILE
