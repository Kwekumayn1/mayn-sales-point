import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { randomUUID } from "crypto";
import { ghanaLocal, phoneProblem } from "@/lib/phone";
import { moolrePaused, sendByRoute } from "@/lib/sms/provider";
import { checkDeliveries } from "@/lib/sms/delivery";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Admin: the latest SMS and what Moolre says happened to them. POST asks Moolre again now.
async function run(ask: boolean, body: any = {}) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  // The same SMS by both routes, to see which one arrives (2 credits, only when the admin taps it)
  if (body.action === "routes") {
    const phone = ghanaLocal(body.phone);
    if (!phone) return NextResponse.json({ error: "Number: " + phoneProblem(body.phone) }, { status: 400 });
    const id = randomUUID().slice(0, 8);
    const answers: any[] = [];
    for (const [route, letter] of [["TELECEL", "A"], ["MTN", "B"]] as const) {
      const r = await sendByRoute(
        { recipient: "233" + phone.slice(1), ref: "route:" + letter + ":" + id, message: "Mayn Sales Point: test " + letter + ". Your SMS is working. Ref " + id },
        route
      );
      answers.push({ letter, ...r });
    }
    return NextResponse.json({ answers });
  }
  if (body.action === "pause") {
    const { error } = await admin
      .from("msp_settings")
      .upsert([{ key: "moolre_sms_paused", value: body.on ? "on" : "off" }], { onConflict: "key" });
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ paused: !!body.on });
  }
  if (body.action === "use") {
    const { error } = await admin
      .from("msp_settings")
      .upsert([{ key: "moolre_sms_route", value: body.route === "MTN" ? "MTN" : "TELECEL" }], { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (ask) await checkDeliveries(admin, true);
  const { data: rt } = await admin.from("msp_settings").select("value").eq("key", "moolre_sms_route").maybeSingle();
  const { data, error } = await admin
    .from("sms_delivery")
    .select("ref, label, phone, created_at, status, sent, delivered, checked_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data || [], route: rt && rt.value === "MTN" ? "MTN" : "TELECEL", paused: await moolrePaused() });
}

export async function GET() {
  return run(false);
}

export async function POST(request: Request) {
  return run(true, await request.json().catch(() => ({})));
}

// END OF FILE
