import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { sendBatch, smsStopped } from "@/lib/sms/provider";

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

// 233XXXXXXXXX, or "" when not a valid Ghana number
function normalizePhone(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length === 12) return d;
  if (d.charAt(0) === "0" && d.length === 10) return "233" + d.slice(1);
  if (d.length === 9) return "233" + d;
  return "";
}

function getAdmin(): any {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createAdminClient(url, serviceKey, {
    auth: { persistSession: false },
  });
}

// Only admins may use this route
async function requireAdmin(): Promise<{ admin: any; userId: string } | null> {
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
  return { admin, userId: user.id };
}

type VendorRow = {
  id: string;
  name: string;
  vendorId: string;
  phone: string; // normalized, or "" when missing or invalid
  hasRaw: boolean;
  blocked: boolean;
  first: boolean; // 1st-level vendor (no upline vendor, not a team member)
};

type Group = "all" | "first";
const GROUP_TAG = "[1st vendors] ";

async function loadVendors(admin: any): Promise<VendorRow[]> {
  const out: VendorRow[] = [];
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("profiles")
      .select("id, full_name, phone, vendor_id, blocked, role, parent_vendor_id, team_role")
      .order("id")
      .range(from, from + 999);
    if (error) break;
    const list = data ?? [];
    for (const p of list as any[]) rows.push(p);
    if (list.length < 1000) break;
  }
  // 1st-level vendors: same rule as the site's vendor levels. Worked out on
  // every load, so new 1st vendors join this group automatically.
  const roleOf: Record<string, string> = {};
  for (const p of rows) roleOf[String(p.id)] = String(p.role || "");
  for (const p of rows) {
      const raw = p.phone ? String(p.phone).trim() : "";
      const parentRole = p.parent_vendor_id ? roleOf[String(p.parent_vendor_id)] || "" : "";
      const first =
        p.role === "vendor" &&
        !p.team_role &&
        (!p.parent_vendor_id || parentRole === "admin" || parentRole === "super_admin");
      out.push({
        id: String(p.id),
        name: p.full_name ? String(p.full_name).trim() : "",
        vendorId: p.vendor_id ? String(p.vendor_id) : "",
        phone: raw ? normalizePhone(raw) : "",
        hasRaw: raw.length > 0,
        blocked: p.blocked === true,
        first,
      });
  }
  return out;
}

// Unique numbers of vendors who are not blocked
function audience(vendors: VendorRow[], group: Group = "all"): string[] {
  const seen = new Set<string>();
  for (const v of vendors) {
    if (v.blocked || !v.phone) continue;
    if (group === "first" && !v.first) continue;
    seen.add(v.phone);
  }
  return Array.from(seen);
}

