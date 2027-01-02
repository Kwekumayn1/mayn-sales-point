// MTN orders that stay QUEUED at Justice too long are served with an instant MTN package (BMI) from
// Brosoleen: cancel at Justice (the money returns to our Justice wallet), then buy the package that the
// admin chose for that size. The order keeps its number, price and profits. The replacement is usually
// a smaller size, so it is saved in bmi_sends and shown to the vendor.
//
// Money safety:
//  - nothing is cancelled unless the scale has a package, the day limit allows it and the Brosoleen
//    balance covers it, and Justice itself says the order is still QUEUED;
//  - one bmi_sends row per order, and the order is claimed first, so it can never be bought twice;
//  - if Brosoleen clearly refuses, the full order goes back to Justice and the automatic switch turns off;
//  - if nobody can tell whether Brosoleen took it, the order waits for the admin.
import { brosoleenBalance, telecelSettings } from "@/lib/suppliers/brosoleen";
import { buyParts, MAX_PARTS, partsText, saveParts, type Pack } from "@/lib/suppliers/bmi-parts";
import { beneficiaryOf, justiceCancelOrder, justiceGetOrder, justicePlaceOrder, normalizePhone, parseSizeGb } from "@/lib/suppliers/justice";
import { syncOne } from "@/lib/suppliers/dispatch";
import { OPEN_REFUND } from "@/lib/suppliers/queue-rules";
import { sendSms } from "@/lib/sms/provider";
import { ghanaLocal } from "@/lib/phone";

// One bought size: the packages sent for it, their total GB and total cost
export type ScaleRow = { gb: number; parts: Pack[]; send: number; cost: number };
export type BmiSettings = { on: boolean; minutes: number; dayLimit: number; since: string; note: string; customerSms: boolean; vendor: boolean; balance: number; scale: ScaleRow[] };

const KEYS = ["bmi_on", "bmi_minutes", "bmi_day_limit", "bmi_scale", "bmi_since", "bmi_note", "bmi_customer_sms", "bmi_vendor", "bmi_balance"];
const FIELDS =
  "id, order_number, vendor_id, status, product_name, variant_name, custom_field_values, supplier, supplier_status, supplier_order_id, supplier_message, queued_at, supplier_sent_at, created_at";

export async function bmiSettings(admin: any): Promise<BmiSettings> {
  const { data } = await admin.from("msp_settings").select("key, value").in("key", KEYS);
  const get = (k: string) => String(((data || []) as any[]).find((r) => r.key === k)?.value ?? "");
  return {
    on: get("bmi_on") === "on",
    minutes: Math.max(10, Number(get("bmi_minutes")) || 60),
    dayLimit: Math.max(0, Number(get("bmi_day_limit")) || 0),
    since: get("bmi_since"),
    note: get("bmi_note"),
    customerSms: get("bmi_customer_sms") === "on",
    vendor: get("bmi_vendor") === "on", // vendors may send it themselves from My Orders
    balance: Number(get("bmi_balance")) || 0, // last Brosoleen balance seen, only to hide what cannot be bought
    scale: cleanScale(get("bmi_scale")),
  };
}

// Only complete rows count: a size without a package is never touched
export function cleanScale(raw: any): ScaleRow[] {
  let list: any = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw || "[]");
    } catch {
      list = [];
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const out: ScaleRow[] = [];
  for (const r of Array.isArray(list) ? list : []) {
    const gb = Number(r && r.gb);
    const parts: Pack[] = (Array.isArray(r && r.parts) ? r.parts : []).map((p: any) => ({ net: Number(p && p.net), gb: Number(p && p.gb), cost: round(Number(p && p.cost)) }));
    const good = parts.length > 0 && parts.length <= MAX_PARTS && parts.every((p) => Number.isInteger(p.net) && p.net > 0 && p.gb > 0 && p.gb <= 200 && p.cost > 0);
    if (gb > 0 && good && !out.some((x) => x.gb === gb)) {
      out.push({ gb, parts, send: round(parts.reduce((a, p) => a + p.gb, 0)), cost: round(parts.reduce((a, p) => a + p.cost, 0)) });
    }
  }
  return out.sort((a, b) => a.gb - b.gb);
}

const sentPatch = (id: string | null) => ({
  supplier: "brosoleen", supplier_status: "sent", supplier_order_id: id, supplier_message: "PENDING", supplier_sent_at: new Date().toISOString(), queued_at: null,
});
const partPatch = (b: any) => ({
  supplier: "brosoleen", supplier_status: "review", supplier_order_id: b.firstId, queued_at: null,
  supplier_message: ("BMI partly sent: " + partsText(b.parts) + ". " + b.message + " Finish it under Instant MTN packages.").slice(0, 300),
});

