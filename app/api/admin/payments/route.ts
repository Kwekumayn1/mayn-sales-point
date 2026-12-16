import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { payswitchReady, payswitchStatus, forgetProviderCache, activeProvider } from "@/lib/payments/payswitch";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";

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
    const { data } = await admin.from("msp_settings").select("value").eq("key", "payment_provider").maybeSingle();
    const { data: recent } = await admin
      .from("payswitch_tx")
      .select("transaction_id, reference, kind, amount, payer, status, created_at")
      .order("created_at", { ascending: false })
      .limit(15);
    return NextResponse.json({
      chosen: (data && data.value) || "moolre",
      active: await activeProvider(),
      ready: payswitchReady(),
      setup: setup(),
      recent: recent || [],
    });
  }

  if (action === "set") {
    const want = body.provider === "payswitch" ? "payswitch" : "moolre";
    if (want === "payswitch" && !payswitchReady()) {
      return NextResponse.json(
        { error: "Add PAYSWITCH_MERCHANT_ID, PAYSWITCH_API_USER and PAYSWITCH_API_KEY in Vercel first, then redeploy." },
        { status: 400 }
      );
    }
    const { error } = await admin.from("msp_settings").upsert({ key: "payment_provider", value: want }, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    forgetProviderCache();
    return NextResponse.json({ ok: true, chosen: want });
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

  // Re-check PaySwitch payments of the last 2 days that are not settled yet
  if (action === "sweep") {
    const since = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
    const { data: rows } = await admin
      .from("payswitch_tx")
      .select("transaction_id, reference, status")
      .in("status", ["started", "pending"])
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
  
