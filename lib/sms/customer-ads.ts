// Sends the customer ads the admin started, a part every minute, until all are gone.
// Each customer is claimed before sending, so nobody gets the same ad twice.
import { sendBatch } from "@/lib/sms/provider";
import { moolreSmsBalance } from "@/lib/sms/moolre-balance";

const PART = 50;

export async function sendCustomerAds(admin: any, timeMs = 12000): Promise<number> {
  const { data: ads } = await admin.from("customer_ads").select("id").eq("state", "sending").limit(1);
  const ad = ads && ads[0];
  if (!ad) return 0;
  const started = Date.now();
  let sent = 0;
  const pause = (note: string) => admin.from("customer_ads").update({ state: "paused", note }).eq("id", ad.id).eq("state", "sending");
  while (Date.now() - started < timeMs) {
    const { data: next } = await admin
      .from("customer_ad_items")
      .select("n")
      .eq("ad_id", ad.id)
      .eq("state", "queued")
      .order("n")
      .limit(PART);
    if (!next || !next.length) {
      await admin.from("customer_ads").update({ state: "done", note: null }).eq("id", ad.id).eq("state", "sending");
      break;
    }
    const bal = await moolreSmsBalance();
    if (bal.ok && Number(bal.balance) < next.length) {
      await pause("Your SMS credit is " + bal.balance + ". Top up, then tap Continue.");
      break;
    }
    // Stopped by the admin while this was running?
    const { data: still } = await admin.from("customer_ads").select("state").eq("id", ad.id).maybeSingle();
    if (!still || still.state !== "sending") break;
    const { data: mine } = await admin
      .from("customer_ad_items")
      .update({ state: "sending" })
      .eq("ad_id", ad.id)
      .in("n", next.map((x: any) => x.n))
      .eq("state", "queued")
      .select("n, phone, message");
    if (!mine || !mine.length) break;
    const r = await sendBatch(mine.map((m: any) => ({ recipient: m.phone, ref: "ad:" + ad.id + ":" + m.n, message: m.message })), "", 1);
    const mark = (state: string) =>
      admin
        .from("customer_ad_items")
        .update({ state, done_at: new Date().toISOString() })
        .eq("ad_id", ad.id)
        .in("n", mine.map((m: any) => m.n));
    if (r.ok) {
      await mark("sent");
      sent += mine.length;
      continue;
    }
    if (/could not be confirmed/i.test(r.error)) {
      // They may have gone out, so they are never sent again
      await mark("unsure");
      await pause("Moolre did not answer for " + mine.length + " customers. They are not sent again. Tap Continue for the rest.");
    } else {
      await mark("queued");
      await pause("Not sent: " + r.error + ". Tap Continue to try again.");
    }
    break;
  }
  if (sent) console.log("customer ad", ad.id, sent, "sent");
  return sent;
}

// END OF FILE
