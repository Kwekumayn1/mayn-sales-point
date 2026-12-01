// Direct Mobile Money prompt (Moolre "Mobile Money Collection API").
// This call moves money, so it is never retried blindly. The one repeat
// below only happens after Moolre says the number was verified, and it
// uses the same order reference, so a customer cannot be charged twice.

export type PromptResult =
  | { kind: "sent" }
  | { kind: "otp" }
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

// What a Moolre answer means. "verified" = the code was accepted,
// but the prompt still has to be requested.
function meaning(r: Reply): PromptResult | "verified" {
  if (r.kind === "noanswer") return { kind: "uncertain" };
  if (r.kind === "bad") return { kind: "error", message: r.message };

  const code = r.code;
  const msg = r.message;

  // Code accepted ("Phone number verification successful")
  if (code === "TP17" || /verification successful/i.test(msg)) return "verified";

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
}): Promise<PromptResult> {
  const body: Record<string, any> = {
    type: 1,
    channel: params.channel,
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
    sessionidSent: sendSession,
  });

  // Code accepted: now ask Moolre to push the prompt (same reference)
  if (result === "verified") {
    const second = await callMoolre(body);
    result = meaning(second);
    console.log("Moolre prompt reply after verification", {
      code: second.kind === "reply" ? second.code : second.kind,
    });
    if (result === "verified") {
      // Verified twice with no prompt: let the customer check Order Status
      result = { kind: "uncertain" };
    }
  }

  return result as PromptResult;
}

// END OF FILE
