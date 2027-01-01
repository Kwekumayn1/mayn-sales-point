// USSD payment pieces: MoMo prompts, OTP waiting, and the payment screens.
// Kept apart from flow.ts so each file stays small enough to paste.
import { waitUntil } from "@vercel/functions";
import {
  requestMoolrePrompt,
  channelForNumber,
} from "@/lib/payments/moolre-prompt";
import type { Step } from "@/lib/ussd/core";
import { localPhone } from "@/lib/ussd/core";
import { orderTotalDue } from "@/lib/payments/fees";

export const BASE_CODE = process.env.USSD_BASE_CODE || "*426*240#";
export const OTP_WINDOW_MINUTES = 15;
export const MTN_CHANNEL = "13";

// Telecel and AT: the MoMo prompt is requested this long after the order,
// so the customer has time to close the screen and the phone can show it.
export const PROMPT_DELAY_MS = 6000;

// MTN: shown when Moolre asks for a code (no prompt has gone out yet)
export const OTP_TEXT =
  "Enter OTP code.\nYou can close USSD screen & copy OTP from Moolre sms, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Close USSD screen";

// Telecel and AT: shown after ordering. It has a Reply box for the code.
// No cancel here: the prompt may already be on its way.
export const WAIT_TEXT =
  "Enter OTP code.\nYou can close USSD screen & copy the code in the Moolre sms, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Close USSD screen";

export const UNCERTAIN_TEXT =
  "We could not confirm your payment request. If a prompt appears, approve it. Otherwise check Order Status shortly.";
export const NOT_STARTED_TEXT = "Could not start payment. Please try again later.";

// MTN: the prompt pops up once this screen closes; if it is late, it waits in My Approvals.
// Shows the package price only (the service fee is not shown here).
export function mtnApproveText(price: number): string {
  return "Enter your PIN on the prompt to pay GHS " + price.toFixed(2) + ".\nIf it delays, dial *170# and check My Approvals.";
}

export function codeAcceptedText(): string {
  return "Code accepted. Close this now. Your MoMo prompt comes in a few secs.";
}

export function promptSentText(orderNumber: string, amount: number): string {
  return (
    "Order " +
    orderNumber.slice(-6) +
    ": approve GHS " +
    amount.toFixed(2) +
    " on the MoMo prompt."
  );
}

// Telecel and AT, number already verified with Moolre (one-time OTP):
// no code is needed, so the screen closes and the prompt follows.
export function promptComingText(orderNumber: string, amount: number): string {
  return (
    "Order " +
    orderNumber.slice(-6) +
    ": GHS " +
    amount.toFixed(2) +
    "\nYour MoMo prompt comes in a few secs. Approve it to pay.\nIf you get a Moolre sms code instead, redial " +
    BASE_CODE +
    " to enter it."
  );
}

// ---------------------------------------------------------------
// One-time OTP: Moolre asks each number for a code only once.
// We remember numbers Moolre has accepted, so they skip the code screen.
// ---------------------------------------------------------------
export async function isVerifiedPayer(admin: any, payer: string): Promise<boolean> {
  try {
    const { data } = await admin.from("moolre_verified_payers").select("phone").eq("phone", payer).maybeSingle();
    return !!data;
  } catch {
    return false;
  }
}

export async function markVerifiedPayer(admin: any, payer: string, verified: boolean) {
  try {
    if (verified) {
      await admin
        .from("moolre_verified_payers")
        .upsert({ phone: payer, verified_at: new Date().toISOString() }, { onConflict: "phone" });
    } else {
      // Moolre asked for a code again: show the code screen next time
      await admin.from("moolre_verified_payers").delete().eq("phone", payer);
    }
  } catch {
    // tracking only, never blocks the customer
  }
}

export function otpResumeText(orderNumber: string): string {
  return "Enter OTP code for order " + orderNumber.slice(-6) + ":\n0 Cancel order";
}

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function cancelPending(admin: any, orderNumber: string) {
  try {
    await admin
      .from("orders")
      .delete()
      .eq("order_number", orderNumber)
      .eq("status", "pending_payment");
  } catch {
    // nothing more to do
  }
}

export async function setOtpPending(admin: any, orderNumber: string, pending: boolean) {
  try {
    await admin
      .from("ussd_orders")
      .update(
        pending
          ? { otp_pending: true, otp_requested_at: new Date().toISOString() }
          : { otp_pending: false }
      )
      .eq("order_number", orderNumber);
  } catch {
    // tracking only, never blocks the customer
  }
}

// Telecel and AT: asks Moolre for the MoMo prompt a few seconds later,
// so the customer can close the screen and the phone can show the pop-up.
export type PromptJob = {
  orderNumber: string;
  amount: number;
  payer: string;
  channel: string;
  sessionId: string;
  otpcode?: string;
  delayMs?: number; // wait before asking (default PROMPT_DELAY_MS)
};

