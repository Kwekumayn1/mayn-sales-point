// "Check payments": asks the providers whether a waiting order was really paid,
// and marks it paid straight away when the payment is confirmed with the right
// amount (no second step). A different amount is never marked by itself.
// Used by the admin page and by the automatic check every 2 hours.
import { lookupMoolre, judge } from "@/lib/payments/moolre-lookup";
import { orderTotalDue } from "@/lib/payments/fees";
import { afterOrderPaid } from "@/lib/payments/after-paid";

export const CHECK_FIELDS =
  "id, order_number, status, unit_price, product_name, variant_name, customer_name, created_at, custom_field_values";

export type CheckResult = { order: any; look: any; verdict: { code: string; text: string }; confirmed: boolean };

// Marks one order paid (same change the payment webhook makes)
export async function markOrderPaid(admin: any, order: any): Promise<{ ok: boolean; error?: string }> {
  const { data: updated, error } = await admin
    .from("orders")
    .update({ status: "paid" })
    .eq("id", order.id)
    .eq("status", "pending_payment")
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!updated || updated.length === 0) return { ok: false, error: "The order changed while checking." };
  // Same follow-up as the webhook: payer, supplier sending, payment SMS
  await afterOrderPaid(admin, order as any);
  return { ok: true };
}

export async function checkOrder(admin: any, order: any, autoConfirm: boolean): Promise<CheckResult> {
  const look: any = await lookupMoolre(order.order_number);
  const due = await orderTotalDue(admin, order.order_number, order.unit_price);
  const verdict = judge(look, due);
  let confirmed = false;
  if (autoConfirm && order.status === "pending_payment" && verdict.code === "paid_ok") {
    const r = await markOrderPaid(admin, order);
    confirmed = r.ok;
    if (r.ok) verdict.text += " Marked as paid.";
  }
  // Remember when it was last checked and exactly what the provider said,
  // so every waiting order has a recorded answer
  const note = [
    look && look.provider ? look.provider : "",
    look && look.ok ? (look.found ? "found" : "not found") : "unreachable",
    look && look.txstatus !== undefined && look.txstatus !== "" ? "txstatus " + look.txstatus : "",
    look && look.code ? "code " + look.code : "",
    look && look.amount ? "amount " + look.amount : "",
    look && look.error ? String(look.error).slice(0, 120) : "",
  ]
    .filter(Boolean)
    .join(" | ");
  try {
    await admin
      .from("orders")
      .update({ pay_checked_at: new Date().toISOString(), pay_check_code: verdict.code, pay_check_note: note.slice(0, 300) })
      .eq("id", order.id);
  } catch {
    // columns not added yet: nothing to remember
  }
  return { order, look, verdict, confirmed };
}

// Checks waiting orders in turns until the time budget is used up
export async function sweepPending(
  admin: any,
  opts?: { days?: number; limit?: number; budgetMs?: number; concurrency?: number; source?: string }
) {
  const days = opts?.days ?? 3;
  const budget = opts?.budgetMs ?? 45000;
  const started = Date.now();
  const since = new Date(Date.now() - days * 86400000).toISOString();

  let q = admin
    .from("orders")
    .select(CHECK_FIELDS + ", pay_checked_at")
    .eq("status", "pending_payment")
    .gte("created_at", since)
    .order("pay_checked_at", { ascending: true, nullsFirst: true })
    .limit(opts?.limit ?? 400);
  let r = await q;
  if (r.error) {
    // pay_checked_at not added yet
    q = admin
      .from("orders")
      .select(CHECK_FIELDS)
      .eq("status", "pending_payment")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(opts?.limit ?? 400);
    r = await q;
  }
  const list: any[] = r.data || [];

  let checked = 0;
  const confirmed: string[] = [];
  const mismatched: string[] = [];
  let errors = 0;
  let next = 0;
  const workers = Math.max(1, opts?.concurrency ?? 6);

  async function worker() {
    while (next < list.length && Date.now() - started < budget) {
      const order = list[next++];
      try {
        const res = await checkOrder(admin, order, true);
        checked++;
        if (res.confirmed) confirmed.push(order.order_number);
        else if (res.verdict.code === "paid_mismatch") mismatched.push(order.order_number);
        else if (res.verdict.code === "error") errors++;
      } catch {
        errors++;
      }
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));

  const summary = {
    at: new Date().toISOString(),
    source: opts?.source || "manual",
    waiting: list.length,
    checked,
    confirmed,
    mismatched,
    errors,
    seconds: Math.round((Date.now() - started) / 1000),
  };
  try {
    await admin
      .from("msp_settings")
      .upsert({ key: "payment_check_last", value: JSON.stringify(summary) }, { onConflict: "key" });
  } catch {
    // not saved: the page just shows no last-run line
  }
  console.log("payment check", summary.source, "checked", checked, "of", list.length, "confirmed", confirmed.length);
  return summary;
}

// END OF FILE
