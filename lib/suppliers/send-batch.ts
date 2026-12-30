import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchOrder, supplierFor, supplierLabel, supplierProducts } from "@/lib/suppliers/dispatch";
import { telecelSettings } from "@/lib/suppliers/brosoleen";

// A supplier refused because OUR account there had no money (not the customer's fault).
// Only these failures are re-sent in bulk; wrong numbers, unavailable packages and
// unclear answers stay for the admin to check.
const BALANCE_RE =
  /insufficient|not (have |having )?(a )?(sufficient|enough) (\w+ )?(balance|fund|credit|money)|low (balance|wallet|fund)|wallet balance|balance (is )?(too )?low|top ?up your|available:\s*-?[\d.]/i;
export function isBalanceFailure(msg: any): boolean {
  return BALANCE_RE.test(String(msg || ""));
}

// The supplier could not be reached at all (connection never opened), so it never got the order
export function isUnreachableFailure(msg: any): boolean {
  return /unreachable \(could not connect/i.test(String(msg || ""));
}

// Failures that are safe to send again: low supplier balance, or supplier unreachable
export function isRetryableFailure(msg: any): boolean {
  return isBalanceFailure(msg) || isUnreachableFailure(msg);
}

// How much Justice asked for when it refused an order for low balance
// ("Insufficient balance. Required: 8.2, Available: 3.3"). 0 = not known, so just try.
export function neededFor(msg: any): number {
  return Number((String(msg || "").match(/required:\s*([\d.]+)/i) || [])[1] || 0) || 0;
}

const STUCK_MS = 10 * 60 * 1000;

// "Send paid orders now" on the admin Supplier orders page:
//  1. Orders stuck half-way in "sending" for 10+ minutes go to "Needs your check" (never re-sent blindly).
//  2. Paid orders not sent yet are sent, oldest first.
//  3. Failed orders that the supplier refused ONLY for low balance (never accepted, still paid,
//     no open refund) are re-sent.
//  If a supplier says its balance is low again, the rest of that supplier's orders wait for the next run.
//  Every send claims the order first, so nothing can go out twice.
// opts.holdJustice: leave Justice's low-balance orders alone this time (the wallet is still too low)
export async function sendPaidBatch(opts?: { timeMs?: number; max?: number; holdJustice?: boolean }) {
  const admin: any = createAdminClient();
  const started = Date.now();
  const timeMs = (opts && opts.timeMs) || 45000;
  const max = (opts && opts.max) || 40;
  const out = { sent: 0, retried: 0, failed: 0, review: 0, skipped: 0, stuck: 0, left: 0, check: [] as string[], lowBalance: [] as string[], unreachable: [] as string[] };

  // 1. Half-sent orders
  const cutoff = new Date(Date.now() - STUCK_MS).toISOString();
  const { data: stuck } = await admin
    .from("orders")
    .select("id, order_number, supplier, supplier_claimed_at, created_at")
    .eq("supplier_status", "sending")
    .limit(50);
  for (const o of stuck || []) {
    const t = o.supplier_claimed_at || o.created_at;
    if (t && t > cutoff) continue;
    const { data: moved } = await admin
      .from("orders")
      .update({
        supplier_status: "review",
        supplier_message: "Sending stopped half-way. Check " + supplierLabel(o.supplier) + " before sending again.",
      })
      .eq("id", o.id)
      .eq("supplier_status", "sending")
      .select("id");
    if (moved && moved.length) {
      out.stuck++;
      out.check.push(o.order_number + ": stopped half-way, check " + supplierLabel(o.supplier));
    }
  }

  const telecelOn = (await telecelSettings(admin)).on;

  // 2 + 3. What to send, oldest first
  const { data: unsent, error: unsentErr } = await admin
    .from("orders")
    .select("id, order_number, product_name, unit_price, created_at")
    .eq("status", "paid")
    .is("supplier_status", null)
    .or(supplierProducts(telecelOn))
    .order("created_at", { ascending: true })
    .limit(200);
  const { data: failedRows, error: failedErr } = await admin
    .from("orders")
    .select("id, order_number, product_name, unit_price, supplier_message, created_at")
    .eq("status", "paid")
    .eq("supplier_status", "failed")
    .is("supplier_order_id", null)
    .order("created_at", { ascending: true })
    .limit(200);
  // Never stay silent when the orders cannot be read
  if (unsentErr || failedErr) {
    const why = String((unsentErr || failedErr).message || "unknown");
    console.error("send batch: orders could not be read:", why);
    out.check.push("Orders could not be read: " + why);
  }
  const retryable = (failedRows || []).filter(
    (o: any) =>
      isRetryableFailure(o.supplier_message) &&
      (telecelOn || supplierFor(o.product_name) !== "brosoleen") &&
      !(opts && opts.holdJustice && supplierFor(o.product_name) === "justice" && isBalanceFailure(o.supplier_message))
  );
  const queue = [
    ...(unsent || []).map((o: any) => ({ ...o, retry: false })),
    ...retryable.map((o: any) => ({ ...o, retry: true })),
  ].sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));

  // Supplier -> cheapest order it refused for low balance. For Muviin/Moolre, cheaper orders may
  // still go through, so one big order waiting never blocks the small ones behind it.
  const outOfFunds = new Map<string, number>();
  let done = 0;
  for (const o of queue) {
    // Airtime and each Instant Data product can have different suppliers, so one running low must not hold the others
    const base = supplierFor(o.product_name);
    const sup = base === "muviin" ? base + ":" + o.product_name : base;
    const price = base === "muviin" ? Number(o.unit_price || 0) : 0;
    if (done >= max || Date.now() - started > timeMs || (sup && outOfFunds.has(sup) && price >= Number(outOfFunds.get(sup)))) {
      out.left++;
      continue;
    }
    done++;

    if (o.retry) {
      // Never re-send an order that has an open refund
      const { data: openRefund } = await admin
        .from("refund_requests")
        .select("id")
        .eq("order_id", o.id)
        .in("status", ["pending", "sending"])
        .limit(1);
      if (openRefund && openRefund.length) {
        out.skipped++;
        out.check.push(o.order_number + ": has an open refund");
        continue;
      }
      // Put it back to "paid, not sent" only if nothing changed since we looked
      const { data: back } = await admin
        .from("orders")
        .update({ supplier_status: null, supplier_message: null })
        .eq("id", o.id)
        .eq("status", "paid")
        .eq("supplier_status", "failed")
        .is("supplier_order_id", null)
        .select("id");
      if (!back || back.length === 0) {
        out.skipped++;
        continue;
      }
    }

    const r: any = await dispatchOrder(o.id, { force: true, retry: o.retry });
    if (r.result === "sent") {
      if (o.retry) out.retried++;
      else out.sent++;
    } else if (r.result === "failed") {
      const who = String(r.note || "").split(":")[0] || supplierLabel(base); // notes start with "Supplier: "
      out.failed++;
      if (isBalanceFailure(r.note)) {
        if (sup) outOfFunds.set(sup, price);
        if (out.lowBalance.indexOf(who) < 0) out.lowBalance.push(who);
      } else if (isUnreachableFailure(r.note)) {
        if (sup) outOfFunds.set(sup, price);
        if (out.unreachable.indexOf(who) < 0) out.unreachable.push(who);
      } else {
        out.check.push(o.order_number + ": " + r.note);
      }
    } else if (r.result === "review") {
      out.review++;
      out.check.push(o.order_number + ": " + r.note);
    } else {
      out.skipped++;
      if (r.note && r.note !== "Already handled." && r.note !== "Already being sent.") {
        out.check.push(o.order_number + ": " + r.note);
      }
    }
  }
  return out;
}

// END OF FILE
