// Confirms a MoMo purchase of USSD sessions with Moolre and adds the sessions once.
import { lookupMoolre, judge } from "@/lib/payments/moolre-lookup";

export type UssdMomoCheck = { code: string; changed: boolean };

export async function confirmUssdMomo(admin: any, row: any): Promise<UssdMomoCheck> {
  if (!row || row.status !== "pending_payment") return { code: "already_done", changed: false };

  const look: any = await lookupMoolre(row.reference);
  const verdict: any = judge(look, row.amount);
  const code: string = typeof verdict === "string" ? verdict : (verdict && verdict.code) || "error";
  if (code !== "paid_ok") return { code, changed: false };

  const payer = look && look.payer ? String(look.payer) : null;
  const { data, error } = await admin.rpc("credit_ussd_momo", {
    p_reference: row.reference,
    p_payer: payer,
  });
  if (error) {
    console.error("credit_ussd_momo failed:", row.reference, error.message);
    return { code: "error", changed: false };
  }
  return { code: "paid_ok", changed: data === true };
}

// END OF FILE
