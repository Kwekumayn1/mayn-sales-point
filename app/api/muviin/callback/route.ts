import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncOne } from "@/lib/suppliers/dispatch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Muviin calls this when an Instant Data order changes. The message itself
// is never trusted: we ask Muviin for the real status of that order.
async function handle(input: any) {
  const ref = String(
    (input && (input.extRef || input.ext_ref || input.externalRef || (input.data && input.data.extRef))) || ""
  ).trim();
  if (!ref) return NextResponse.json({ ok: true, note: "no extRef" });
  const admin: any = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, supplier, supplier_order_id, product_name")
    .eq("supplier", "muviin")
    .eq("supplier_order_id", ref)
    .maybeSingle();
  if (!order) return NextResponse.json({ ok: true, note: "unknown order" });
  const r = await syncOne(order);
  console.log("muviin callback", ref, r && (r as any).note);
  return NextResponse.json({ ok: true, note: (r as any).note || "" });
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
  return handle(body);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  return handle({ extRef: url.searchParams.get("extRef") || url.searchParams.get("ext_ref") || "" });
}

// END OF FILE
