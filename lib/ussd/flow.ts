import { waitUntil } from "@vercel/functions";
import { initiateMoolrePayment } from "@/lib/payments/moolre";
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
  sendSms,
} from "@/lib/ussd/core";
import { UNAVAILABLE_TEXT, chargeSession } from "@/lib/ussd/billing";

const BASE_CODE = process.env.USSD_BASE_CODE || "*426*240#";
const OTP_WINDOW_MINUTES = 15;
const MTN_CHANNEL = "13";

// Telecel and AT: the MoMo prompt is requested this long after the USSD
// screen closes, so the phone is free to show the pop-up.
const PROMPT_DELAY_MS = 6000;

// ---------------------------------------------------------------
// Screens
// ---------------------------------------------------------------
export function menuText(name: string): string {
  return name + "\n1 Buy\n2 Order Status\n3 Help";
}
function servicesText(cats: { label: string }[]): string {
  return (
    "Select service\n" + cats.map((c, i) => i + 1 + " " + c.label).join("\n") + "\n0 Back"
  );
}
const CODE_TEXT = "Mayn Sales Point\nEnter vendor code:";
const RECIPIENT_TEXT = "Recipient\n1 Myself\n2 Other Number\n0 Back";
const OTHER_TEXT = "Enter recipient number\n(e.g. 0241234567)\n0 Back";
const OTP_TEXT =
  "Enter OTP code.\nYou can close & copy the code, then redial " +
  BASE_CODE +
  " to proceed payment.\n0 Cancel order";
const UNCERTAIN_TEXT =
  "We could not confirm your payment request. If a prompt appears, approve it. Otherwise check Order Status shortly.";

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

