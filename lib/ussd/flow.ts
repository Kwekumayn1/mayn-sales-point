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
import { requestMoolrePrompt, channelForNumber } from "@/lib/payments/moolre-prompt";
import { getFeeSettings, recordOrderFee, round2 } from "@/lib/payments/fees";
import {
  MTN_CHANNEL,
  WAIT_TEXT,
  UNCERTAIN_TEXT,
  mtnApproveText,
  codeAcceptedText,
  promptSentText,
  otpResumeText,
  cancelPending,
  setOtpPending,
  schedulePrompt,
  mtnPromptNow,
  paystackPromptNow,
  promptComingText,
  isVerifiedPayer,
  markVerifiedPayer,
} from "@/lib/ussd/pay";
import { ghanaLocal, phoneProblem } from "@/lib/phone";
import { activeProvider } from "@/lib/payments/payswitch";
import type { PendingPay } from "@/lib/ussd/pay";
import { checkerStart, checkerStep } from "@/lib/ussd/checker";

// The route reads these from here
export { findPendingOtp, resumeText } from "@/lib/ussd/pay";
export type { PendingPay } from "@/lib/ussd/pay";

// The menu itself never sends SMS. Payment is only by MoMo prompt
// (MTN: approved in *170# > My Wallet > My Approvals). The "payment received"
// SMS goes out only after Moolre confirms the payment (lib/payments/after-paid.ts).

// ---------------------------------------------------------------
// Screens
// ---------------------------------------------------------------
export function menuText(name: string): string {
  return name + "\n1 Buy dataa\n2 Order Status\n3 Help\n4 Results Checker";
}
function servicesText(cats: { label: string }[]): string {
  return (
    "Select service\n" + cats.map((c, i) => i + 1 + " " + c.label).join("\n") + "\n0 Back"
  );
}
const CODE_TEXT = "Mayn Sales Point\nEnter vendor ID:";
const RECIPIENT_TEXT = "Recipient\n1 Myself\n2 Other Number\n0 Back";
const OTHER_TEXT = "Enter recipient number\n(e.g. 0241234567)\n0 Back";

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

  // Payment needs a MoMo network we can prompt
  const payer = localPhone(msisdn);
  const channel = payer ? channelForNumber(payer) : null;
  if (!payer || !channel) {
    return done("Sorry, USSD payment is not available for your network yet. Please buy on the website.");
  }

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

  // Service fee on top of the price (as shown on the Confirm screen).
  // If it cannot be saved, it is not charged.
  let fee = Number(data.fee) || 0;
  if (fee > 0 && !(await recordOrderFee(admin, orderNumber, fee))) fee = 0;
  const total = round2(amount + fee);

  const pending: PendingPay = { orderNumber, amount: total, payer, channel, price: amount };

  // Paystack: ask now on every network, so a texted code can be typed here
  if ((await activeProvider("ussd")) === "paystack") {
    return await paystackPromptNow(admin, data, pending, sessionId);
  }

  // MTN: request now; the customer approves in *170# > My Approvals
  if (channel === MTN_CHANNEL) {
    return await mtnPromptNow(admin, data, pending, sessionId);
  }

  // Telecel and AT: the prompt follows in a few seconds.
  schedulePrompt(admin, { orderNumber, amount: total, payer, channel, sessionId });

  // PaySwitch has no code step: close the screen now
  if ((await activeProvider("ussd")) !== "moolre") {
    const text =
      "Order " + orderNumber.slice(-6) + ": GHS " + total.toFixed(2) + "\nYour MoMo prompt comes in a few secs. Approve it to pay.";
    return { message: text, end: true, state: "done", data };
  }

  // Number already verified (one-time OTP): no code, close the screen now
  if (await isVerifiedPayer(admin, payer)) {
    return { message: promptComingText(orderNumber, total), end: true, state: "done", data };
  }

  // First time: this screen has a Reply box, so the code can be typed straight in
  return {
    message: WAIT_TEXT,
    end: false,
    state: "otp",
    data: { ...data, pending, deferred: true, last: WAIT_TEXT },
  };
}

function confirmStep(
  show: (st: string, message: string, d: any) => Step,
  data: any,
  phone: string,
  fee: number
): Step {
  const item: Item = data.item;
  // Shows the package price only (the service fee is not shown)
  const text =
    "Confirm Order\nAmount: " +
    round2(item.price).toFixed(2) +
    " GHS" +
    "\nRecipient: " +
    phone +
    "\n1 Confirm\n2 Cancel";
  return show("confirm", text, { ...data, recipient: phone, fee });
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

  // Results Checker screens (lib/ussd/checker.ts)
  const ck = await checkerStep(admin, state, data, input, msisdn, () =>
    show("menu", menuText(data.vendorName), data)
  );
  if (ck) return ck;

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
    if (n === 4) return await checkerStart(admin, data);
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
      const fee = (await getFeeSettings(admin)).orderFee;
      return confirmStep(show, data, phone, fee);
    }
    if (n === 2) return show("other", OTHER_TEXT, data);
    return invalid();
  }

  if (state === "other") {
    if (input === "0") return show("recipient", RECIPIENT_TEXT, data);
    // Same rule as the website: exactly 10 digits, 0XXXXXXXXX (02/05).
    // A wrong number keeps the customer on this screen to type it again.
    const phone = ghanaLocal(input);
    if (!phone) return invalid("Wrong number: " + phoneProblem(input));
    const fee = (await getFeeSettings(admin)).orderFee;
    return confirmStep(show, data, phone, fee);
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
    const price = Number(pending.price ?? pending.amount);
    const isMtn = String(pending.channel) === MTN_CHANNEL;
    if (input === "0") {
      if (data.deferred) {
        // The prompt may already be on its way, so the order is kept
        return done("No problem. If a MoMo prompt comes, you can decline it.");
      }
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
    // (Moolre's list of verified numbers; Paystack codes are separate)
    if ((r.kind === "verified" || r.kind === "sent") && data.provider !== "paystack" && (await activeProvider("ussd")) === "moolre") {
      await markVerifiedPayer(admin, String(pending.payer), true);
    }
    if (r.kind === "verified") {
      await setOtpPending(admin, orderNumber, false);
      schedulePrompt(admin, {
        orderNumber,
        amount,
        payer: String(pending.payer),
        channel: String(pending.channel),
        sessionId,
        otpcode: input,
      });
      return done(codeAcceptedText());
    }
    if (r.kind === "sent") {
      await setOtpPending(admin, orderNumber, false);
      return done(isMtn ? mtnApproveText(price) : promptSentText(orderNumber, amount));
    }
    if (r.kind === "otp") return invalid("Wrong or expired code. Try again.");
    if (r.kind === "uncertain") {
      await setOtpPending(admin, orderNumber, false);
      return done(isMtn ? mtnApproveText(price) : UNCERTAIN_TEXT);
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