// The admin finishes an order whose packages were only partly sent: buys only what is missing
export async function finishBmi(admin: any, orderId: string, unsureToo: boolean): Promise<BmiResult> {
  const skip = (note: string): BmiResult => ({ result: "skipped", note });
  const { data: o } = await admin.from("orders").select(FIELDS).eq("id", orderId).maybeSingle();
  const { data: rec } = await admin.from("bmi_sends").select("state, from_gb, to_gb").eq("order_id", orderId).maybeSingle();
  if (!o || !rec || rec.state !== "part" || o.supplier !== "brosoleen" || o.supplier_status !== "review") return skip("Nothing is missing on this order.");
  const phone = beneficiaryOf(o.custom_field_values);
  const unit = (await telecelSettings(admin)).gbUnit;
  if (!phone || !unit) return skip("The number or the size of 1GB is missing.");
  const { data: parts } = await admin.from("bmi_parts").select("gb, cost, state").eq("order_id", orderId);
  const missing = ((parts || []) as any[]).filter((p) => p.state === "waiting" || p.state === "failed" || (unsureToo && p.state === "unsure"));
  if (!missing.length) return skip("Check the unsure package in Brosoleen first.");
  const cost = missing.reduce((a, p) => a + Number(p.cost), 0);
  const bal: any = await brosoleenBalance();
  if (!bal.ok) return skip("Brosoleen balance could not be read: " + bal.message);
  if (bal.cedis < cost) return skip("Brosoleen balance is GHS " + bal.cedis.toFixed(2) + ", the missing part costs GHS " + cost.toFixed(2) + ".");
  const { data: mine } = await admin.from("bmi_sends").update({ state: "started", created_at: new Date().toISOString(), done_at: null }).eq("order_id", orderId).eq("state", "part").select("order_id");
  if (!mine || !mine.length) return skip("This order is being finished right now.");
  await admin.from("orders").update({ supplier_status: "replacing", replace_started_at: new Date().toISOString() }).eq("id", orderId).eq("supplier_status", "review");
  const b = await buyParts(admin, { orderId, orderNumber: o.order_number, phone, unit, unsureToo });
  const done = b.all;
  await admin.from("orders").update({ ...(done ? sentPatch(b.firstId) : partPatch(b)), replace_started_at: null }).eq("id", orderId).eq("supplier_status", "replacing");
  await admin.from("bmi_sends").update({ state: done ? "sent" : "part", note: done ? "" : b.message.slice(0, 300), done_at: new Date().toISOString() }).eq("order_id", orderId);
  if (done && (await bmiSettings(admin)).customerSms) await tellCustomer(admin, o, Number(rec.from_gb), Number(rec.to_gb), phone);
  return done ? { result: "sent", note: "The missing part is sent." } : { result: "review", note: partsText(b.parts) + ". " + b.message };
}

async function put(admin: any, rows: Record<string, string>) {
  await admin.from("msp_settings").upsert(Object.entries(rows).map(([key, value]) => ({ key, value })), { onConflict: "key" });
}

// Spent since midnight (Ghana time is UTC). Unsure ones count as spent.
export async function bmiSpentToday(admin: any): Promise<number> {
  const day = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
  const { data } = await admin.from("bmi_sends").select("cost, state").gte("created_at", day).in("state", ["started", "sent", "part", "review"]);
  return ((data || []) as any[]).reduce((a, r) => a + Number(r.cost || 0), 0);
}

export const queuedSince = (o: any) => new Date(o.queued_at || o.supplier_sent_at || o.created_at).getTime();
const isQueued = (s: any) => /QUEUE/i.test(String(s || ""));

export type BmiResult = { result: "sent" | "skipped" | "back" | "review" | "failed"; note: string; stop?: boolean };