export function schedulePrompt(admin: any, job: PromptJob) {
  const work = (async () => {
    await sleep(job.delayMs ?? PROMPT_DELAY_MS);
    const r = await requestMoolrePrompt({
      channel: job.channel,
      payer: job.payer,
      amount: job.amount.toFixed(2),
      externalref: job.orderNumber,
      otpcode: job.otpcode,
      sessionid: job.sessionId,
    });
    console.log("USSD deferred prompt", {
      order: job.orderNumber,
      result: r.kind,
      withCode: !!job.otpcode,
    });
    if (r.kind === "sent") {
      await setOtpPending(admin, job.orderNumber, false);
      await markVerifiedPayer(admin, job.payer, true);
      return;
    }
    if (r.kind === "otp") {
      // Moolre texts a code; the customer types it or redials and chooses 1
      await setOtpPending(admin, job.orderNumber, true);
      await markVerifiedPayer(admin, job.payer, false);
      return;
    }
    if (r.kind === "uncertain" || r.kind === "verified") return;
    console.error("USSD deferred prompt refused:", r.message);
    await cancelPending(admin, job.orderNumber);
  })().catch((e: any) => {
    console.error("USSD deferred prompt crashed:", e && e.message);
  });
  try {
    waitUntil(work);
  } catch {
    // not running on Vercel: the job still runs
  }
}

// ---------------------------------------------------------------
// A payment waiting to be paid
// ---------------------------------------------------------------
export type PendingPay = {
  orderNumber: string;
  amount: number; // what is charged (price + service fee)
  payer: string;
  channel: string;
  price?: number; // package price without the fee (for display)
};

// MTN: request now; it waits in *170# > My Wallet > My Approvals
export async function mtnPromptNow(
  admin: any,
  data: any,
  p: PendingPay,
  sessionId: string
): Promise<Step> {
  const done = (message: string): Step => ({ message, end: true, state: "done", data });
  const r = await requestMoolrePrompt({
    channel: p.channel,
    payer: p.payer,
    amount: p.amount.toFixed(2),
    externalref: p.orderNumber,
    sessionid: sessionId,
  });
  if (r.kind === "sent" || r.kind === "uncertain" || r.kind === "verified") {
    if (r.kind === "sent") await markVerifiedPayer(admin, p.payer, true);
    return done(mtnApproveText(p.price ?? p.amount));
  }
  if (r.kind === "otp") {
    // Remember it, so the customer can leave, copy the code and redial
    await setOtpPending(admin, p.orderNumber, true);
    await markVerifiedPayer(admin, p.payer, false);
    return {
      message: OTP_TEXT,
      end: false,
      state: "otp",
      data: { ...data, pending: p, last: OTP_TEXT },
    };
  }
  console.error("USSD MTN prompt refused:", r.message);
  await cancelPending(admin, p.orderNumber);
  return done(NOT_STARTED_TEXT);
}

// Paystack: the charge is asked for now on every network, so that if Paystack
// texts a code, this same screen can ask for it.
export const PAYSTACK_OTP_TEXT =
  "Enter OTP code.\nYou can close USSD screen & copy OTP from the sms, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Cancel order";

export async function paystackPromptNow(
  admin: any,
  data: any,
  p: PendingPay,
  sessionId: string
): Promise<Step> {
  const done = (message: string): Step => ({ message, end: true, state: "done", data });
  const isMtn = p.channel === MTN_CHANNEL;
  const r = await requestMoolrePrompt({
    channel: p.channel,
    payer: p.payer,
    amount: p.amount.toFixed(2),
    externalref: p.orderNumber,
    sessionid: sessionId,
  });
  if (r.kind === "sent" || r.kind === "uncertain" || r.kind === "verified") {
    return done(isMtn ? mtnApproveText(p.price ?? p.amount) : promptSentText(p.orderNumber, p.amount));
  }
  if (r.kind === "otp") {
    // Remember it, so the customer can leave, copy the code and redial
    await setOtpPending(admin, p.orderNumber, true);
    return {
      message: PAYSTACK_OTP_TEXT,
      end: false,
      state: "otp",
      data: { ...data, pending: p, provider: "paystack", last: PAYSTACK_OTP_TEXT },
    };
  }
  console.error("USSD Paystack prompt refused:", r.message);
  await cancelPending(admin, p.orderNumber);
  return done(NOT_STARTED_TEXT);
}

export async function findPendingOtp(admin: any, msisdn: string): Promise<PendingPay | null> {
  if (!msisdn) return null;
  try {
    const since = new Date(Date.now() - OTP_WINDOW_MINUTES * 60 * 1000).toISOString();
    const { data: rows } = await admin
      .from("ussd_orders")
      .select("order_number")
      .eq("msisdn", msisdn)
      .eq("otp_pending", true)
      .gte("otp_requested_at", since)
      .order("otp_requested_at", { ascending: false })
      .limit(1);
    const row = rows && rows[0];
    if (!row) return null;
    const orderNumber = String(row.order_number);

    const { data: o } = await admin
      .from("orders")
      .select("status, unit_price")
      .eq("order_number", orderNumber)
      .maybeSingle();
    if (!o || o.status !== "pending_payment") {
      await setOtpPending(admin, orderNumber, false);
      return null;
    }

    const payer = localPhone(msisdn);
    const channel = payer ? channelForNumber(payer) : null;
    if (!payer || !channel) return null;
    const amount = await orderTotalDue(admin, orderNumber, o.unit_price);
    return { orderNumber, amount, payer, channel };
  } catch {
    return null;
  }
}

export function resumeText(p: PendingPay): string {
  return (
    "Mayn Sales Point\nYou have a payment waiting: GHS " +
    p.amount.toFixed(2) +
    " (order " +
    p.orderNumber.slice(-6) +
    ").\n1 Enter OTP code\n2 Start a new order"
  );
}

// END OF FILE