export async function GET() {
  const ctx = await requireAdmin();
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  }
  const vendors = await loadVendors(ctx.admin);
  const numbers = audience(vendors);

  const noNumber = vendors.filter((v) => !v.blocked && !v.phone).length;
  const firsts = vendors.filter((v) => v.first);
  const firstNumbers = audience(vendors, "first");
  const firstMembers = firsts
    .slice()
    .sort((a, b) => (parseInt(b.vendorId, 10) || 0) - (parseInt(a.vendorId, 10) || 0))
    .map((v) => ({
      vendorId: v.vendorId,
      name: v.name,
      phone: v.phone ? "0" + v.phone.slice(3) : "",
      blocked: v.blocked,
    }));
  const blocked = vendors.filter((v) => v.blocked).length;

  // Newest accounts have the highest vendor IDs
  const latest = vendors
    .slice()
    .sort((a, b) => (parseInt(b.vendorId, 10) || 0) - (parseInt(a.vendorId, 10) || 0))
    .slice(0, 30)
    .map((v) => ({
      vendorId: v.vendorId,
      name: v.name,
      phone: v.phone ? "0" + v.phone.slice(3) : "",
      blocked: v.blocked,
    }));

  const { data: recent } = await ctx.admin
    .from("sms_broadcasts")
    .select("id, message, recipient_count, sent_count, failed_count, provider, is_test, created_at")
    .order("created_at", { ascending: false })
    .limit(10);

  return NextResponse.json({
    ok: true,
    accounts: vendors.length,
    withNumber: numbers.length,
    noNumber,
    blocked,
    latest,
    firstTotal: firsts.length,
    firstWithNumber: firstNumbers.length,
    firstNoNumber: firsts.filter((v) => !v.blocked && !v.phone).length,
    firstMembers,
    recent: recent ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await requireAdmin();
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  }
  const admin = ctx.admin;

  const hasMoolre = !!(process.env.MOOLRE_VAS_KEY && process.env.MOOLRE_SMS_SENDER);
  const hasMayn = !!process.env.MAYNDATA_API_KEY;
  if (!hasMoolre && !hasMayn) {
    return NextResponse.json(
      { ok: false, error: "No SMS provider is set up." },
      { status: 500 }
    );
  }

  if (await smsStopped()) return NextResponse.json({ ok: false, error: "SMS is paused. Resume it on the SMS provider page first." }, { status: 503 });

  let message = "";
  let testNumber = "";
  let group: Group = "all";
  try {
    const body: any = await request.json();
    group = body?.group === "first" ? "first" : "all";
    message = typeof body?.message === "string" ? body.message.trim() : "";
    testNumber = typeof body?.testNumber === "string" ? body.testNumber.trim() : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  if (!message) {
    return NextResponse.json({ ok: false, error: "Write a message first." }, { status: 400 });
  }
  const parts = countParts(message);
  if (parts > 10) {
    return NextResponse.json(
      { ok: false, error: "The message is too long." },
      { status: 400 }
    );
  }

  const isTest = testNumber !== "";
  let phones: string[] = [];
  if (isTest) {
    const n = normalizePhone(testNumber);
    if (!n) {
      return NextResponse.json(
        { ok: false, error: "That test number is not a valid Ghana number." },
        { status: 400 }
      );
    }
    phones = [n];
  } else {
    // Stops an accidental second broadcast right after the first
    const since = new Date(Date.now() - 60 * 1000).toISOString();
    const { data: recent } = await admin
      .from("sms_broadcasts")
      .select("id")
      .eq("is_test", false)
      .gte("created_at", since)
      .limit(1);
    if (recent && recent.length > 0) {
      return NextResponse.json(
        { ok: false, error: "A broadcast was just sent. Wait a minute before sending another." },
        { status: 429 }
      );
    }
    phones = audience(await loadVendors(admin), group);
    if (phones.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: group === "first" ? "No 1st vendor has a valid phone number yet." : "No vendor has a valid phone number yet.",
        },
        { status: 400 }
      );
    }
  }

  const broadcastId = randomUUID();
  await admin.from("sms_broadcasts").insert({
    id: broadcastId,
    admin_id: ctx.userId,
    message: (group === "first" ? GROUP_TAG : "") + message,
    recipient_count: phones.length,
    is_test: isTest,
  });

  let sent = 0;
  let failed = 0;
  const providers = new Set<string>();
  for (let start = 0; start < phones.length; start += BATCH_SIZE) {
    const slice = phones.slice(start, start + BATCH_SIZE);
    const items = slice.map((phone, j) => ({
      recipient: phone,
      ref: "bc:" + broadcastId + ":" + (start + j + 1),
    }));
    const result = await sendBatch(items, message, parts);
    if (!result.ok) {
      console.error("Broadcast batch failed:", result.error);
      failed += slice.length;
      continue;
    }
    providers.add(result.provider);
    sent += result.sent;
    failed += Math.max(slice.length - result.sent, 0);
  }

  const provider =
    providers.size === 0
      ? null
      : providers.size === 1
        ? Array.from(providers)[0]
        : "mixed";
  await admin
    .from("sms_broadcasts")
    .update({ sent_count: sent, failed_count: failed, provider })
    .eq("id", broadcastId);

  if (sent === 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Nothing could be sent. Check the SMS provider setting and your provider balances.",
      },
      { status: 502 }
    );
  }
  return NextResponse.json({
    ok: true,
    recipients: phones.length,
    sent,
    failed,
    provider,
    test: isTest,
    group,
  });
}

// END OF FILE
