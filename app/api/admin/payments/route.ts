import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { payswitchReady, payswitchStatus, forgetProviderCache, activeProvider, providerKey } from "@/lib/payments/payswitch";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";
import { paystackReady, paystackMode, paystackKeyTest } from "@/lib/payments/paystack";
import { yebeckReady, yebeckMode, yebeckWebhookReady, yebeckKeyTest } from "@/lib/payments/yebeck";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function isAdmin() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return !!data && (data.role === "admin" || data.role === "super_admin");
}

// Which settings are present (never their values)
function setup() {
  return {
    merchant: !!process.env.PAYSWITCH_MERCHANT_ID,
    user: !!process.env.PAYSWITCH_API_USER,
    key: !!process.env.PAYSWITCH_API_KEY,
    test: process.env.PAYSWITCH_TEST === "true",
    site: !!process.env.SITE_URL,
    paystackKey: paystackReady(),
    paystackMode: paystackMode(),
    yebeckMode: yebeckMode(),
    yebeckWebhook: yebeckWebhookReady(),
  };
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = String(body.action || "");
  const admin: any = createAdminClient();

  if (action === "get") {
    forgetProviderCache();
    const { data: recent } = await admin
      .from("payswitch_tx")
      .select("transaction_id, reference, kind, amount, payer, status, created_at")
      .order("created_at", { ascending: false })
      .limit(15);
    return NextResponse.json({
      // Which provider each channel uses right now
      web: await activeProvider("web"),
      ussd: await activeProvider("ussd"),
      ready: payswitchReady(),
      paystackReady: paystackReady(),
      yebeckReady: yebeckReady() && !!process.env.SITE_URL,
      setup: setup(),
      recent: recent || [],
    });
  }

  // Set the provider for web payments and/or USSD prompts:
  // { web: "moolre" | "payswitch" | "paystack", ussd: same } (either may be left out)
  if (action === "set") {
    const rows: { key: string; value: string }[] = [];
    for (const ch of ["web", "ussd"] as const) {
      if (body[ch] === undefined) continue;
      const want = body[ch] === "payswitch" ? "payswitch" : body[ch] === "paystack" ? "paystack" : body[ch] === "yebeck" ? "yebeck" : "moolre";
      if (want === "yebeck" && !(yebeckReady() && process.env.SITE_URL)) {
        return NextResponse.json(
          { error: "Yebeck needs a LIVE key (ybk_live_...) in YEBECK_SECRET_KEY on Vercel, then redeploy. A test key never takes real money, so it cannot be switched on." },
          { status: 400 }
        );
      }
      if (want === "paystack" && !paystackReady()) {
        return NextResponse.json({ error: "Add PAYSTACK_SECRET_KEY (or PAYSTACK_LIVE_SECRET_KEY) in Vercel first, then redeploy." }, { status: 400 });
      }
      if (want === "payswitch" && !payswitchReady()) {
        return NextResponse.json(
          { error: "Add PAYSWITCH_MERCHANT_ID, PAYSWITCH_API_USER and PAYSWITCH_API_KEY in Vercel first, then redeploy." },
          { status: 400 }
        );
      }
      rows.push({ key: providerKey(ch), value: want });
    }
    if (rows.length === 0) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
    const { error } = await admin.from("msp_settings").upsert(rows, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    forgetProviderCache();
    return NextResponse.json({ ok: true, web: await activeProvider("web"), ussd: await activeProvider("ussd") });
  }

  // Are the PaySwitch keys accepted? Asks for a transaction that does not exist.
  if (action === "test") {
    if (!payswitchReady()) return NextResponse.json({ error: "PaySwitch settings are missing in Vercel." }, { status: 400 });
    const st = await payswitchStatus("000000000001");
    if (!st.ok) return NextResponse.json({ ok: false, text: st.error || "No answer from PaySwitch." });
    // We ask for a made-up transaction on purpose. "Transaction not found"
    // means PaySwitch accepted the keys and looked for it: that is a pass.
    const why = st.reason + " " + st.status;
    const notFound = /not\s*found/i.test(why);
    const refused = !notFound && (/denied|invalid|credential|unauthori[sz]ed|not set/i.test(why) || ["600", "979"].indexOf(st.code) !== -1);
    return NextResponse.json({
      ok: !refused,
      text: refused
        ? "PaySwitch refused the keys (" + st.code + " " + st.reason + "). Check the merchant ID, API user and API key."
        : "Keys accepted. PaySwitch answered: " + (st.code || "-") + " " + (st.reason || st.status) + (notFound ? " (expected: the test uses a made-up transaction)." : "."),
    });
  }

  // Is the Paystack secret key accepted? (reads your balance, changes nothing)
  if (action === "test_paystack") {
    if (!paystackReady()) return NextResponse.json({ error: "PAYSTACK_SECRET_KEY (or PAYSTACK_LIVE_SECRET_KEY) is missing in Vercel." }, { status: 400 });
    return NextResponse.json(await paystackKeyTest());
  }

  // Is the Yebeck key accepted? (reads your balance, changes nothing)
  if (action === "test_yebeck") return NextResponse.json(await yebeckKeyTest());

  // Re-check PaySwitch, Paystack and Yebeck payments of the last 2 days that are not settled yet
  if (action === "sweep") {
    const since = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
    const { data: rows } = await admin
      .from("payswitch_tx")
      .select("transaction_id, reference, status")
      .in("status", ["started", "pending", "otp"])
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(10);
    const results: string[] = [];
    for (const r of rows || []) {
      const out = await checkTransaction(r);
      results.push(r.reference + ": " + out);
    }
    return NextResponse.json({ ok: true, checked: results.length, results });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

// END OF FILE
  
