import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { sendSms } from "@/lib/sms/provider";
import { buildAlertMessage } from "@/lib/ussd/billing";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const UUID = /^[0-9a-fA-F-]{36}$/;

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

// 233XXXXXXXXX, or "" when not a valid Ghana number
function toIntl(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length === 12) return d;
  if (d.charAt(0) === "0" && d.length === 10) return "233" + d.slice(1);
  if (d.length === 9) return "233" + d;
  return "";
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  }

  let vendor = "";
  try {
    const body: any = await request.json();
    vendor = String(body?.vendor ?? "").trim();
  } catch {
    vendor = "";
  }
  if (!UUID.test(vendor)) {
    return NextResponse.json({ ok: false, error: "Invalid vendor." }, { status: 400 });
  }

  const { data: p } = await admin
    .from("profiles")
    .select("phone, vendor_id")
    .eq("id", vendor)
    .maybeSingle();
  if (!p) {
    return NextResponse.json({ ok: false, error: "Vendor not found." }, { status: 404 });
  }
  const phone = toIntl(String(p.phone || ""));
  if (!phone) {
    return NextResponse.json({ ok: false, error: "This vendor has no valid phone number." });
  }

  const { data: bal } = await admin.rpc("ussd_balance_of", { p_vendor: vendor });
  const balance = typeof bal === "number" ? bal : 0;

  const { data: s } = await admin
    .from("ussd_settings")
    .select("low_alert_message, ussd_code")
    .eq("id", 1)
    .maybeSingle();

  const message = buildAlertMessage(
    s && s.low_alert_message ? String(s.low_alert_message) : "",
    balance,
    String(p.vendor_id || ""),
    s && s.ussd_code ? String(s.ussd_code) : "*426*240#"
  );

  const ok = await sendSms(phone, message, "ussdrem-" + vendor + "-" + Date.now());
  await admin.from("ussd_low_alerts").upsert(
    {
      vendor_id: vendor,
      alerted_at: new Date().toISOString(),
      balance,
      sent: ok,
      manual: true,
    },
    { onConflict: "vendor_id" }
  );

  if (!ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "The SMS could not be sent. Check the SMS provider setting and balances.",
      },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, balance });
}

// END OF FILE
