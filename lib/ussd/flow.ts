import type { Item, Step } from "@/lib/ussd/core";
import {
  MAX_ORDERS_PER_HOUR,
  localPhone,
  siteShort,
  lookupVendor,
  getCategories,
  getGroups,
  renderPackages,
  orderStatusText,
} from "@/lib/ussd/core";
import { UNAVAILABLE_TEXT, chargeSession } from "@/lib/ussd/billing";
import { requestMoolrePrompt, channelForNumber } from "@/lib/payments/moolre-prompt";
import { customerOrderFee, exactPriceItem, getFeeSettings, moolreCustomerCharge, recordOrderFee, round2 } from "@/lib/payments/fees";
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
// Main menu. "Buy Talktime" (airtime) shows only while the admin has airtime switched on.
// MTN's gateway blocks USSD screens with the word "Airtime", so every airtime screen says "Talktime".
export function menuText(name: string, airOn?: boolean): string {
  if (airOn) return name + "\n1 Buy dataa\n2 Buy Talktime\n3 Order Status\n4 Help\n5 Results Checker";
  return name + "\n1 Buy dataa\n2 Order Status\n3 Help\n4 Results Checker";
}
function menuKeys(airOn?: boolean): string[] {
  return airOn ? ["data", "airtime", "status", "help", "checker"] : ["data", "status", "help", "checker"];
}

// Is airtime switched on? (read at most every 30 seconds)
let airCache: { on: boolean; at: number } | null = null;
export async function airtimeOn(admin: any): Promise<boolean> {
  if (airCache && Date.now() - airCache.at < 30000) return airCache.on;
  let on = false;
  try {
    const { data } = await admin.rpc("airtime_info");
    on = !!(data && data.enabled);
  } catch {
    on = false;
  }
  airCache = { on, at: Date.now() };
  return on;
}

