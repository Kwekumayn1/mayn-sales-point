// Read-only lookup of a payment, used by "Check payments" (by hand and every
// 2 hours). It asks every provider the order may have used: Yebeck, Paystack
// and PaySwitch (their records are in payswitch_tx) and Moolre. A paid answer
// from any of them wins; otherwise the company that handled the payment is shown. It never changes an order by itself.
import { transactionsFor, payswitchStatus, setTransactionStatus } from "@/lib/payments/payswitch";
import { isPaystackId } from "@/lib/payments/paystack";
import { isYebeckId } from "@/lib/payments/yebeck";

const SUCCESS_WORDS = ["success", "successful", "1", "paid"];

const providerOf = (id: string) => (isPaystackId(id) ? "Paystack" : isYebeckId(id) ? "Yebeck" : "PaySwitch");

async function lookupPayswitch(txs: any[]) {
  let last: any = null;
  for (const t of txs) {
    const id = String(t.transaction_id);
    const st = await payswitchStatus(id);
    if (st.paid) {
      await setTransactionStatus(id, "approved", st.payer);
      return {
        ok: true,
        found: true,
        provider: providerOf(id),
        code: st.code,
        message: st.reason,
        txstatus: "success",
        amount: st.amount || String(t.amount),
        payer: st.payer || String(t.payer || ""),
        thirdpartyref: id,
        ts: "",
      };
    }
    if (st.final && st.ok) await setTransactionStatus(id, "failed");
    // The newest record that got a clear answer is the one to show
    if (!last || (!last.st.ok && st.ok)) last = { st, id, t };
  }
  if (!last || !last.st.ok) {
    const who = last ? providerOf(last.id) : "PaySwitch";
    return { ok: false, provider: who, error: (last && last.st.error) || "Could not reach " + who + "." };
  }
  return {
    ok: true,
    found: true,
    provider: providerOf(last.id),
    code: last.st.code,
    message: last.st.reason,
    txstatus: last.st.status || "pending",
    final: !!last.st.final,
    // Payment page opened, but the customer never asked for the prompt
    noPrompt: !last.st.final && last.t.status === "started" && !last.t.provider_ref,
    amount: last.st.amount || String(last.t.amount ?? ""),
    payer: last.st.payer || String(last.t.payer || ""),
    thirdpartyref: last.id,
    ts: "",
  };
}

function isPaid(look: any): boolean {
  return !!(look && look.ok && look.found && SUCCESS_WORDS.indexOf(String(look.txstatus)) >= 0);
}

// Asks every provider; a paid answer wins, otherwise the most useful answer
export async function lookupMoolre(reference: string): Promise<any> {
  const txs = await transactionsFor(reference);
  let other: any = null;
  if (txs.length > 0) {
    other = await lookupPayswitch(txs);
    if (isPaid(other)) return other;
  }
  const m = await lookupMoolreOnly(reference);
  if (isPaid(m) || !other) return m;
  // Not paid anywhere: show the company the payment was really sent to, never Moolre's "not found"
  return other;
}

async function lookupMoolreOnly(reference: string): Promise<any> {
  const production = process.env.MOOLRE_PRODUCTION === "true";
  const url = production
    ? "https://api.moolre.com/open/transact/status"
    : "https://sandbox.moolre.com/open/transact/status";

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.MOOLRE_API_USER) headers["X-API-USER"] = process.env.MOOLRE_API_USER;
  if (process.env.MOOLRE_PUBLIC_KEY) headers["X-API-PUBKEY"] = process.env.MOOLRE_PUBLIC_KEY;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: 1,
        idtype: "1",
        id: reference,
        accountnumber: process.env.MOOLRE_ACCOUNT_NUMBER,
      }),
      signal: controller.signal,
    });
  } catch (e: any) {
    clearTimeout(timer);
    const why = e && e.name === "AbortError" ? "Moolre took too long to answer." : String((e && e.message) || e);
    return { ok: false, provider: "Moolre", error: "Could not reach Moolre: " + why };
  }
  clearTimeout(timer);

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!json) {
    return { ok: false, provider: "Moolre", error: "Moolre sent an unreadable answer (HTTP " + res.status + ")." };
  }

  const d: any = json.data || {};
  const message = Array.isArray(json.message) ? json.message[0] : json.message;
  // For an unknown payment Moolre answers txstatus 3 with "Transaction not found": that is no record
  const hasTx = d.txstatus !== undefined && d.txstatus !== null && !/not\s*found/i.test(String(message || ""));
  return {
    ok: true,
    found: hasTx,
    provider: "Moolre",
    code: json.code ? String(json.code) : "",
    message: message ? String(message) : "",
    txstatus: hasTx ? String(d.txstatus).toLowerCase() : "",
    amount: d.amount !== undefined ? String(d.amount) : "",
    payer: d.payer ? String(d.payer) : "",
    thirdpartyref: d.thirdpartyref ? String(d.thirdpartyref) : "",
    ts: d.ts ? String(d.ts) : "",
  };
}

// Turns Moolre's answer plus our order price into a plain verdict.
export function judge(look: any, unitPrice: any) {
  const who = (look && look.provider) || "Moolre";
  if (!look || !look.ok) {
    return { code: "error", text: (look && look.error) || "The check failed." };
  }
  if (!look.found) {
    return {
      code: "not_found",
      text: "Not paid. No payment request was found for this order.",
    };
  }
  if (SUCCESS_WORDS.indexOf(look.txstatus) < 0) {
    if (look.noPrompt) {
      return { code: "not_paid", text: "Not paid. The customer opened the " + who + " payment page but did not ask for the prompt." };
    }
    if (look.final) {
      return { code: "not_paid", text: "Not paid. " + who + " says this payment failed." + (look.message ? " Reason: " + look.message : "") };
    }
    if (look.final === false) {
      return { code: "not_paid", text: "Not paid yet. " + who + " is still waiting for the customer to approve the prompt." };
    }
    return {
      code: "not_paid",
      text: who + " does not show this payment as successful (its status: " + look.txstatus + ")." + (look.message ? " " + look.message : ""),
    };
  }
  const diff = Math.abs(Number(look.amount) - Number(unitPrice));
  // Some PaySwitch answers give the amount in pesewas
  const diffPesewas = Math.abs(Number(look.amount) / 100 - Number(unitPrice));
  // Yebeck adds its own 0.3% (up to GHS 25) to what the customer pays, so its record may
  // show our amount or our amount plus that charge. Less than our amount is never accepted.
  const over = Number(look.amount) - Number(unitPrice);
  const yebeckOk = who === "Yebeck" && over > -0.005 && over <= Math.min(25, Number(unitPrice) * 0.003) + 0.011;
  if (!(diff < 0.01) && !yebeckOk && !(who === "PaySwitch" && diffPesewas < 0.01)) {
    return {
      code: "paid_mismatch",
      text: who + " shows a successful payment of " + look.amount + ", but the order price is " + Number(unitPrice).toFixed(2) + ".",
    };
  }
  return { code: "paid_ok", text: "Paid on " + who + ". The amount matches the order." };
}

// END OF FILE
