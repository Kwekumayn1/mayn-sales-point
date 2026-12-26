// Direct Mobile Money prompt (Moolre "Mobile Money Collection API").
// This call moves money, so it is never retried blindly. Repeats only
// happen after Moolre says the number was verified, and always use the
// same order reference, so a customer cannot be charged twice.

import { activeProvider, payswitchPrompt, paystackPrompt, yebeckPrompt, paystackOtpFor } from "@/lib/payments/payswitch";

export type PromptResult =
  | { kind: "sent" }
  | { kind: "otp" }
  | { kind: "verified" }
  | { kind: "uncertain" }
  | { kind: "error"; message: string };

type Reply =
  | { kind: "reply"; code: string; status: string; message: string }
  | { kind: "noanswer" }
  | { kind: "bad"; message: string };

function paymentUrl(): string {
  return process.env.MOOLRE_PRODUCTION === "true"
    ? "https://api.moolre.com/open/transact/payment"
    : "https://sandbox.moolre.com/open/transact/payment";
}

// Moolre channel codes: 13 = MTN, 6 = Telecel, 7 = AT
export function channelForNumber(local: string): string | null {
  const p = String(local || "").slice(0, 3);
  if (["024", "025", "053", "054", "055", "059"].indexOf(p) !== -1) return "13";
  if (["020", "050"].indexOf(p) !== -1) return "6";
  if (["026", "027", "056", "057"].indexOf(p) !== -1) return "7";
  return null;
}

// Moolre now wants the network as a name; the old numbers are deprecated
function channelName(code: string): string {
  if (code === "13") return "MTN";
  if (code === "6") return "TELECEL";
  if (code === "7") return "AT";
  return code;
}

async function callMoolre(body: Record<string, any>): Promise<Reply> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.MOOLRE_API_USER) headers["X-API-USER"] = process.env.MOOLRE_API_USER;
  if (process.env.MOOLRE_PUBLIC_KEY) headers["X-API-PUBKEY"] = process.env.MOOLRE_PUBLIC_KEY;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let text = "";
  let httpStatus = 0;
  try {
    const res = await fetch(paymentUrl(), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    httpStatus = res.status;
    text = await res.text();
  } catch {
    // Timed out or dropped: we cannot know whether the prompt went out
    return { kind: "noanswer" };
  } finally {
    clearTimeout(timer);
  }

  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!json) {
    return { kind: "bad", message: "Non-JSON reply (status " + httpStatus + ")" };
  }
  const message = Array.isArray(json.message)
    ? json.message.join(" ")
    : String(json.message ?? "");
  return {
    kind: "reply",
    code: String(json.code ?? "").toUpperCase(),
    status: String(json.status ?? ""),
    message,
  };
}

// What a Moolre answer means
function meaning(r: Reply): PromptResult {
  if (r.kind === "noanswer") return { kind: "uncertain" };
  if (r.kind === "bad") return { kind: "error", message: r.message };

  const code = r.code;
  const msg = r.message;

  // Code accepted ("Phone number verification successful"), prompt not sent yet
  if (code === "TP17" || /verification successful/i.test(msg)) return { kind: "verified" };

  // A code is needed, or the code was wrong or expired
  if (code === "TP14" || code === "TP19" || code === "TP15") return { kind: "otp" };
  if (/complete the verification/i.test(msg)) return { kind: "otp" };

  // Outcome unknown: the prompt may still arrive, so never resend
  if (code === "TP18" || code === "TP11" || code === "TR01" || code === "TR02") {
    return { kind: "uncertain" };
  }

  // Prompt sent (TR099)
  if (r.status === "1") return { kind: "sent" };

  return {
    kind: "error",
    message: (code ? code + " " : "") + (msg || "Request refused"),
  };
}

export async function requestMoolrePrompt(params: {
  channel: string;
  payer: string; // 0XXXXXXXXX
  amount: string; // e.g. "5.99"
  externalref: string; // must be unique
  otpcode?: string;
  sessionid?: string; // Uzo USSD session ID, sent only when the switch is on
  stopAfterVerify?: boolean; // true: report "verified" instead of pushing the prompt now
}): Promise<PromptResult> {
  // PaySwitch switched on: send the prompt there (no OTP step)
  // (A code typed for a Moolre payment that started earlier still goes to Moolre.)
  // A code typed for an order waiting on a Paystack code goes to Paystack
  if (params.otpcode) {
    const ps = await paystackOtpFor(params.externalref, params.otpcode);
    if (ps) return ps;
  }
  if (!params.otpcode) {
    const ussdProvider = await activeProvider("ussd");
    if (ussdProvider === "payswitch") {
      return await payswitchPrompt({ payer: params.payer, amount: params.amount, reference: params.externalref });
    }
    if (ussdProvider === "yebeck") {
      return await yebeckPrompt({ payer: params.payer, amount: params.amount, reference: params.externalref });
    }
    if (ussdProvider === "paystack") {
      return await paystackPrompt({ payer: params.payer, amount: params.amount, reference: params.externalref });
    }
  }

  const body: Record<string, any> = {
    type: 1,
    channel: channelName(String(params.channel)),
    currency: "GHS",
    payer: params.payer,
    amount: params.amount,
    externalref: params.externalref,
    accountnumber: process.env.MOOLRE_ACCOUNT_NUMBER,
  };
  if (params.otpcode) body.otpcode = params.otpcode;

  // The switch: only when MOOLRE_SEND_SESSIONID is exactly "true"
  const sendSession =
    process.env.MOOLRE_SEND_SESSIONID === "true" && !!params.sessionid;
  if (sendSession) body.sessionid = params.sessionid;

  const first = await callMoolre(body);
  let result = meaning(first);
  console.log("Moolre prompt reply", {
    code: first.kind === "reply" ? first.code : first.kind,
    withCode: !!params.otpcode,
    codeLength: params.otpcode ? String(params.otpcode).length : 0,
    channel: body.channel,
    sessionidSent: sendSession,
    message: first.kind === "reply" ? first.message.slice(0, 160) : "",
  });

  if (result.kind === "verified") {
    if (params.stopAfterVerify) return result;
    // Code accepted: now ask Moolre to push the prompt (same reference)
    const second = await callMoolre(body);
    result = meaning(second);
    console.log("Moolre prompt reply after verification", {
      code: second.kind === "reply" ? second.code : second.kind,
      message: second.kind === "reply" ? second.message.slice(0, 160) : "",
    });
    if (result.kind === "verified") result = { kind: "uncertain" };
  }

  return result;
}

// END OF FILE
