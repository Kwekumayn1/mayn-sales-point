import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { replaceQueuedNumber } from "@/lib/suppliers/replace";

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
  if (!orderNumber) return NextResponse.json({ ok: false, message: "Missing order number." }, { status: 400 });
  if (!phone || phone.replace(/\D/g, "") !== phone2.replace(/\D/g, "")) {
    return NextResponse.json({ ok: false, message: "The two numbers do not match. Please re-enter them." }, { status: 400 });
  }

  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  const isAdmin = !!me && (me.role === "admin" || me.role === "super_admin");

  const r = await replaceQueuedNumber({ orderNumber, newPhone: phone, userId: u.user.id, isAdmin });
  console.log("order replace", orderNumber, r.ok ? "ok" : "no", r.message);
  return NextResponse.json(r);
}

// END OF FILE
