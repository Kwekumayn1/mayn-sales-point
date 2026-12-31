// Platform fees, read from the fee_settings table.
// If the settings cannot be read, no fee is charged and no SMS is sent,
// so a database problem can never make a customer pay a wrong amount.

export type FeeSettings = {
  orderFee: number;
  walletOrderFee: number; // charged to the vendor's purchase wallet on Buy for Customer orders
  payswitchPercent: number; // % of the price on customer MoMo payments, for PaySwitch's charge
  ussdSubPercent: number; // % of the price on customer MoMo payments, for the USSD subscription
  sessionMomoPercent: number;
  paidSmsEnabled: boolean;
  paidSmsTemplate: string;
};

const NONE: FeeSettings = {
  orderFee: 0,
  walletOrderFee: 0,
  payswitchPercent: 0,
  ussdSubPercent: 0,
  sessionMomoPercent: 0,
  paidSmsEnabled: false,
  paidSmsTemplate: "",
};
let cached: { value: FeeSettings; at: number } | null = null;

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export async function getFeeSettings(admin: any): Promise<FeeSettings> {
  if (cached && Date.now() - cached.at < 30000) return cached.value;
  try {
    const { data, error } = await admin
      .from("fee_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return NONE;
    const value: FeeSettings = {
      orderFee: Math.max(0, round2(Number(data.order_fee))),
      walletOrderFee: Math.max(0, round2(Number(data.wallet_order_fee) || 0)),
      payswitchPercent: pct(data.payswitch_fee_percent),
      ussdSubPercent: pct(data.ussd_sub_fee_percent),
      sessionMomoPercent: Math.max(0, Number(data.ussd_session_momo_percent) || 0),
      paidSmsEnabled: data.paid_sms_enabled === true,
      paidSmsTemplate: typeof data.paid_sms_template === "string" ? data.paid_sms_template.trim() : "",
    };
    cached = { value, at: Date.now() };
    return value;
  } catch {
    return NONE;
  }
}

// A percentage setting, kept between 0 and 10
function pct(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : 0;
}

// The percentage part of the customer service charge (PaySwitch + USSD subscription)
export function percentCharge(price: number, s: FeeSettings): number {
  return round2((Number(price) * (s.payswitchPercent + s.ussdSubPercent)) / 100);
}

// Full service charge on a customer MoMo data order: flat fee + percentage of the price
export function customerOrderFee(price: number, s: FeeSettings): number {
  return round2(s.orderFee + percentCharge(price, s));
}

// Instant Data sold at Moolre's exact price carries no normal service charge (and no payment SMS);
// only moolreCustomerCharge below is added.
// True for Moolre-only packages always, and for the others while Instant Data goes through Moolre.
export async function exactPriceItem(admin: any, variantId: any): Promise<boolean> {
  if (!variantId) return false;
  try {
    const { data: b } = await admin.from("muviin_bundles").select("variant_id, bundle_id").eq("variant_id", variantId).maybeSingle();
    if (!b) return false;
    if (Number(b.bundle_id) === 0) return true;
    const { data: s } = await admin.from("msp_settings").select("value").eq("key", "instant_supplier").maybeSingle();
    return !!s && s.value === "moolre";
  } catch {
    return false;
  }
}

// Airtime and Instant Data sold through Moolre: the customer covers the payment company's charge for
// taking the money out again (msp_settings moolre_customer_percent, 1.1 for Yebeck), rounded up to
// the pesewa. If it cannot be read, nothing is charged.
export async function moolreCustomerCharge(admin: any, price: number, what: "airtime" | "exact"): Promise<number> {
  try {
    const { data } = await admin.from("msp_settings").select("key, value").in("key", ["moolre_customer_percent", "airtime_supplier"]);
    const get = (k: string) => String(((data || []) as any[]).find((r) => r.key === k)?.value ?? "");
    if (what === "airtime" && get("airtime_supplier") !== "moolre") return 0;
    const p = Math.min(5, pct(get("moolre_customer_percent")));
    return Math.max(0, Math.ceil(Number(price) * p - 0.000001) / 100) || 0;
  } catch {
    return 0;
  }
}

// The fee on a MoMo purchase of USSD sessions
export function sessionMomoFee(price: number, s: FeeSettings): number {
  return round2((Number(price) * s.sessionMomoPercent) / 100);
}

// Saves an order's service fee. Returns false if it could not be saved,
// in which case the caller must not charge it.
export async function recordOrderFee(admin: any, orderNumber: string, fee: number): Promise<boolean> {
  if (!(fee > 0)) return false;
  try {
    const { error } = await admin
      .from("order_fees")
      .upsert({ order_number: orderNumber, fee: round2(fee) }, { onConflict: "order_number" });
    return !error;
  } catch {
    return false;
  }
}

export async function orderFeeOf(admin: any, orderNumber: string): Promise<number> {
  try {
    const { data } = await admin
      .from("order_fees")
      .select("fee")
      .eq("order_number", orderNumber)
      .maybeSingle();
    return data ? round2(Number(data.fee)) : 0;
  } catch {
    return 0;
  }
}

// What the customer must pay for an order: its price plus any service fee
export async function orderTotalDue(admin: any, orderNumber: string, unitPrice: any): Promise<number> {
  return round2(Number(unitPrice) + (await orderFeeOf(admin, orderNumber)));
}

// END OF FILE