export async function sendBmi(admin: any, orderId: string, opts?: { now?: boolean; userId?: string; expect?: number }): Promise<BmiResult> {
  const skip = (note: string, stop = false): BmiResult => ({ result: "skipped", note, stop });
  const s = await bmiSettings(admin);
  const { data: o } = await admin.from("orders").select(FIELDS).eq("id", orderId).maybeSingle();
  if (!o) return skip("Order not found.");
  if ((o.supplier || "justice") !== "justice" || !/^mtn data$/i.test(String(o.product_name || "").trim())) return skip("Only normal MTN data orders.");
  if (o.supplier_status !== "sent" || !isQueued(o.supplier_message) || !o.supplier_order_id) return skip("This order is not queued at Justice.");
  const size = parseSizeGb(o.variant_name);
  const row = size ? s.scale.find((r) => r.gb === size) : null;
  if (!size || !row) return skip("No instant package is set for " + (size ? size + "GB" : "this size") + ".");
  if (opts && opts.expect && opts.expect !== row.send) return skip("The package for this size has just changed. Refresh the page and try again.");
  const phone = beneficiaryOf(o.custom_field_values);
  if (!phone) return skip("No valid number on this order.");
  if (!(opts && opts.now) && Date.now() - queuedSince(o) < s.minutes * 60000) return skip("Not queued long enough yet.");

  const { data: refund } = await admin.from("refund_requests").select("id").eq("order_id", o.id).in("status", OPEN_REFUND).limit(1);
  if (refund && refund.length) return skip("A refund is requested for this order.");

  const unit = (await telecelSettings(admin)).gbUnit;
  if (!unit) return skip("Save the size of 1GB in the Telecel settings first.", true);
  if ((await bmiSpentToday(admin)) + row.cost > s.dayLimit + 0.001) return skip("Today's limit of GHS " + s.dayLimit.toFixed(2) + " is reached.", true);
  const bal: any = await brosoleenBalance();
  if (!bal.ok) return skip("Brosoleen balance could not be read: " + bal.message, true);
  if (bal.cedis < row.cost) return skip("Brosoleen balance is GHS " + bal.cedis.toFixed(2) + ", this package costs GHS " + row.cost.toFixed(2) + ".", true);

  // Justice's own word, right now
  const oldId = String(o.supplier_order_id);
  const g: any = await justiceGetOrder(oldId);
  if (!g.ok) return skip("Could not reach Justice.", true);
  if (!isQueued(g.status)) {
    await syncOne(o);
    return skip("No longer queued (now " + (g.status || "unknown") + ").");
  }

  // One row per order. A refused cancel may be tried again after 30 minutes.
  const rec = {
    order_id: o.id, order_number: o.order_number, from_gb: size, to_gb: row.send, network_id: row.parts[0].net, cost: row.cost,
    state: "started", note: null as string | null, by_user: (opts && opts.userId) || null, created_at: new Date().toISOString(), done_at: null,
  };
  const { error: dup } = await admin.from("bmi_sends").insert(rec);
  if (dup) {
    const { data: again } = await admin
      .from("bmi_sends")
      .update(rec)
      .eq("order_id", o.id)
      .eq("state", "not_cancelled")
      .lt("created_at", new Date(Date.now() - 30 * 60000).toISOString())
      .select("order_id");
    if (!again || !again.length) return skip("Already tried for this order.");
  }
  const finish = (state: string, note: string) =>
    admin.from("bmi_sends").update({ state, note: note.slice(0, 300), done_at: new Date().toISOString() }).eq("order_id", o.id);

  const bad = await saveParts(admin, o.id, row.parts);
  if (bad) {
    await finish("not_cancelled", bad);
    return skip(bad, true);
  }

  const { data: claimed } = await admin
    .from("orders")
    .update({ supplier_status: "replacing", replace_started_at: new Date().toISOString() })
    .eq("id", o.id)
    .eq("supplier_status", "sent")
    .eq("supplier_order_id", oldId)
    .select("id");
  if (!claimed || !claimed.length) {
    await finish("not_cancelled", "The order was busy.");
    return skip("The order is being changed by someone else.");
  }
  const write = (patch: any) => admin.from("orders").update({ ...patch, replace_started_at: null }).eq("id", o.id).eq("supplier_status", "replacing");

  // 1) Cancel at Justice. Without a confirmed cancel, nothing is bought.
  const c: any = await justiceCancelOrder(oldId);
  if (c.outcome !== "cancelled") {
    const look: any = await justiceGetOrder(oldId);
    if (!(look.ok && /^CANCELL?ED$/i.test(String(look.status || "")))) {
      await write({ supplier_status: "sent" });
      await finish("not_cancelled", "Justice did not cancel: " + c.message);
      return skip("Justice did not cancel it: " + c.message);
    }
  }
  // From here the old Justice order is gone: if this stops midway, the admin must look
  await admin.from("orders").update({ supplier_order_id: null, supplier_message: "Cancelled at Justice, sending instant package" }).eq("id", o.id).eq("supplier_status", "replacing");

  // 2) Buy the packages, one by one
  const b = await buyParts(admin, { orderId: o.id, orderNumber: o.order_number, phone, unit });
  if (b.all) {
    await write(sentPatch(b.firstId));
    await finish("sent", "");
    console.log("bmi sent", o.order_number, size + "GB ->", row.send + "GB", row.cost);
    if (s.customerSms) await tellCustomer(admin, o, size, row.send, phone);
    return { result: "sent", note: row.send + "GB sent in place of " + size + "GB." };
  }
  if (!b.none) {
    await write(partPatch(b));
    await finish("part", b.message);
    return { result: "review", note: partsText(b.parts) + ". " + b.message, stop: true };
  }

  // 3) Brosoleen refused: the full order goes back to Justice
  const why = "Brosoleen refused: " + b.message;
  const hook = String(process.env.SITE_URL || "").replace(/\/+$/, "");
  const j: any = await justicePlaceOrder({ phone, size, network: "MTN", callback: hook ? hook + "/api/justice/webhook" : undefined });
  if (j.outcome === "sent") {
    await write({ supplier_status: "sent", supplier_order_id: j.id, supplier_message: j.status, supplier_sent_at: new Date().toISOString(), queued_at: null });
    await finish("back", why);
    return { result: "back", note: why + " The order is back at Justice.", stop: true };
  }
  if (j.outcome === "rejected") {
    // Paid and not sent: the normal automatic sending picks it up when Justice can take it
    await write({ supplier_status: "failed", supplier_message: j.message, status: "paid" });
    await finish("failed", why + " Justice: " + j.message);
    return { result: "failed", note: why + " Justice also refused: " + j.message, stop: true };
  }
  await write({ supplier_status: "review", supplier_message: j.message + " Check Justice before sending again." });
  await finish("review", why + " Justice: " + j.message);
  return { result: "review", note: why + " " + j.message, stop: true };
}