// ---------------------------------------------------------------
// Airtime screens
// ---------------------------------------------------------------
const AIR_NETS: { id: string; name: string }[] = [
  // Same network words as the dataa menu (MTN's gateway refuses the plain word MTN)
  { id: "mtn", name: "Yell(MTNn)" },
  { id: "telecel", name: "Voda (Telecel)" },
  { id: "at", name: "AT" },
];
const AIR_NET_TEXT = "Buy Talktime\nSelect network\n1 Yell(MTNn)\n2 Voda (Telecel)\n3 AT\n0 Back";
const AIR_RCP_TEXT = "Recipient\n1 Myself\n2 Other Number\n0 Back";
const AIR_NUM_TEXT = "Enter number to receive\n(e.g. 0241234567)\n0 Back";
const AIR_NUM2_TEXT = "Enter the number again to confirm\n0 Back";
const AIR_AMT_TEXT = "Enter talktime amount\n(GHS 1 to 500)\n0 Back";
function servicesText(cats: { label: string }[]): string {
  return (
    "Select service\n" + cats.map((c, i) => i + 1 + " " + c.label).join("\n") + "\n0 Back"
  );
}
// Words shown for the Instant Data package types. The network gateway rejects
// screens with words like MTN, Data or bundle names (Video, Midnight...), so the
// admin's own wording is kept in msp_settings "ussd_instant_type_labels"
// (changes there work at once, no rebuild).
let typeLabelCache: { map: Record<string, string>; at: number } | null = null;
async function typeLabels(admin: any): Promise<Record<string, string>> {
  if (typeLabelCache && Date.now() - typeLabelCache.at < 30000) return typeLabelCache.map;
  let map: Record<string, string> = {};
  try {
    const { data } = await admin.from("msp_settings").select("value").eq("key", "ussd_instant_type_labels").maybeSingle();
    map = data && data.value ? JSON.parse(data.value) : {};
  } catch {
    map = {};
  }
  typeLabelCache = { map, at: Date.now() };
  return map;
}
function groupsText(groups: string[], labels: Record<string, string>): string {
  return "Select type\n" + groups.map((g, i) => i + 1 + " " + (labels[g] || g)).join("\n") + "\n0 Back";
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
    item.kind === "airtime"
      ? await admin.rpc("create_airtime_order", {
          p_vendor_id: data.vendorId,
          p_phone: recipient,
          p_network: String(data.airNet || ""),
          p_amount: item.price,
        })
      : item.kind === "variant"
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

  // Yebeck takes several seconds to answer, longer than the network keeps a USSD
  // screen waiting. So the screen closes first and the prompt follows on its own.
  if (channel === MTN_CHANNEL && (await activeProvider("ussd")) === "yebeck") {
    schedulePrompt(admin, { orderNumber, amount: total, payer, channel, sessionId, delayMs: 2000 });
    return { message: mtnApproveText(amount), end: true, state: "done", data };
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

// The hidden service charge for the chosen item
async function itemFee(admin: any, item: any): Promise<number> {
  if (item && item.kind === "variant" && item.group && (await exactPriceItem(admin, item.id))) {
    return await moolreCustomerCharge(admin, Number(item.price), "exact");
  }
  return customerOrderFee(Number(item && item.price), await getFeeSettings(admin));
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
    show("menu", menuText(data.vendorName, data.airOn), data)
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
          const on = await airtimeOn(admin);
          return show("menu", menuText(v.name, on), { vendorId: v.id, vendorName: v.name, airOn: on });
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
    const on = await airtimeOn(admin);
    return show("menu", menuText(v.name, on), { vendorId: v.id, vendorName: v.name, airOn: on });
  }

  if (state === "menu") {
    const keys = menuKeys(data.airOn);
    const key = n >= 1 && n <= keys.length ? keys[n - 1] : "";
    if (key === "data") {
      const cats = await getCategories(admin);
      if (cats.length === 0) return done("No services available right now.");
      return show("service", servicesText(cats), { ...data, cats });
    }
    if (key === "airtime") {
      if (!(await airtimeOn(admin))) return done("Talktime is not available right now.");
      return show("air_net", AIR_NET_TEXT, data);
    }
    if (key === "status") return done(await orderStatusText(admin, msisdn));
    if (key === "help") {
      return done("For help, contact your vendor or visit " + siteShort() + ".");
    }
    if (key === "checker") return await checkerStart(admin, data);
    return invalid();
  }

  // Airtime 1: network first
  if (state === "air_net") {
    if (n === 0) return show("menu", menuText(data.vendorName, data.airOn), data);
    if (n >= 1 && n <= AIR_NETS.length) {
      return show("air_rcp", AIR_RCP_TEXT, { ...data, airNet: AIR_NETS[n - 1].id, airNetName: AIR_NETS[n - 1].name });
    }
    return invalid();
  }

  // Airtime 2: Myself (the number dialing) or another number
  if (state === "air_rcp") {
    if (n === 0) return show("air_net", AIR_NET_TEXT, data);
    if (n === 1) {
      const self = ghanaLocal(msisdn);
      if (!self) return invalid("Could not read your number. Choose Other Number.");
      return show("air_amt", AIR_AMT_TEXT, { ...data, airPhone: self, airSelf: true });
    }
    if (n === 2) return show("air_num", AIR_NUM_TEXT, { ...data, airSelf: false });
    return invalid();
  }

  // Airtime 2b: the other number
  if (state === "air_num") {
    if (input === "0") return show("air_rcp", AIR_RCP_TEXT, data);
    const phone = ghanaLocal(input);
    if (!phone) return invalid("Wrong number: " + phoneProblem(input));
    return show("air_num2", AIR_NUM2_TEXT, { ...data, airPhone: phone });
  }

  // Airtime 3: the same number again; if it differs, back to the first entry
  if (state === "air_num2") {
    if (input === "0") return show("air_num", AIR_NUM_TEXT, data);
    const again = ghanaLocal(input);
    if (!again || again !== data.airPhone) {
      const text = "Numbers do not match.\nEnter the right number again\n(e.g. 0241234567)\n0 Back";
      return show("air_num", text, { ...data, airPhone: "" });
    }
    return show("air_amt", AIR_AMT_TEXT, data);
  }

  // Airtime 4: amount, then confirm (only the payment company's charge is added)
  if (state === "air_amt") {
    if (input === "0") return data.airSelf ? show("air_rcp", AIR_RCP_TEXT, data) : show("air_num", AIR_NUM_TEXT, data);
    const amt = Math.round(Number(input) * 100) / 100;
    if (!/^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(input) || !(amt >= 1 && amt <= 500)) {
      return invalid("Enter an amount from 1 to 500.");
    }
    const fee = await moolreCustomerCharge(admin, amt, "airtime");
    const item: Item = { kind: "airtime", id: "", label: "Talktime", price: amt, field: "Beneficiary number" };
    const text =
      "Confirm Talktime\nNetwork: " + (data.airNetName || "") +
      "\nNumber: " + data.airPhone +
      "\nAmount: " + amt.toFixed(2) + " GHS\n1 Confirm\n2 Cancel";
    return show("confirm", text, { ...data, item, recipient: data.airPhone, fee });
  }

  if (state === "service") {
    const cats: any[] = data.cats || [];
    if (n === 0) return show("menu", menuText(data.vendorName, data.airOn), data);
    if (n >= 1 && n <= cats.length) {
      const nd = { ...data, categoryId: cats[n - 1].id, group: "", groups: [] as string[] };
      // Instant Data: choose the package type first (Normal, Video, Social, Midnight...)
      const groups = await getGroups(admin, data.vendorId, nd.categoryId);
      if (groups.length > 1) {
        return show("ptype", groupsText(groups, await typeLabels(admin)), { ...nd, groups });
      }
      // Only one type: no menu, but its name is still left out (the gateway rejects words like Data)
      if (groups.length === 1) nd.group = groups[0];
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

  // Package type menu
  if (state === "ptype") {
    const groups: string[] = data.groups || [];
    if (n === 0) return show("service", servicesText(data.cats || []), { ...data, group: "", groups: [] });
    if (n >= 1 && n <= groups.length) {
      const nd = { ...data, group: groups[n - 1] };
      const r = await renderPackages(admin, nd, 1);
      if (!r) return invalid("No packages available.");
      return show("package", r.text, { ...nd, pageItems: r.pageItems, page: r.page, hasMore: r.hasMore });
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
      if (data.group && (data.groups || []).length > 1) {
        return show("ptype", groupsText(data.groups, await typeLabels(admin)), data);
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
      const fee = await itemFee(admin, data.item);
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
    const fee = await itemFee(admin, data.item);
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
