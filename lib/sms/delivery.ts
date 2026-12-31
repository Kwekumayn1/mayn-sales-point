// What really happened to each SMS sent through Moolre. "Accepted" by Moolre is not the same as
// "reached the phone", so every message carries its own reference and Moolre is asked later.
// Table sms_delivery (server only). The words of the message are never stored here.
import { createAdminClient } from "@/lib/supabase/admin";

const URLS = ["https://api.moolre.com/open/sms/status", "https://api.moolre.com/open/sms/query"];

export async function trackSms(rows: { ref: string; label: string; phone: string }[]): Promise<void> {
  try {
    const admin: any = createAdminClient();
    const { error } = await admin.from("sms_delivery").insert(rows);
    if (error) console.log("sms delivery not saved", error.message);
  } catch (e: any) {
    console.log("sms delivery not saved", e && e.message);
  }
}

async function ask(refs: string[]): Promise<any[] | null> {
  for (const url of URLS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-VASKEY": process.env.MOOLRE_VAS_KEY as string },
        body: JSON.stringify({ type: 5, ref: refs }),
        cache: "no-store",
        signal: ctrl.signal,
      });
      const j: any = await res.json().catch(() => null);
      if (j && String(j.status) === "1" && Array.isArray(j.data)) {
        console.log("moolre delivery", j.code, JSON.stringify(j.data).slice(0, 400));
        return j.data;
      }
      console.log("moolre delivery: no list", url.split("/").pop(), res.status, j && j.code, j && j.message);
    } catch (e: any) {
      console.log("moolre delivery failed", e && e.message);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// Asks about messages that are due (read-only at Moolre): each minute at first, then less often,
// for two days. Returns how many were asked about.
export async function checkDeliveries(admin: any, all = false): Promise<number> {
  if (!process.env.MOOLRE_VAS_KEY) return 0;
  let q = admin.from("sms_delivery").select("ref, checks, created_at").not("next_check", "is", null);
  if (!all) q = q.lte("next_check", new Date().toISOString());
  const { data } = await q.order("next_check", { ascending: true }).limit(100);
  const rows: any[] = data || [];
  if (!rows.length) return 0;
  const found = await ask(rows.map((r) => r.ref));
  const byRef: Record<string, any> = {};
  for (const f of found || []) if (f && f.ref) byRef[String(f.ref)] = f;
  const now = Date.now();
  await Promise.all(
    rows.map((r) => {
      const f = byRef[r.ref];
      const checks = Number(r.checks || 0) + 1;
      const old = now - Date.parse(r.created_at) > 2 * 86400000;
      const final = !!f && Number(f.status) >= 2;
      const wait = checks < 5 ? 1 : checks < 12 ? 10 : 180; // minutes
      const save: any = {
        checks,
        checked_at: new Date(now).toISOString(),
        next_check: final || old ? null : new Date(now + wait * 60000).toISOString(),
      };
      if (f) {
        save.status = Number(f.status);
        save.sent = Number(f.sent);
        save.delivered = Number(f.delivered);
      }
      return admin.from("sms_delivery").update(save).eq("ref", r.ref);
    })
  );
  return rows.length;
}

// What Moolre says about the sender name and the SMS account (reads only, sends nothing)
export async function smsAccountCheck(): Promise<string> {
  const out: string[] = [];
  const senderid = process.env.MOOLRE_SMS_SENDER;
  for (const body of [{ type: 1, senderid }, { type: 2 }]) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(URLS[0], {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-VASKEY": process.env.MOOLRE_VAS_KEY as string },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: ctrl.signal,
      });
      out.push("type " + body.type + ": " + (await res.text()).slice(0, 700));
    } catch (e: any) {
      out.push("type " + body.type + ": no answer " + (e && e.message));
    } finally {
      clearTimeout(timer);
    }
  }
  return new Date().toISOString() + " sender " + senderid + "\n" + out.join("\n");
}

// END OF FILE