// The balance is kept so vendors are only offered what can be bought
export async function saveBmiBalance(admin: any): Promise<void> {
  const b: any = await brosoleenBalance();
  if (b.ok) await put(admin, { bmi_balance: String(b.cedis) });
}

// What vendors may send right now: bought size -> BMI size
export async function bmiOffer(admin: any): Promise<{ minutes: number; packs: Record<string, number> }> {
  const s = await bmiSettings(admin);
  const packs: Record<string, number> = {};
  if (s.vendor && s.scale.length) {
    const left = Math.min(s.balance, s.dayLimit - (await bmiSpentToday(admin)));
    for (const r of s.scale) if (r.cost <= left + 0.001) packs[r.gb] = r.send;
  }
  return { minutes: s.minutes, packs };
}

// A vendor sends one of THEIR queued orders as BMI. Supplier names, prices and balances stay with the admin.
export async function vendorBmi(admin: any, p: { orderNumber: string; expect: number; userId: string }): Promise<{ ok: boolean; message: string }> {
  const later = "BMI is not available right now. The order is still in the normal queue. Please try again later.";
  const { data: o } = await admin.from("orders").select("id, vendor_id").eq("order_number", p.orderNumber).maybeSingle();
  if (!o || o.vendor_id !== p.userId) return { ok: false, message: "Order not found." };
  if (!(p.expect > 0)) return { ok: false, message: "Refresh the page and try again." };
  if (!(await bmiSettings(admin)).vendor) return { ok: false, message: later };
  const r = await sendBmi(admin, o.id, { userId: p.userId, expect: p.expect });
  console.log("vendor bmi", p.orderNumber, r.result, r.note);
  if (r.result === "sent") return { ok: true, message: p.expect + "GB BMI is on its way. Ask your customer to wait for all the SMS, then dial *124#." };
  if (r.result !== "skipped") {
    // Refused or unclear at the supplier: stop it for everyone until the admin has looked
    await put(admin, { bmi_on: "off", bmi_vendor: "off", bmi_note: r.note });
    return { ok: false, message: r.result === "review" ? "We could not confirm this BMI. The admin will check it. Please do not buy again for this number." : later };
  }
  if (r.stop) return { ok: false, message: later };
  if (/Justice did not cancel/.test(r.note)) return { ok: false, message: "This order cannot be switched right now. Nothing was changed. Please try again in 30 minutes." };
  return { ok: false, message: r.note.replace(/ at Justice/g, "") };
}

