import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markRefundSent, processRefund, refundsPaused, rejectRefund, resumeRefund, setRefundsPaused } from "@/lib/refunds";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function isAdmin(): Promise<boolean> {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return false;
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  return !!me && (me.role === "admin" || me.role === "super_admin");
}

// Admin refund list: open requests, plus finished ones from the last 3 days
export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ ok: false, message: "Admin only." }, { status: 403 });
  const admin: any = createAdminClient();
  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("refund_requests")
    .select(
      "id, order_number, kind, amount, payer_number, beneficiary, reason, status, admin_note, debited_total, created_at, decided_at, profiles:vendor_id(full_name, vendor_id), orders:order_id(created_at)"
    )
    .or("status.in.(pending,refunding,sending),created_at.gte." + since)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) return NextResponse.json({ ok: false, message: error.message });
  return NextResponse.json({ ok: true, rows: data || [], paused: await refundsPaused(admin) });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false, message: "Admin only." }, { status: 403 });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (body.action === "pause") return NextResponse.json(await setRefundsPaused(!!body.on));
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ ok: false, message: "Missing request." });
  let r;
  if (body.action === "process") r = await processRefund(id);
  else if (body.action === "sent") r = await markRefundSent(id);
  else if (body.action === "reject") r = await rejectRefund(id, String(body.note || ""));
  else if (body.action === "resume") r = await resumeRefund(id);
  else r = { ok: false, message: "Unknown action." };
  console.log("admin refund", body.action, id, r.ok ? "ok" : "no", r.message);
  return NextResponse.json(r);
}

// END OF FILE
