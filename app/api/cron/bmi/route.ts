import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { brosoleenBalance, brosoleenCatalog } from "@/lib/suppliers/brosoleen";
import { bmiSettings, runBmi, saveBmiBalance } from "@/lib/suppliers/bmi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every minute (pg_cron): MTN orders queued too long get their instant package. Needs the private token.
export async function POST(request: Request) {
  const admin: any = createAdminClient();
  const given = request.headers.get("x-msp-cron") || "";
  const { data } = await admin.from("msp_settings").select("key, value").in("key", ["cron_token", "bmi_prices"]);
  const get = (k: string) => String(((data || []) as any[]).find((r) => r.key === k)?.value || "");
  const token = get("cron_token");
  if (!token || given.length < 20 || given !== token) return NextResponse.json({ error: "Not allowed." }, { status: 401 });

  // Read Brosoleen's list when asked to (buys nothing)
  if (get("bmi_prices") === "run") {
    const [c, b]: any[] = await Promise.all([brosoleenCatalog(), brosoleenBalance()]);
    const rows = [{ key: "bmi_prices", value: new Date().toISOString() + " " + (c.ok ? "read" : c.message) + " balance " + (b.ok ? b.cedis : b.message) }];
    if (c.ok) rows.push({ key: "brosoleen_catalog", value: JSON.stringify(c.raw).slice(0, 60000) });
    await admin.from("msp_settings").upsert(rows, { onConflict: "key" });
  }
  const s = await bmiSettings(admin);
  if (s.vendor && s.scale.length && new Date().getUTCMinutes() % 2 === 0) await saveBmiBalance(admin);
  const out = await runBmi(admin);
  if (out.sent || out.note) console.log("bmi run", JSON.stringify(out));
  return NextResponse.json({ ok: true, ...out });
}

// END OF FILE
