import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { waitUntil } from "@vercel/functions";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncOne } from "@/lib/suppliers/dispatch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// XpresPortal calls this when an ATishare order changes status.
// The body only tells us WHICH orders changed; the status is always
// re-checked with XpresPortal before anything is updated.

function signatureOk(raw: string, header: string | null): boolean {
  const secret = process.env.XPRES_WEBHOOK_SECRET || "";
  if (!secret) return true; // signing not switched on
  const got = String(header || "").replace(/^sha256=/i, "").trim();
  const want = createHmac("sha256", secret).update(raw).digest("hex");
  if (!got || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function POST(request: Request) {
  const raw = await request.text();
  const sig = request.headers.get("x-webhook-signature") || request.headers.get("x-sbh-signature");
  if (!signatureOk(raw, sig)) {
    console.log("xpres webhook: bad signature");
    return NextResponse.json({ error: "Bad signature." }, { status: 401 });
  }

  let body: any = {};
  try {
    body = JSON.parse(raw);
  } catch {
    body = {};
  }
  const event = String(body.event || "");
  console.log("xpres webhook", event, String(body.event_id || ""), raw.slice(0, 300));

  if (event === "webhook.test") return NextResponse.json({ ok: true, note: "Test received." });
  if (event === "balance.low") return NextResponse.json({ ok: true, note: "Noted." });
  if (event !== "order.status.updated") return NextResponse.json({ ok: true, note: "Ignored." });

  // Single payload: orderId; bulk payload: orders[] (or items[])
  const ids: string[] = [];
  if (body.orderId) ids.push(String(body.orderId));
  const lines: any[] = Array.isArray(body.orders) ? body.orders : Array.isArray(body.items) ? body.items : [];
  for (const l of lines) {
    const v = l && (l.orderId || l.order_code || l.reference);
    if (v) ids.push(String(v));
  }
  const unique = Array.from(new Set(ids)).slice(0, 100);
  if (unique.length === 0) return NextResponse.json({ ok: true, note: "No order ids." });

  // Answer XpresPortal straight away (it wants a reply within ~8 seconds),
  // then check each order in the background.
  const work = (async () => {
    const admin: any = createAdminClient();
    const { data: rows } = await admin
      .from("orders")
      .select("id, supplier, supplier_order_id, supplier_status")
      .eq("supplier", "xpres")
      .in("supplier_order_id", unique);
    let updated = 0;
    for (const o of rows || []) {
      try {
        const r: any = await syncOne(o);
        if (r.ok) updated++;
      } catch {
        // one failed check must not stop the others
      }
    }
    console.log("xpres webhook checked", unique.length, "updated", updated);
  })().catch((e: any) => console.log("xpres webhook crashed", e && e.message));
  try {
    waitUntil(work);
  } catch {
    // not on Vercel: the work still runs
  }
  return NextResponse.json({ ok: true, received: unique.length });
}

// END OF FILE
