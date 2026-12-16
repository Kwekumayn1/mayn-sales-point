// Finds out which number paid an order (asks Moolre, or PaySwitch for PaySwitch payments).
import { transactionsFor, payswitchStatus } from "@/lib/payments/payswitch";

// 0XXXXXXXXX when it looks like a Ghana number, "" otherwise
export function cleanPayer(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.indexOf("233") === 0 && d.length === 12) return "0" + d.slice(3);
  if (d.length === 10 && d.charAt(0) === "0") return d;
  if (d.length === 9) return "0" + d;
  return "";
}

export async function fetchMoolrePayer(reference: string): Promise<string> {
  // Started on PaySwitch: the paying number comes from PaySwitch or our record
  const txs = await transactionsFor(reference);
  if (txs.length > 0) {
    for (const t of txs) {
      const st = await payswitchStatus(String(t.transaction_id));
      if (st.paid) return cleanPayer(st.payer || t.payer);
    }
    return cleanPayer(txs[0].payer);
  }

  const base =
    process.env.MOOLRE_PRODUCTION === "true"
      ? "https://api.moolre.com"
      : "https://sandbox.moolre.com";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.MOOLRE_API_USER) headers["X-API-USER"] = process.env.MOOLRE_API_USER;
  if (process.env.MOOLRE_PUBLIC_KEY) headers["X-API-PUBKEY"] = process.env.MOOLRE_PUBLIC_KEY;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(base + "/open/transact/status", {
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
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    const data = json && json.data && typeof json.data === "object" ? json.data : {};
    return cleanPayer(data.payer);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

// END OF FILE