// Tells the person who paid what was sent. Within one SMS, and without naming MTN.
async function tellCustomer(admin: any, o: any, from: number, to: number, phone: string) {
  try {
    const { data: l } = await admin.from("paid_sms_log").select("phone").eq("order_number", o.order_number).maybeSingle();
    const payer = normalizePhone(l && l.phone) || phone;
    const { data: v } = await admin.from("profiles").select("phone").eq("id", o.vendor_id).maybeSingle();
    await sendSms("233" + payer.slice(1), customerText(from, to, phone, ghanaLocal(v && v.phone) || ""), "bmi-" + o.order_number);
  } catch (e: any) {
    console.log("bmi customer SMS failed", o.order_number, e && e.message);
  }
}

export function customerText(from: number, to: number, phone: string, vendor: string): string {
  return "Your " + from + "GB order to " + phone + " was delayed by the network, so " + to + "GB instant data was sent in its place." + (vendor ? " Questions? Call " + vendor + "." : "");
}

// Called every minute by the database timer
export async function runBmi(admin: any, timeMs = 35000): Promise<any> {
  // A change that stopped midway: nobody can tell what was bought, so the admin looks
  const { data: stuck } = await admin.from("bmi_sends").select("order_id").eq("state", "started").lt("created_at", new Date(Date.now() - 5 * 60000).toISOString()).limit(10);
  for (const r of (stuck || []) as any[]) {
    await admin
      .from("orders")
      .update({ supplier_status: "review", supplier_message: "Instant package stopped midway. Check Justice and Brosoleen before sending again.", replace_started_at: null })
      .eq("id", r.order_id)
      .eq("supplier_status", "replacing");
    const { data: bought } = await admin.from("bmi_parts").update({ state: "unsure" }).eq("order_id", r.order_id).eq("state", "buying").select("part");
    const { data: gone } = await admin.from("bmi_parts").select("part, txn_id").eq("order_id", r.order_id).in("state", ["sent", "delivered", "unsure"]);
    const partly = !!((bought && bought.length) || (gone && gone.length));
    if (partly) {
      const id = ((gone || []) as any[]).map((x) => x.txn_id).find(Boolean) || null;
      await admin.from("orders").update({ supplier: "brosoleen", supplier_order_id: id }).eq("id", r.order_id).eq("supplier_status", "review");
    }
    await admin.from("bmi_sends").update({ state: partly ? "part" : "review", note: "Stopped midway", done_at: new Date().toISOString() }).eq("order_id", r.order_id).eq("state", "started");
  }

  const s = await bmiSettings(admin);
  if (!s.on || !s.scale.length) return { on: s.on, sent: 0 };
  const started = Date.now();
  const { data } = await admin
    .from("orders")
    .select(FIELDS)
    .eq("supplier", "justice")
    .eq("supplier_status", "sent")
    .eq("product_name", "MTN DATA")
    .ilike("supplier_message", "%queue%")
    .gte("supplier_sent_at", s.since || new Date().toISOString())
    .lte("supplier_sent_at", new Date(Date.now() - s.minutes * 60000).toISOString())
    .order("supplier_sent_at", { ascending: true })
    .limit(100);
  const due = ((data || []) as any[]).filter((o) => {
    const gb = parseSizeGb(o.variant_name);
    return Date.now() - queuedSince(o) >= s.minutes * 60000 && !!gb && s.scale.some((r) => r.gb === gb);
  });
  if (!due.length) return { on: true, sent: 0 };
  const { data: tried } = await admin.from("bmi_sends").select("order_id, state, created_at").in("order_id", due.map((o) => o.id));
  const blocked = new Set(
    ((tried || []) as any[]).filter((t) => t.state !== "not_cancelled" || Date.now() - Date.parse(t.created_at) < 30 * 60000).map((t) => t.order_id)
  );
  let sent = 0;
  let note = "";
  for (const o of due) {
    if (blocked.has(o.id)) continue;
    if (Date.now() - started > timeMs) break;
    const r = await sendBmi(admin, o.id);
    if (r.result === "sent") sent++;
    else console.log("bmi", o.order_number, r.result, r.note);
    if (r.stop) {
      note = r.note;
      // A refusal or an unclear answer switches it off; a low balance or the day limit only waits
      if (r.result !== "skipped") await put(admin, { bmi_on: "off", bmi_vendor: "off" });
      break;
    }
  }
  if (note !== s.note) await put(admin, { bmi_note: note });
  return { on: true, sent, note };
}

// END OF FILE
