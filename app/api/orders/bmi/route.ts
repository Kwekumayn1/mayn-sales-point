import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { bmiOffer, vendorBmi } from "@/lib/suppliers/bmi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A signed-in vendor sends one of THEIR queued MTN orders as BMI, within the admin's table and daily limit.
export async function POST(request: Request) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ ok: false, message: "Please sign in." }, { status: 401 });
  const body: any = await request.json().catch(() => ({}));
  const admin: any = createAdminClient();
  if (body.action === "offer") return NextResponse.json({ ok: true, ...(await bmiOffer(admin)) });
  if (body.action !== "send") return NextResponse.json({ ok: false, message: "Unknown action." }, { status: 400 });
  return NextResponse.json(
    await vendorBmi(admin, { orderNumber: String(body.order_number || "").trim(), expect: Number(body.size), userId: u.user.id })
  );
}

// END OF FILE
