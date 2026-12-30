import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkDeliveries } from "@/lib/sms/delivery";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Admin: the latest SMS and what Moolre says happened to them. POST asks Moolre again now.
async function run(ask: boolean) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  if (ask) await checkDeliveries(admin, true);
  const { data, error } = await admin
    .from("sms_delivery")
    .select("ref, label, phone, created_at, status, sent, delivered, checked_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data || [] });
}

export async function GET() {
  return run(false);
}

export async function POST() {
  return run(true);
}

// END OF FILE
