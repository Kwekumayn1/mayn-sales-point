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

type Payer = { number: string; source: string; name?: string; vid?: string };

// Wallet purchases ("Buy for Customer"): paid from the vendor's purchase
// wallet, so the "payer" is the vendor. Found by the wallet debit linked to the order.
async function walletPayers(admin: any, orderNumbers: string[]): Promise<Record<string, Payer>> {
  const out: Record<string, Payer> = {};
  if (orderNumbers.length === 0) return out;
  const { data: ords } = await admin
    .from("orders")
    .select("id, order_number, vendor_id")
    .in("order_number", orderNumbers);
  const list: any[] = ords ?? [];
  if (list.length === 0) return out;
  const { data: debits } = await admin
    .from("wallet_transactions")
    .select("related_order_id")
    .in("related_order_id", list.map((o) => o.id))
    .eq("wallet_type", "purchase")
    .lt("amount", 0);
  const paidFromWallet = new Set(((debits ?? []) as any[]).map((d) => String(d.related_order_id)));
  const walletOrders = list.filter((o) => paidFromWallet.has(String(o.id)));
  if (walletOrders.length === 0) return out;
  const vendorIds = Array.from(new Set(walletOrders.map((o) => String(o.vendor_id))));
  const { data: vendors } = await admin
    .from("profiles")
    .select("id, full_name, vendor_id, phone")
    .in("id", vendorIds);
  const byId: Record<string, any> = {};
  for (const v of (vendors ?? []) as any[]) byId[String(v.id)] = v;
  for (const o of walletOrders) {
    const v = byId[String(o.vendor_id)] || {};
    const d = String(v.phone || "").replace(/\D/g, "");
    const phone = d.indexOf("233") === 0 && d.length === 12 ? "0" + d.slice(3) : d;
    out[String(o.order_number)] = {
      number: phone,
      source: "wallet",
      name: String(v.full_name || "Vendor"),
      vid: v.vendor_id != null ? String(v.vendor_id) : "",
    };
  }
  return out;
}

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
    // Paid from a vendor's wallet: nothing to ask the payment provider
    const w = (await walletPayers(admin, [orderNumber]))[orderNumber];
    if (w) return NextResponse.json({ ok: true, ...w });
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
    const { data: fromUssd } = await admin
      .from("ussd_orders")
      .select("order_number")
      .eq("order_number", orderNumber)
      .maybeSingle();
    return NextResponse.json({ ok: true, number: payer, source: fromUssd ? "ussd" : "moolre" });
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

    // USSD orders: always labelled USSD. Their payment also goes through Moolre, so a saved
    // payer may say "moolre"; the channel is still USSD. The saved payer number wins (it is
    // what the payment provider reported); otherwise the phone that dialed paid.
    const { data: ussd } = await admin
      .from("ussd_orders")
      .select("order_number, msisdn")
      .in("order_number", wanted);
    for (const r of (ussd ?? []) as any[]) {
      const key = String(r.order_number);
      const m = String(r.msisdn || "");
      const dialed = m.indexOf("233") === 0 && m.length === 12 ? "0" + m.slice(3) : "";
      const saved = payers[key];
      const number = saved && saved.number ? saved.number : dialed;
      if (number) payers[key] = { number, source: "ussd" };
    }

    // Wallet purchases (Buy for Customer)
    const still = wanted.filter((n) => !payers[n]);
    for (let i = 0; i < still.length; i += 100) {
      Object.assign(payers, await walletPayers(admin, still.slice(i, i + 100)));
    }
  }
  return NextResponse.json({ ok: true, payers });
}

// END OF FILE
