import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { fetchMoolrePayer } from "@/lib/payments/moolre-payer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function getAdmin(): any {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createAdminClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}

// Only admins may use this route
async function requireAdmin(): Promise<any | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = getAdmin();
  if (!admin) return null;
  const { data: p } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (!p || (p.role !== "admin" && p.role !== "super_admin")) return null;
  return admin;
}

const ORDER_NUMBER = /^[A-Za-z0-9._:-]{1,40}$/;

type Payer = { number: string; source: string };

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  }

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const action = String(body?.action ?? "list");

  // Ask Moolre who paid one order, and remember the answer
  if (action === "lookup") {
    const orderNumber = String(body?.orderNumber ?? "").trim();
    if (!ORDER_NUMBER.test(orderNumber)) {
      return NextResponse.json({ ok: false, error: "Invalid order number." }, { status: 400 });
    }
    const { data: order } = await admin
      .from("orders")
      .select("order_number")
      .eq("order_number", orderNumber)
      .maybeSingle();
    if (!order) {
      return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
    }
    const payer = await fetchMoolrePayer(orderNumber);
    if (!payer) {
      return NextResponse.json({
        ok: false,
        error:
          "Moolre did not return a payer number for this order. If it was paid, check it on app.moolre.com.",
      });
    }
    await admin
      .from("order_payers")
      .upsert(
        { order_number: orderNumber, payer_number: payer, source: "moolre" },
        { onConflict: "order_number" }
      );
    return NextResponse.json({ ok: true, number: payer, source: "moolre" });
  }

  // List: the payer numbers for a set of orders
  const wanted: string[] = Array.isArray(body?.orders)
    ? (body.orders as any[])
        .map((x) => String(x))
        .filter((x) => ORDER_NUMBER.test(x))
        .slice(0, 300)
    : [];
  const payers: Record<string, Payer> = {};
  if (wanted.length > 0) {
    const { data: saved } = await admin
      .from("order_payers")
      .select("order_number, payer_number, source")
      .in("order_number", wanted);
    for (const r of (saved ?? []) as any[]) {
      payers[String(r.order_number)] = {
        number: String(r.payer_number),
        source: String(r.source || "moolre"),
      };
    }

    // USSD orders: the phone that dialed paid
    const missing = wanted.filter((n) => !payers[n]);
    if (missing.length > 0) {
      const { data: ussd } = await admin
        .from("ussd_orders")
        .select("order_number, msisdn")
        .in("order_number", missing);
      for (const r of (ussd ?? []) as any[]) {
        const m = String(r.msisdn || "");
        if (m.indexOf("233") === 0 && m.length === 12) {
          payers[String(r.order_number)] = { number: "0" + m.slice(3), source: "ussd" };
        }
      }
    }
  }
  return NextResponse.json({ ok: true, payers });
}

// END OF FILE
