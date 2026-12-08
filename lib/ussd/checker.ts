// USSD menu option 4: Results Checker vouchers (BECE / WASSCE).
// CheckerPort sends the MoMo prompt to the number that dialled.
// The voucher is texted once paid, so this option needs the admin's
// "Text the customer" switch on (Results Checker admin page).
import type { Step } from "@/lib/ussd/core";
import { localPhone } from "@/lib/ussd/core";
import { loadServices, getCheckerSettings, createCheckerOrder } from "@/lib/checker/orders";

type Choice = { key: string; label: string; price: number };

function show(state: string, message: string, data: any): Step {
  return { message, end: false, state, data: { ...data, last: message } };
}
function done(message: string, data: any): Step {
  return { message, end: true, state: "done", data };
}

function short(label: string): string {
  return label.replace(" Checker Voucher", " Voucher").slice(0, 22);
}

export async function checkerStart(admin: any, data: any): Promise<Step> {
  const st = await getCheckerSettings(admin);
  if (!st.ussd || !st.sms) {
    return done("Results Checker is not available on USSD right now. Ask your vendor for their checker link.", data);
  }
  const list: Choice[] = (await loadServices(admin, true))
    .filter((s) => s.kind === "voucher")
    .map((s) => ({ key: s.key, label: s.label, price: s.price }));
  if (list.length === 0) return done("No checker vouchers available right now.", data);
  const text =
    "Results Checker\n" +
    list.map((c, i) => i + 1 + " " + short(c.label) + " GH" + c.price.toFixed(2)).join("\n") +
    "\n0 Back";
  return show("ck_type", text, { ...data, ckList: list });
}

// Returns null when the state is not a checker state
export async function checkerStep(
  admin: any,
  state: string,
  data: any,
  input: string,
  msisdn: string,
  backToMenu: () => Step
): Promise<Step | null> {
  if (state.indexOf("ck_") !== 0) return null;
  const n = /^[0-9]{1,2}$/.test(input) ? parseInt(input, 10) : -1;
  const invalid = (): Step => ({
    message: "Invalid choice.\n" + (data.last || ""),
    end: false,
    state,
    data,
  });

  if (state === "ck_type") {
    const list: Choice[] = data.ckList || [];
    if (n === 0) return backToMenu();
    if (n >= 1 && n <= list.length) {
      const c = list[n - 1];
      const phone = localPhone(msisdn);
      if (!phone) return done("We could not read your number. Please try again.", data);
      const text =
        "Confirm\n" +
        short(c.label) +
        "\nAmount: " +
        c.price.toFixed(2) +
        " GHS\nPay from: " +
        phone +
        "\nVoucher comes by SMS\n1 Confirm\n2 Cancel";
      return show("ck_confirm", text, { ...data, ckPick: c });
    }
    return invalid();
  }

  if (state === "ck_confirm") {
    if (n === 2) return done("Cancelled.", data);
    if (n !== 1) return invalid();
    const c: Choice | undefined = data.ckPick;
    const phone = localPhone(msisdn);
    if (!c || !phone || !data.vendorId) return done("Session expired. Please dial again.", data);
    const r = await createCheckerOrder(admin, {
      vendorId: String(data.vendorId),
      serviceKey: c.key,
      phone,
      channel: "ussd",
    });
    if (!r.ok) return done(r.error, data);
    return done(
      "A MoMo prompt for " +
        c.price.toFixed(2) +
        " GHS is coming to " +
        phone +
        ". Approve it and your voucher will come by SMS.\nMTN: *170# > My Wallet > My Approvals",
      data
    );
  }

  return done("Session expired. Please dial again.", data);
}

// END OF FILE
    