// Telecel and AT: the pop-up comes after this screen closes
function orderPlacedText(orderNumber: string, amount: number): string {
  return (
    "Order " +
    orderNumber.slice(-6) +
    ": GHS " +
    amount.toFixed(2) +
    "\nClose this now. MoMo prompt comes in a few secs.\nCode by SMS instead? Redial " +
    BASE_CODE +
    ", choose 1."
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

// Texts a Moolre payment link (used when a prompt cannot be sent)
async function sendPaymentLink(
  orderNumber: string,
  amount: number,
  msisdn: string
): Promise<boolean> {
  const siteUrl = (process.env.SITE_URL || "").replace(/\/+$/, "");
  if (!siteUrl || !msisdn) return false;
  let payUrl = "";
  try {
    const r = await initiateMoolrePayment({
      reference: orderNumber,
      email: orderNumber.toLowerCase() + "@no-email.maynsalespoint.app",
      amount: amount.toFixed(2),
      callback: siteUrl + "/api/moolre/webhook",
      redirect: siteUrl + "/order-status?number=" + orderNumber,
    });
    payUrl = r.authorizationUrl;
  } catch (e: any) {
    console.error("USSD payment link failed:", e && e.message);
    return false;
  }
  return await sendSms(
    msisdn,
    "Mayn Sales Point: pay GHS " +
      amount.toFixed(2) +
      " for order " +
      orderNumber +
      " here: " +
      payUrl,
    "ussd-" + orderNumber
  );
}

// Telecel and AT: asks Moolre for the MoMo prompt a few seconds after
// the USSD screen has closed, so the phone can show the pop-up.
type PromptJob = {
  orderNumber: string;
  amount: number;
  payer: string;
  channel: string;
  msisdn: string;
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
      // Moolre texts a code; the customer redials and chooses 1
      await setOtpPending(admin, job.orderNumber, true);
      return;
    }
    if (r.kind === "uncertain" || r.kind === "verified") return;
    console.error("USSD deferred prompt refused:", r.message);
    const ok = await sendPaymentLink(job.orderNumber, job.amount, job.msisdn);
    if (!ok) await cancelPending(admin, job.orderNumber);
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
// A payment waiting for its SMS code (customer left to read the SMS)
// ---------------------------------------------------------------
export type PendingPay = {
  orderNumber: string;
  amount: number;
  payer: string;
  channel: string;
};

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
    return { orderNumber, amount: Number(o.unit_price), payer, channel };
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

// ---------------------------------------------------------------
// Placing the order
// ---------------------------------------------------------------
async function placeOrder(
  admin: any,
  data: any,
  msisdn: string,
  sessionId: string
): Promise<Step> {
  const done = (message: string): Step => ({
    message,
    end: true,
    state: "done",
    data,
  });
  const item: Item = data.item;
  const recipient: string = data.recipient;

  if (!msisdn) return done("We could not read your number. Please try again.");
  const siteUrl = (process.env.SITE_URL || "").replace(/\/+$/, "");
  if (!siteUrl) return done("Service unavailable. Please try again later.");

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from("ussd_orders")
    .select("id", { count: "exact", head: true })
    .eq("msisdn", msisdn)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_ORDERS_PER_HOUR) {
    return done("Too many orders. Please try again later.");
  }

  const fields: Record<string, string> = {};
  fields[item.field] = recipient;

  const rpc =
    item.kind === "variant"
      ? await admin.rpc("create_variant_order", {
          p_vendor_id: data.vendorId,
          p_variant_id: item.id,
          p_custom_field_values: fields,
        })
      : await admin.rpc("create_order", {
          p_vendor_id: data.vendorId,
          p_product_id: item.id,
          p_custom_field_values: fields,
        });
  if (rpc.error) {
    console.error("USSD create order failed:", rpc.error.message);
    return done("Sorry, this item is not available right now.");
  }
  const row: any = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
  if (!row || !row.order_number) {
    return done("Could not create your order. Please try again.");
  }
  const orderNumber = String(row.order_number);
  const amount = Number(row.unit_price);

  // The price must still be what the customer confirmed
  if (Math.abs(amount - item.price) >= 0.005) {
    await cancelPending(admin, orderNumber);
    return done("The price has changed. Please dial again.");
  }

  await admin.from("ussd_orders").insert({
    order_number: orderNumber,
    msisdn,
    vendor_id: data.vendorId,
    session_id: sessionId,
  });

  const payer = localPhone(msisdn);
  const channel = payer ? channelForNumber(payer) : null;

  if (payer && channel) {
    if (channel === MTN_CHANNEL) {
      // MTN: request now; it waits in *170# > My Wallet > My Approvals
      const r = await requestMoolrePrompt({
        channel,
        payer,
        amount: amount.toFixed(2),
        externalref: orderNumber,
        sessionid: sessionId,
      });
      if (r.kind === "sent" || r.kind === "uncertain" || r.kind === "verified") {
        return done(mtnApproveText(orderNumber, amount));
      }
      if (r.kind === "otp") {
        // Remember it, so the customer can leave, copy the code and redial
        await setOtpPending(admin, orderNumber, true);
        return {
          message: OTP_TEXT,
          end: false,
          state: "otp",
          data: {
            ...data,
            pending: { orderNumber, amount, payer, channel },
            last: OTP_TEXT,
          },
        };
      }
      console.error("USSD MTN prompt refused:", r.message);
      // fall through to the payment link below
    } else {
      // Telecel and AT: the pop-up comes after this screen closes
      schedulePrompt(admin, { orderNumber, amount, payer, channel, msisdn, sessionId });
      return done(orderPlacedText(orderNumber, amount));
    }
  }

  // Fallback: text a payment link
  const sent = await sendPaymentLink(orderNumber, amount, msisdn);
  if (!sent) {
    await cancelPending(admin, orderNumber);
    return done("Could not start payment. Please try again later.");
  }
  return done(
    "Order " + orderNumber + " placed. A payment link was sent to you by SMS. Pay to complete."
  );
}

function confirmStep(
  show: (st: string, message: string, d: any) => Step,
  data: any,
  phone: string
): Step {
  const item: Item = data.item;
  const text =
    "Confirm Order\nAmount: " +
    item.price.toFixed(2) +
    " GHS\nRecipient: " +
    phone +
    "\n1 Confirm\n2 Cancel";
  return show("confirm", text, { ...data, recipient: phone });
}

// ---------------------------------------------------------------
// The menu: where the user is + what they pressed = what to show next
// ---------------------------------------------------------------
export async function advance(
  admin: any,
  state: string,
  data: any,
  input: string,
  msisdn: string,
  sessionId: string
): Promise<Step> {
  const show = (st: string, message: string, d: any): Step => ({
    message,
    end: false,
    state: st,
    data: { ...d, last: message },
  });
  const done = (message: string): Step => ({
    message,
    end: true,
    state: "done",
    data,
  });
  const invalid = (extra?: string): Step => ({
    message: (extra || "Invalid choice.") + "\n" + (data.last || ""),
    end: false,
    state,
    data,
  });
  const n = /^[0-9]{1,2}$/.test(input) ? parseInt(input, 10) : -1;

  // Dialled back with a payment waiting for its SMS code
  if (state === "resume") {
    const pending = data.pending;
    if (n === 1 && pending) {
      return show("otp", otpResumeText(String(pending.orderNumber)), { pending });
    }
    if (n === 2) {
      const key = String(data.ext || "");
      if (key) {
        const v = await lookupVendor(admin, key);
        if (v) {
          const ok = await chargeSession(admin, v.id, sessionId);
          if (!ok) return done(UNAVAILABLE_TEXT);
          return show("menu", menuText(v.name), { vendorId: v.id, vendorName: v.name });
        }
      }
      return show("code", CODE_TEXT, {});
    }
    return invalid();
  }

  if (state === "code") {
    const v = await lookupVendor(admin, input);
    if (!v) {
      return {
        message: "Invalid vendor code.\nEnter vendor code:",
        end: false,
        state: "code",
        data,
      };
    }
    // One session is charged to this vendor (once per Uzo session)
    const ok = await chargeSession(admin, v.id, sessionId);
    if (!ok) return done(UNAVAILABLE_TEXT);
    return show("menu", menuText(v.name), { vendorId: v.id, vendorName: v.name });
  }

  if (state === "menu") {
    if (n === 1) {
      const cats = await getCategories(admin);
      if (cats.length === 0) return done("No services available right now.");
      return show("service", servicesText(cats), { ...data, cats });
    }
    if (n === 2) return done(await orderStatusText(admin, msisdn));
    if (n === 3) {
      return done("For help, contact your vendor or visit " + siteShort() + ".");
    }
    return invalid();
  }

  if (state === "service") {
    const cats: any[] = data.cats || [];
    if (n === 0) return show("menu", menuText(data.vendorName), data);
    if (n >= 1 && n <= cats.length) {
      const nd = { ...data, categoryId: cats[n - 1].id };
      const r = await renderPackages(admin, nd, 1);
      if (!r) return invalid("No packages available.");
      return show("package", r.text, {
        ...nd,
        pageItems: r.pageItems,
        page: r.page,
        hasMore: r.hasMore,
      });
    }
    return invalid();
  }

  if (state === "package") {
    const pageItems: Item[] = data.pageItems || [];
    if (n === 0) {
      if (data.hasMore) {
        const r = await renderPackages(admin, data, (data.page || 1) + 1);
        if (r) {
          return show("package", r.text, {
            ...data,
            pageItems: r.pageItems,
            page: r.page,
            hasMore: r.hasMore,
          });
        }
      }
      return show("service", servicesText(data.cats || []), data);
    }
    if (n >= 1 && n <= pageItems.length) {
      return show("recipient", RECIPIENT_TEXT, { ...data, item: pageItems[n - 1] });
    }
    return invalid();
  }

  if (state === "recipient") {
    if (n === 0) {
      const r = await renderPackages(admin, data, data.page || 1);
      if (r) {
        return show("package", r.text, {
          ...data,
          pageItems: r.pageItems,
          page: r.page,
          hasMore: r.hasMore,
        });
      }
      return show("service", servicesText(data.cats || []), data);
    }
    if (n === 1) {
      const phone = localPhone(msisdn);
      if (!phone) return invalid("Could not read your number.");
      return confirmStep(show, data, phone);
    }
    if (n === 2) return show("other", OTHER_TEXT, data);
    return invalid();
  }

  if (state === "other") {
    if (input === "0") return show("recipient", RECIPIENT_TEXT, data);
    const phone = localPhone(input);
    if (!phone) return invalid("Invalid number.");
    return confirmStep(show, data, phone);
  }

  if (state === "confirm") {
    if (n === 2) return done("Order cancelled.");
    if (n === 1) return await placeOrder(admin, data, msisdn, sessionId);
    return invalid();
  }

  if (state === "otp") {
    const pending = data.pending;
    if (!pending) return done("Session expired. Please dial again.");
    const orderNumber = String(pending.orderNumber);
    const amount = Number(pending.amount);
    const isMtn = String(pending.channel) === MTN_CHANNEL;
    if (input === "0") {
      await cancelPending(admin, orderNumber);
      await setOtpPending(admin, orderNumber, false);
      return done("Order cancelled.");
    }
    if (!/^[0-9]{3,8}$/.test(input)) return invalid("Enter the code from the SMS.");

    // MTN: verify and request now (it waits in My Approvals).
    // Telecel and AT: only verify now; the pop-up comes after this screen closes.
    const r = await requestMoolrePrompt({
      channel: String(pending.channel),
      payer: String(pending.payer),
      amount: amount.toFixed(2),
      externalref: orderNumber,
      otpcode: input,
      sessionid: sessionId,
      stopAfterVerify: !isMtn,
    });
    if (r.kind === "verified") {
      await setOtpPending(admin, orderNumber, false);
      schedulePrompt(admin, {
        orderNumber,
        amount,
        payer: String(pending.payer),
        channel: String(pending.channel),
        msisdn,
        sessionId,
        otpcode: input,
      });
      return done(codeAcceptedText());
    }
    if (r.kind === "sent") {
      await setOtpPending(admin, orderNumber, false);
      return done(isMtn ? mtnApproveText(orderNumber, amount) : promptSentText(orderNumber, amount));
    }
    if (r.kind === "otp") return invalid("Wrong or expired code. Try again.");
    if (r.kind === "uncertain") {
      await setOtpPending(admin, orderNumber, false);
      return done(isMtn ? mtnApproveText(orderNumber, amount) : UNCERTAIN_TEXT);
    }
    console.error("USSD OTP step refused:", r.message);
    await cancelPending(admin, orderNumber);
    await setOtpPending(admin, orderNumber, false);
    return done("Could not send the payment request. Please try again later.");
  }

  // Unknown state: start again
  return { message: CODE_TEXT, end: false, state: "code", data: { last: CODE_TEXT } };
}

// END OF FILE
