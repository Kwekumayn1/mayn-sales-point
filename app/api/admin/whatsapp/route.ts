import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ghanaLocal, phoneProblem } from "@/lib/phone";
import { checkWhatsapp, forgetWhatsappPause, sendWhatsapp, waTemplates, whatsappMissing, whatsappPaused } from "@/lib/whatsapp/moolre";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Admin: WhatsApp through Moolre. status, test (one message to one number), paid (switch), pause (master switch).
export async function POST(request: Request) {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  if (!me || (me.role !== "admin" && me.role !== "super_admin")) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const body: any = await request.json().catch(() => ({}));

  if (body.action === "pause") {
    const { error } = await admin.from("msp_settings").upsert([{ key: "wa_paused", value: body.on ? "on" : "off" }], { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    forgetWhatsappPause();
  } else if ((body.action === "test" || (body.action === "paid" && body.on) || body.action === "check") && (await whatsappPaused())) {
    return NextResponse.json({ error: "WhatsApp is paused. Resume it first." }, { status: 400 });
  } else if (body.action === "test" || (body.action === "paid" && body.on)) {
    const t = await waTemplates();
    const pick = t.list.find((x) => x.name + "|" + x.language === String(body.template || ""));
    if (!pick) return NextResponse.json({ error: t.ok ? "Choose a template first." : t.message }, { status: 400 });
    if (pick.status !== "APPROVED") return NextResponse.json({ error: "WhatsApp has not approved this template yet." }, { status: 400 });
    if (body.action === "paid") {
      if (pick.placeholders.length !== 3) {
        return NextResponse.json({ error: "The paid-order template needs exactly 3 blanks: {{1}} order, {{2}} vendor number, {{3}} code." }, { status: 400 });
      }
      const { error } = await admin.from("msp_settings").upsert(
        [{ key: "wa_paid_on", value: "on" }, { key: "wa_paid_template", value: pick.name + "|" + pick.language }],
        { onConflict: "key" }
      );
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else {
      const phone = ghanaLocal(body.phone);
      if (!phone) return NextResponse.json({ error: "Number: " + phoneProblem(body.phone) }, { status: 400 });
      const values = pick.placeholders.map((_, i) => String((body.values || [])[i] || "").trim());
      if (values.some((v) => !v)) return NextResponse.json({ error: "Fill every blank of the template." }, { status: 400 });
      const r = await sendWhatsapp(phone, pick.name, pick.language, values, "test");
      if (!r.ok) return NextResponse.json({ error: "Moolre said: " + r.message }, { status: 400 });
    }
  } else if (body.action === "paid") {
    const { error } = await admin.from("msp_settings").upsert([{ key: "wa_paid_on", value: "off" }], { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else if (body.action === "check") {
    await checkWhatsapp(admin);
  }

  const paused = await whatsappPaused();
  const [t, s, m] = await Promise.all([
    whatsappMissing() || paused ? { ok: false, message: "", list: [] } : waTemplates(),
    admin.from("msp_settings").select("key, value").in("key", ["wa_paid_on", "wa_paid_template"]),
    admin.from("wa_messages").select("ref, label, phone, template, status, created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  const get = (k: string) => String(((s.data || []) as any[]).find((x) => x.key === k)?.value || "");
  return NextResponse.json({
    missing: whatsappMissing(),
    paused,
    connected: t.ok,
    message: t.message,
    templates: t.list,
    paidOn: get("wa_paid_on") === "on",
    paidTemplate: get("wa_paid_template"),
    messages: m.data || [],
  });
}

// END OF FILE
