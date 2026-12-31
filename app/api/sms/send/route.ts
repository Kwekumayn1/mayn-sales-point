import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { PAUSED_TEXT, sendBatch, smsStopped } from "@/lib/sms/provider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH_SIZE = 500;

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€\f";

function countParts(text: string): number {
  let gsmLength = 0;
  let isGsm = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (GSM7_BASIC.indexOf(ch) !== -1) gsmLength += 1;
    else if (GSM7_EXTENDED.indexOf(ch) !== -1) gsmLength += 2;
    else {
      isGsm = false;
      break;
    }
  }
  if (isGsm) return gsmLength <= 160 ? 1 : Math.ceil(gsmLength / 153);
  return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
}

function getAdmin(): any {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createAdminClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}

type Vars = { link: string; vendorCode: string; ussdCode: string };

// Everything a template can fill in for this vendor
async function getVendorVars(admin: any, userId: string): Promise<Vars> {
  const siteRaw = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "";
  const site = siteRaw.replace(/\/+$/, "");

  let link = "";
  if (site) {
    const { data: store } = await admin
      .from("storefronts")
      .select("storefront_slug")
      .eq("vendor_id", userId)
      .maybeSingle();
    const slug =
      store && store.storefront_slug ? String(store.storefront_slug).trim() : "";
    if (slug) link = site + "/s/" + slug;
  }

  const { data: prof } = await admin
    .from("profiles")
    .select("vendor_id")
    .eq("id", userId)
    .maybeSingle();
  const vendorCode = prof && prof.vendor_id ? String(prof.vendor_id).trim() : "";

  const { data: s } = await admin
    .from("ussd_settings")
    .select("ussd_code")
    .eq("id", 1)
    .maybeSingle();
  const ussdCode =
    s && s.ussd_code
      ? String(s.ussd_code).trim()
      : (process.env.USSD_BASE_CODE || "*426*240#").trim();

  return { link, vendorCode, ussdCode };
}

function fillTemplate(body: string, v: Vars): string {
  return body
    .split("{{link}}")
    .join(v.link)
    .split("{{vendor_id}}")
    .join(v.vendorCode)
    .split("{{ussd_code}}")
    .join(v.ussdCode)
    .replace(/\s+$/, "");
}

// Which piece of this vendor's information is missing for the template ("" = none)
function missingFor(body: string, v: Vars): "link" | "vendor" | "code" | "" {
  if (body.indexOf("{{link}}") !== -1 && !v.link) return "link";
  if (body.indexOf("{{vendor_id}}") !== -1 && !v.vendorCode) return "vendor";
  if (body.indexOf("{{ussd_code}}") !== -1 && !v.ussdCode) return "code";
  return "";
}

const MISSING_TEXT: Record<string, string> = {
  link: "Set your store link name first (menu, My Storefront), then come back.",
  vendor: "Your Vendor ID is missing. Contact the admin.",
  code: "The USSD code is not set up yet. Contact the admin.",
};

async function isBlocked(admin: any, vendorId: string): Promise<boolean> {
  const { data } = await admin
    .from("sms_blocked_vendors")
    .select("vendor_id")
    .eq("vendor_id", vendorId)
    .maybeSingle();
  return !!data;
}

// The list of approved templates, filled in for this vendor
export async function GET() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  }
  const admin = getAdmin();
  if (!admin) {
    return NextResponse.json({ ok: false, error: "SMS is not set up yet. Contact the admin." });
  }
  if (await isBlocked(admin, user.id)) {
    return NextResponse.json({
      ok: false,
      error: "SMS is switched off for your account. Contact the admin.",
    });
  }

  if (await smsStopped()) return NextResponse.json({ ok: false, error: PAUSED_TEXT + " Your SMS units are safe." });

  const vars = await getVendorVars(admin, user.id);
  const { data: rows } = await admin
    .from("sms_templates")
    .select("id, title, body")
    .eq("active", true)
    .order("created_at", { ascending: true });

  const templates: { id: string; title: string; preview: string; parts: number }[] = [];
  let firstMissing = "";
  for (const t of rows ?? []) {
    const body = String(t.body);
    const miss = missingFor(body, vars);
    if (miss) {
      if (!firstMissing) firstMissing = miss;
      continue;
    }
    const message = fillTemplate(body, vars);
    const parts = countParts(message);
    if (message.length === 0 || parts > 10) continue;
    templates.push({ id: String(t.id), title: String(t.title), preview: message, parts });
  }

  if (templates.length === 0) {
    return NextResponse.json({
      ok: false,
      error: firstMissing
        ? MISSING_TEXT[firstMissing]
        : "No message templates are available right now. Check again later.",
    });
  }
  return NextResponse.json({ ok: true, templates });
}

