// WhatsApp through Moolre. WhatsApp only allows approved templates; {{1}}, {{2}}... are filled in.
// Its key (MOOLRE_WHATSAPP_KEY) belongs to the WhatsApp service, not to the SMS one.
import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const BASE = "https://api.moolre.com/open/whatsapp/";

export type WaTemplate = { name: string; language: string; status: string; placeholders: string[] };
type Reply = { ok: boolean; json: any; message: string };

export function whatsappMissing(): boolean {
  return !process.env.MOOLRE_WHATSAPP_KEY;
}

// Master pause (msp_settings wa_paused). WhatsApp stays paused unless the admin has resumed it
// ("off"), so nothing reaches Moolre until the service is activated there.
let pauseCache: { paused: boolean; at: number } | null = null;
export async function whatsappPaused(): Promise<boolean> {
  if (pauseCache && Date.now() - pauseCache.at < 20000) return pauseCache.paused;
  let paused = true;
  try {
    const { data } = await (createAdminClient() as any).from("msp_settings").select("value").eq("key", "wa_paused").maybeSingle();
    paused = !(data && data.value === "off");
  } catch {
    paused = true;
  }
  pauseCache = { paused, at: Date.now() };
  return paused;
}
export function forgetWhatsappPause() {
  pauseCache = null;
}

async function call(path: string, body?: any): Promise<Reply> {
  if (whatsappMissing()) return { ok: false, json: null, message: "MOOLRE_WHATSAPP_KEY is not in Vercel yet." };
  if (await whatsappPaused()) return { ok: false, json: null, message: "WhatsApp is paused." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(BASE + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-API-VASKEY": process.env.MOOLRE_WHATSAPP_KEY as string },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: ctrl.signal,
    });
    const j: any = await res.json().catch(() => null);
    const said = j ? [j.code, Array.isArray(j.message) ? j.message.join(" ") : j.message].filter(Boolean).join(" ") : "HTTP " + res.status;
    console.log("moolre whatsapp", path, res.status, said, j && JSON.stringify({ error: j.error, meta: j.meta }).slice(0, 300));
    return { ok: !!j && String(j.status) === "1", json: j, message: said };
  } catch (e: any) {
    console.log("moolre whatsapp", path, "no answer", e && e.message);
    return { ok: false, json: null, message: "Moolre did not answer." };
  } finally {
    clearTimeout(timer);
  }
}

export async function waTemplates(): Promise<{ ok: boolean; message: string; list: WaTemplate[] }> {
  const r = await call("template");
  const list = (r.json && Array.isArray(r.json.data) ? r.json.data : []).map((t: any) => {
    // The numbers may be on the template itself or on its parts
    const parts = [t, ...(Array.isArray(t.components) ? t.components : [])];
    const holes = parts.map((p: any) => p && p.placeholders).find((p: any) => Array.isArray(p) && p.length) || [];
    return {
      name: String(t.name || ""),
      language: String(t.language || "en"),
      status: String(t.status || "").toUpperCase(),
      placeholders: holes.map(String),
    };
  });
  return { ok: r.ok, message: r.message, list };
}

// phone: 0XXXXXXXXX. true only when Moolre accepted it.
export async function sendWhatsapp(phone: string, template: string, language: string, values: string[], label: string): Promise<{ ok: boolean; message: string }> {
  const ref = randomUUID();
  const to = "233" + phone.replace(/\D/g, "").slice(-9);
  const r = await call("send", {
    template_name: template,
    language: language || "en",
    messages: [{ recipient: to, ref, placeholders: values }],
  });
  if (r.ok) {
    try {
      await (createAdminClient() as any).from("wa_messages").insert({ ref, label, phone: to, template });
    } catch {
      // only the record is missing, the message went
    }
  }
  return { ok: r.ok, message: r.message };
}

// Asks Moolre what happened to the latest messages (reads only)
export async function checkWhatsapp(admin: any): Promise<void> {
  const { data } = await admin
    .from("wa_messages")
    .select("ref, status")
    .gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  const open = ((data || []) as any[]).filter((m) => m.status !== "read" && m.status !== "failed");
  if (!open.length) return;
  const r = await call("status", { ref: open.map((m) => m.ref) });
  const got: any[] = r.json && Array.isArray(r.json.data) ? r.json.data : [];
  await Promise.all(
    got
      .filter((g) => g && g.ref && g.status)
      .map((g) =>
        admin.from("wa_messages").update({ status: String(g.status).toLowerCase(), checked_at: new Date().toISOString() }).eq("ref", String(g.ref))
      )
  );
}

// A WhatsApp copy of the after-purchase message, only when the admin has switched it on.
// {{1}} order number, {{2}} vendor's number, {{3}} private code. The SMS still goes as before.
export async function paidWhatsapp(admin: any, payer: string, order: string, vendorPhone: string, code: string): Promise<void> {
  try {
    if (whatsappMissing() || (await whatsappPaused())) return;
    const { data } = await admin.from("msp_settings").select("key, value").in("key", ["wa_paid_on", "wa_paid_template"]);
    const get = (k: string) => String(((data || []) as any[]).find((x) => x.key === k)?.value || "");
    if (get("wa_paid_on") !== "on" || !get("wa_paid_template")) return;
    const [name, language] = get("wa_paid_template").split("|");
    const r = await sendWhatsapp(payer, name, language, [order, vendorPhone || "your vendor", code || "none"], "paid-" + order);
    console.log("paid WhatsApp", order, r.ok ? "accepted" : r.message);
  } catch (e: any) {
    console.log("paid WhatsApp failed", order, e && e.message);
  }
}

// END OF FILE
