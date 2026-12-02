import { waitUntil } from "@vercel/functions";
import {
  requestMoolrePrompt,
  channelForNumber,
} from "@/lib/payments/moolre-prompt";
import type { Item, Step } from "@/lib/ussd/core";
import {
  MAX_ORDERS_PER_HOUR,
  localPhone,
  siteShort,
  lookupVendor,
  getCategories,
  renderPackages,
  orderStatusText,
} from "@/lib/ussd/core";
import { UNAVAILABLE_TEXT, chargeSession } from "@/lib/ussd/billing";

// This flow never sends SMS. Payment is only by MoMo prompt
// (MTN: approved in *170# > My Wallet > My Approvals).

const BASE_CODE = process.env.USSD_BASE_CODE || "*426*240#";
const OTP_WINDOW_MINUTES = 15;
const MTN_CHANNEL = "13";

// Telecel and AT: the MoMo prompt is requested this long after the order,
// so the customer has time to close the screen and the phone can show it.
const PROMPT_DELAY_MS = 6000;

// ---------------------------------------------------------------
// Screens
// ---------------------------------------------------------------
export function menuText(name: string): string {
  return name + "\n1 Buy dataa\n2 Order Status\n3 Help";
}
function servicesText(cats: { label: string }[]): string {
  return (
    "Select service\n" + cats.map((c, i) => i + 1 + " " + c.label).join("\n") + "\n0 Back"
  );
}
const CODE_TEXT = "Mayn Sales Point\nEnter vendor ID:";
const RECIPIENT_TEXT = "Recipient\n1 Myself\n2 Other Number\n0 Back";
const OTHER_TEXT = "Enter recipient number\n(e.g. 0241234567)\n0 Back";

// MTN: shown when Moolre asks for a code (no prompt has gone out yet)
const OTP_TEXT =
  "Enter OTP code.\nYou can close USSD screen & copy OTP from Moolre sms, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Close USSD screen";

// Telecel and AT: shown after ordering. It has a Reply box for the code.
// No cancel here: the prompt may already be on its way.
const WAIT_TEXT =
  "Enter OTP code.\nYou can close USSD screen & copy the code in the Moolre sms, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Close USSD screen";

const UNCERTAIN_TEXT =
  "We could not confirm your payment request. If a prompt appears, approve it. Otherwise check Order Status shortly.";
const NOT_STARTED_TEXT = "Could not start payment. Please try again later.";

// MTN: the request waits in My Approvals
function mtnApproveText(orderNumber: string, amount: number): string {
  return (
    "Order " +
    orderNumber.slice(-6) +
    ": GHS " +
    amount.toFixed(2) +
    "\nTo pay, dial *170#, choose My Wallet, then My Approvals, and approve it."
  );
}

function codeAcceptedText(): string {
  return "Code accepted. Close this now. Your MoMo prompt comes in a few secs.";
}

function promptSentText(orderNumber: string, amount: number): string {
  return (
    "Order " +
    orderNumber.slice(-6) +
    ": approve GHS " +
    amount.toFixed(2) +
    " on the MoMo prompt."
  );
}

function otpResumeText(orderNumber: string): string {
  return "Enter OTP code for order " + orderNumber.slice(-6) + ":\n0 Cancel order";
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function cancelPending(admin: any, orderNumber: string) {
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

async function setOtpPending(admin: any, orderNumber: string, pending: boolean) {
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
type PromptJob = {
  orderNumber: string;
  amount: number;
  payer: string;
  channel: string;
  sessionId: string;
  otpcode?: string;
};

function schedulePrompt(admin: any, job: PromptJob) {
  const work = (async () => {
    await sleep(PROMPT_DELAY_MS);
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
      return;
    }
    if (r.kind === "otp") {
      // Moolre texts a code; the customer types it or redials and chooses 1
      await setOtpPending(admin, job.orderNumber, true);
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
  amount: number;
  payer: string;
  channel: string;
};

// MTN: request now; it waits in *170# > My Wallet > My Approvals
async function mtnPromptNow(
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
    return done(mtnApproveText(p.orderNumber, p.amount));
  }
  if (r.kind === "otp") {
    // Remember it, so the customer can leave, copy the code and redial
    await setOtpPending(admin, p.orderNumber, true);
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

export async function findPendingOtp(admin: any, msisdn: string): Promise<PendingPay | null> {
  if (!msisdn) return null;
  try {
    const since = new Date(Date.now() - OTP_WINDOW_MINUTES * 60 * 1000).toISOString();
    const { data: rows } = await admin
      .from("ussd_orders")
      .select("order_number")
      .eq("msisdn", msisdn)
      .eq("otp_pending", true)
      .gte("otp_requeste
