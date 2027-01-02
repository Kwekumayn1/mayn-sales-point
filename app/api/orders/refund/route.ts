import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requestRefund } from "@/lib/refunds";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A signed-in vendor asks for a cash refund on one of THEIR queued MTN orders.
export async function POST(request: Request) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ ok: false, message: "Please sign in." }, { status: 401 });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const orderNumber = String(body.order_number || "").trim();
  if (!orderNumber) return NextResponse.json({ ok: false, message: "Missing order number." }, { status: 400 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  const isAdmin = !!me && (me.role === "admin" || me.role === "super_admin");
  // Vendors now replace the number or send BMI instead. Admins can still refund.
  if (!isAdmin) return NextResponse.json({ ok: false, message: "Refunds are replaced by BMI. Replace the number, or send the order as BMI." });
  const r = await requestRefund({
    orderNumber,
    code: String(body.code || ""),
    reason: String(body.reason || ""),
    userId: u.user.id,
    isAdmin,
  });
  console.log("refund request", orderNumber, r.ok ? "ok" : "no", r.message);
  return NextResponse.json(r);
}

// END OF FILE
