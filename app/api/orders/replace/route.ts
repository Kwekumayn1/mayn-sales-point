import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { replaceQueuedNumber, checkOrderCode } from "@/lib/suppliers/replace";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A signed-in vendor replaces the number on one of THEIR queued MTN orders.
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
  const phone = String(body.phone || "").trim();
  const phone2 = String(body.phone2 || "").trim();
  const code = String(body.code || "").trim();
  if (!orderNumber) return NextResponse.json({ ok: false, message: "Missing order number." }, { status: 400 });

  const admin0: any = createAdminClient();
  const { data: me0 } = await admin0.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  const isAdmin0 = !!me0 && (me0.role === "admin" || me0.role === "super_admin");

  // Step 1: check the customer's code before the new-number boxes open
  if (body.action === "check_code") {
    const { data: o } = await admin0.from("orders").select("vendor_id").eq("order_number", orderNumber).maybeSingle();
    if (!o || (o.vendor_id !== u.user.id && !isAdmin0)) return NextResponse.json({ ok: false, message: "Order not found." });
    return NextResponse.json(await checkOrderCode(admin0, orderNumber, code, isAdmin0));
  }
  if (!phone || phone.replace(/\D/g, "") !== phone2.replace(/\D/g, "")) {
    return NextResponse.json({ ok: false, message: "The two numbers do not match. Please re-enter them." }, { status: 400 });
  }

  const r = await replaceQueuedNumber({ orderNumber, newPhone: phone, code, userId: u.user.id, isAdmin: isAdmin0 });
  console.log("order replace", orderNumber, r.ok ? "ok" : "no", r.message);
  return NextResponse.json(r);
}

// END OF FILE