export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const hasMoolre = !!(process.env.MOOLRE_VAS_KEY && process.env.MOOLRE_SMS_SENDER);
  const hasMayn = !!process.env.MAYNDATA_API_KEY;
  const admin = getAdmin();
  if (!admin || (!hasMoolre && !hasMayn)) {
    return NextResponse.json(
      { error: "SMS is not set up yet. Contact the admin." },
      { status: 500 }
    );
  }

  if (await isBlocked(admin, user.id)) {
    return NextResponse.json(
      { error: "SMS is switched off for your account. Contact the admin." },
      { status: 403 }
    );
  }

  if (await smsStopped()) return NextResponse.json({ error: PAUSED_TEXT + " Your SMS units are safe." }, { status: 503 });

  // Only the template id comes from the browser. The text is built here.
  let templateId = "";
  try {
    const body: any = await request.json();
    templateId = typeof body?.templateId === "string" ? body.templateId : "";
  } catch {
    templateId = "";
  }
  if (!templateId) {
    return NextResponse.json({ error: "Choose a message first." }, { status: 400 });
  }

  const { data: tpl } = await admin
    .from("sms_templates")
    .select("body")
    .eq("id", templateId)
    .eq("active", true)
    .maybeSingle();
  if (!tpl || !tpl.body) {
    return NextResponse.json(
      { error: "That message is no longer available. Reload the page and choose again." },
      { status: 400 }
    );
  }

  const vars = await getVendorVars(admin, user.id);
  const rawBody = String(tpl.body);
  const miss = missingFor(rawBody, vars);
  if (miss) {
    return NextResponse.json({ error: MISSING_TEXT[miss] }, { status: 400 });
  }
  const message = fillTemplate(rawBody, vars);
  const parts = countParts(message);
  if (message.length === 0 || parts > 10) {
    return NextResponse.json(
      { error: "This message cannot be sent. Contact the admin." },
      { status: 400 }
    );
  }

  const phones: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("vendor_contacts")
      .select("phone")
      .eq("vendor_id", user.id)
      .order("id")
      .range(from, from + 999);
    if (error) {
      return NextResponse.json({ error: "Could not load your contacts." }, { status: 500 });
    }
    const list = data ?? [];
    for (const c of list) phones.push(c.phone as string);
    if (list.length < 1000) break;
  }
  if (phones.length === 0) {
    return NextResponse.json({ error: "You have no contacts yet." }, { status: 400 });
  }

  const units = parts * phones.length;
  const { data: reserved, error: reserveError } = await admin.rpc("sms_reserve", {
    p_vendor: user.id,
    p_message: message,
    p_phones: phones,
    p_units: units,
  });
  if (reserveError || !reserved) {
    const text = reserveError?.message ?? "";
    const friendly =
      text.indexOf("Not enough SMS units") !== -1
        ? "Not enough SMS units. You need " + units + " units for this message."
        : "Could not start the campaign. Try again.";
    return NextResponse.json({ error: friendly, needed: units }, { status: 400 });
  }
  const campaignId = String(reserved);

  let unitsUsed = 0;
  let sent = 0;
  let invalid = 0;
  let failed = 0;
  const failedRefs: string[] = [];
  const invalidRows: { ref: string; reason: string }[] = [];
  const providers = new Set<string>();

  for (let start = 0; start < phones.length; start += BATCH_SIZE) {
    const slice = phones.slice(start, start + BATCH_SIZE);
    const items = slice.map((phone, j) => ({
      recipient: phone,
      ref: campaignId + ":" + (start + j + 1),
    }));
    const result = await sendBatch(items, message, parts);
    if (!result.ok) {
      console.error("SMS batch failed:", result.error);
      failed += slice.length;
      for (const it of items) failedRefs.push(it.ref);
      continue;
    }
    providers.add(result.provider);
    unitsUsed += result.unitsUsed;
    sent += result.sent;
    invalid += result.invalid.length;
    for (const row of result.invalid) invalidRows.push(row);
  }

  for (let i = 0; i < failedRefs.length; i += 100) {
    await admin
      .from("sms_messages")
      .update({ status: "failed", error: "Not sent" })
      .in("ref", failedRefs.slice(i, i + 100));
  }
  for (const row of invalidRows) {
    await admin
      .from("sms_messages")
      .update({ status: "invalid", error: row.reason })
      .eq("ref", row.ref);
  }
  await admin
    .from("sms_messages")
    .update({ status: "submitted" })
    .eq("campaign_id", campaignId)
    .eq("status", "pending");

  const finalStatus = sent === 0 ? "failed" : failed > 0 ? "partial" : "completed";
  await admin.rpc("sms_finalize", {
    p_campaign: campaignId,
    p_units_used: unitsUsed,
    p_status: finalStatus,
  });

  const provider =
    providers.size === 0
      ? null
      : providers.size === 1
        ? Array.from(providers)[0]
        : "mixed";
  if (provider) {
    await admin.from("sms_campaigns").update({ provider }).eq("id", campaignId);
  }

  if (sent === 0) {
    return NextResponse.json(
      {
        error:
          "SMS could not be sent right now. Your units were refunded. Try again shortly.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    campaignId,
    recipients: phones.length,
    sent,
    invalid,
    failed,
    unitsCharged: unitsUsed,
  });
}

// END OF FILE
