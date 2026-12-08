// Public Results Checker API used by /checker
import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  loadServices,
  resolveVendor,
  createCheckerOrder,
  correctCheckerOrder,
  syncChecker,
  syncOpen,
  voucherPairs,
  needsYear,
  needsDob,
} from "@/lib/checker/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function findOrder(admin: any, ref: string, token: string) {
  if (!ref || !token) return null;
  const { data } = await admin
    .from("checker_orders")
    .select("*, checker_services(label, cp_name)")
    .eq("reference", ref)
    .eq("view_token", token)
    .maybeSingle();
  return data || null;
}

function publicView(o: any) {
  const svc = o.checker_services || {};
  const p = String(o.phone || "");
  return {
    reference: o.reference,
    label: svc.label || "Results Checker",
    cpName: svc.cp_name || "",
    kind: o.kind,
    status: o.status,
    message: o.message || "",
    statusCode: o.status_code || "",
    price: Number(o.price),
    phone: p.length === 10 ? p.slice(0, 3) + "****" + p.slice(7) : p,
    indexNumber: o.index_number || "",
    vouchers: o.kind === "voucher" ? voucherPairs(o.vouchers) : [],
    result: o.kind === "result" ? o.result || null : null,
    createdAt: o.created_at,
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const admin: any = createAdminClient();
  const ref = url.searchParams.get("r") || "";
  const token = url.searchParams.get("t") || "";

  if (ref) {
    let o = await findOrder(admin, ref, token);
    if (!o) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const age = Date.now() - new Date(o.created_at).getTime();
    const lastSync = o.synced_at ? new Date(o.synced_at).getTime() : 0;
    if ((o.status === "pending" || o.status === "needs_input") && age > 20000 && Date.now() - lastSync > 20000) {
      await syncChecker(admin, ref);
      o = (await findOrder(admin, ref, token)) || o;
    }
    return NextResponse.json({ order: publicView(o) });
  }

  const v = await resolveVendor(admin, url.searchParams.get("s") || "");
  if (!v) return NextResponse.json({ error: "Store not found." }, { status: 404 });
  const services = await loadServices(admin, true);
  // Follow up a few older open orders in the background (backup for the webhook)
  waitUntil(syncOpen(admin, 5).catch(() => 0));
  return NextResponse.json({
    vendorName: v.name,
    services: services.map((s) => ({
      key: s.key,
      kind: s.kind,
      label: s.label,
      price: s.price,
      needsYear: s.kind === "result" && needsYear(s.cp_name),
      needsDob: s.kind === "result" && needsDob(s.cp_name),
    })),
  });
}

export async function POST(request: Request) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const admin: any = createAdminClient();
  const action = String(body.action || "");

  if (action === "create") {
    const v = await resolveVendor(admin, String(body.s || ""));
    if (!v) return NextResponse.json({ error: "Store not found." }, { status: 404 });
    const r = await createCheckerOrder(admin, {
      vendorId: v.id,
      serviceKey: String(body.service || ""),
      phone: String(body.phone || ""),
      indexNumber: body.indexNumber ? String(body.indexNumber) : undefined,
      year: body.year ? String(body.year) : undefined,
      dob: body.dob ? String(body.dob) : undefined,
      channel: "web",
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ reference: r.reference, token: r.token });
  }

  if (action === "correct") {
    const o = await findOrder(admin, String(body.r || ""), String(body.t || ""));
    if (!o) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const r = await correctCheckerOrder(admin, o, {
      indexNumber: body.indexNumber ? String(body.indexNumber) : undefined,
      dob: body.dob ? String(body.dob) : undefined,
      year: body.year ? String(body.year) : undefined,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
  
