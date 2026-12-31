import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendBatch, smsStopped } from "@/lib/sms/provider";
import { moolreSmsBalance } from "@/lib/sms/moolre-balance";
import { adText, cleanAd } from "@/lib/sms/ad-text";
import { ghanaLocal, phoneProblem } from "@/lib/phone";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Ads to customers, each with the vendor they last bought from.
// GET: who would get it. POST: save, test, send, continue, stop.
async function who(): Promise<{ admin: any; id: string } | null> {
  const supabase: any = createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u || !u.user) return null;
  const admin: any = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle();
  return me && (me.role === "admin" || me.role === "super_admin") ? { admin, id: u.user.id } : null;
}

const site = (r: Request) => process.env.SITE_URL || new URL(r.url).origin;

async function ussdCode(admin: any): Promise<string> {
  const { data } = await admin.from("ussd_settings").select("ussd_code").eq("id", 1).maybeSingle();
  return String((data && data.ussd_code) || "*426*240#");
}

async function audience(admin: any, receivers: boolean) {
  const { data, error } = await admin.rpc("customer_ad_audience", { p_receivers: receivers });
  if (error) throw new Error(error.message);
  return data as { found: number; vendors_left_out: number; rows: any[] };
}

export async function GET(request: Request) {
  const ctx = await who();
  if (!ctx) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const { admin } = ctx;
  try {
    const receivers = new URL(request.url).searchParams.get("receivers") === "1";
    const [a, ussd, bal, saved, ads] = await Promise.all([
      audience(admin, receivers),
      ussdCode(admin),
      moolreSmsBalance(),
      admin.from("msp_settings").select("value").eq("key", "customer_ad_text").maybeSingle(),
      admin.from("customer_ads").select("id, body, total, state, note, created_at").order("created_at", { ascending: false }).limit(5),
    ]);
    const list = await Promise.all(
      ((ads.data || []) as any[]).map(async (d) => {
        const n = async (t: string, col: string, val: any, like?: string) => {
          let q = admin.from(t).select(t === "sms_delivery" ? "ref" : "n", { count: "exact", head: true }).eq(col, val);
          q = like ? q.like("label", like) : q.eq("ad_id", d.id);
          const { count } = await q;
          return count || 0;
        };
        return {
          ...d,
          sent: await n("customer_ad_items", "state", "sent"),
          unsure: await n("customer_ad_items", "state", "unsure"),
          delivered: await n("sms_delivery", "status", 2, "ad:" + d.id + ":%"),
        };
      })
    );
    return NextResponse.json({
      found: a.found,
      leftOut: a.vendors_left_out,
      rows: a.rows,
      ussd,
      site: site(request),
      credit: bal.ok ? bal.balance : null,
      text: String((saved.data && saved.data.value) || ""),
      ads: list,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Could not load the customers." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const ctx = await who();
  if (!ctx) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const { admin } = ctx;
  const body: any = await request.json().catch(() => ({}));
  const action = String(body.action || "");
  const text = cleanAd(String(body.text || "").slice(0, 1000));

  if (action === "continue" || action === "stop") {
    const { error } = await admin
      .from("customer_ads")
      .update(action === "stop" ? { state: "stopped", note: "Stopped by you." } : { state: "sending", note: null })
      .eq("id", String(body.id || ""))
      .in("state", ["sending", "paused"]);
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  if (!text) return NextResponse.json({ error: "Write the message first." }, { status: 400 });
  if (action === "save") {
    const { error } = await admin.from("msp_settings").upsert([{ key: "customer_ad_text", value: text }], { onConflict: "key" });
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }

  if (await smsStopped()) return NextResponse.json({ error: "SMS is paused. Resume it on the SMS provider page first." }, { status: 503 });
  const ussd = await ussdCode(admin);
  if (action === "test") {
    const local = ghanaLocal(body.phone);
    if (!local) return NextResponse.json({ error: "Number: " + phoneProblem(body.phone) }, { status: 400 });
    // The example vendor chosen on the page
    const { data: v } = await admin.from("profiles").select("vendor_id, storefront_slug, phone").eq("vendor_id", String(body.code || "")).maybeSingle();
    if (!v) return NextResponse.json({ error: "No vendor has that ID." }, { status: 400 });
    const t = adText(text, { code: v.vendor_id, slug: v.storefront_slug, vphone: v.phone }, ussd, site(request));
    if (t.problem) return NextResponse.json({ error: t.problem }, { status: 400 });
    const r = await sendBatch([{ recipient: "233" + local.slice(1), ref: "ad:test:" + randomUUID().slice(0, 8), message: t.text }], "", 1);
    return r.ok ? NextResponse.json({ ok: true, text: t.text }) : NextResponse.json({ error: r.error }, { status: 502 });
  }

  if (action === "send") {
    try {
      const a = await audience(admin, body.receivers === true);
      const items = a.rows.map((r) => ({ r, t: adText(text, r, ussd, site(request)) }));
      const bad = items.find((i) => i.t.problem);
      if (bad) return NextResponse.json({ error: bad.t.problem }, { status: 400 });
      if (!items.length) return NextResponse.json({ error: "There is no customer to send to." }, { status: 400 });
      // The page showed this many when you confirmed; a new customer or two is fine, a surprise is not
      if (Math.abs(items.length - Number(body.expect)) > 20) {
        return NextResponse.json({ error: "The list changed to " + items.length + " customers. Check it and send again." }, { status: 409 });
      }
      const { data: same } = await admin
        .from("customer_ads")
        .select("id")
        .eq("body", text)
        .in("state", ["done", "sending", "paused"])
        .gte("created_at", new Date(Date.now() - 24 * 3600000).toISOString())
        .limit(1);
      if (same && same.length) return NextResponse.json({ error: "This same message was already sent in the last 24 hours." }, { status: 409 });
      // Starts paused, so nothing goes out until every customer is saved
      const { data: ad, error } = await admin
        .from("customer_ads")
        .insert({ body: text, receivers: body.receivers === true, total: items.length, state: "paused", note: "Preparing...", created_by: ctx.id })
        .select("id")
        .single();
      if (error) {
        return NextResponse.json({ error: /one_open|duplicate/i.test(error.message) ? "Another ad is still being sent. Finish or stop it first." : error.message }, { status: 409 });
      }
      for (let i = 0; i < items.length; i += 500) {
        const { error: e } = await admin.from("customer_ad_items").insert(
          items.slice(i, i + 500).map((x, k) => ({ ad_id: ad.id, n: i + k + 1, phone: x.r.phone, vendor_id: x.r.vendor, message: x.t.text }))
        );
        if (e) {
          await admin.from("customer_ads").delete().eq("id", ad.id);
          return NextResponse.json({ error: "Nothing was sent. " + e.message }, { status: 500 });
        }
      }
      await admin.from("customer_ads").update({ state: "sending", note: null }).eq("id", ad.id);
      return NextResponse.json({ ok: true, total: items.length });
    } catch (e: any) {
      return NextResponse.json({ error: e.message || "Could not send." }, { status: 500 });
    }
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
