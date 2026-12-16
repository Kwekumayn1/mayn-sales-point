// Confirms an instant wallet top-up (Moolre or PaySwitch) and credits the Purchase wallet once.
// When the money is credited, the vendor gets one "wallet loaded" SMS.
import { lookupMoolre, judge } from "@/lib/payments/moolre-lookup";
import { sendSms } from "@/lib/sms/provider";
import { ghanaLocal } from "@/lib/phone";

export type TopupCheck = { code: string; changed: boolean };

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      }
    );
  });
}

// Purchase wallet balance after the top-up (adds up the ledger in pages)
async function purchaseBalance(admin: any, vendorId: string): Promise<number | null> {
  try {
    let total = 0;
    for (let page = 0; page < 20; page++) {
      const { data, error } = await admin
        .from("wallet_transactions")
        .select("amount")
        .eq("vendor_id", vendorId)
        .eq("wallet_type", "purchase")
        .order("id", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) return null;
      const rows: any[] = data || [];
      for (const r of rows) total += Number(r.amount || 0);
      if (rows.length < 1000) return Math.round(total * 100) / 100;
    }
    return null;
  } catch {
    return null;
  }
}

// One SMS to the vendor: "your wallet is loaded". Never blocks the top-up.
async function smsWalletLoaded(admin: any, reference: string) {
  try {
    const { data: t } = await admin
      .from("online_topups")
      .select("vendor_id, amount, reference")
      .eq("reference", reference)
      .maybeSingle();
    if (!t || !t.vendor_id) return;
    const { data: v } = await admin.from("profiles").select("phone").eq("id", t.vendor_id).maybeSingle();
    const local = ghanaLocal(v && v.phone);
    if (!local) return;
    const bal = await purchaseBalance(admin, String(t.vendor_id));
    const text =
      "Your wallet is loaded successfully with GHS " +
      Number(t.amount).toFixed(2) +
      " (ref " +
      reference +
      ")." +
      (bal !== null ? " New balance: GHS " + bal.toFixed(2) + "." : "") +
      " Happy selling!";
    const ok = await withTimeout(sendSms("233" + local.slice(1), text.slice(0, 160), "wl-" + reference), 8000, false);
    console.log("wallet loaded SMS", reference, ok ? "sent" : "not sent");
  } catch (e: any) {
    console.log("wallet loaded SMS error", reference, e && e.message);
  }
}

export async function confirmWalletTopup(admin: any, row: any): Promise<TopupCheck> {
  if (!row || row.status !== "pending_payment") return { code: "already_done", changed: false };

  const look: any = await lookupMoolre(row.reference);
  const verdict: any = judge(look, row.total);
  const code: string = typeof verdict === "string" ? verdict : (verdict && verdict.code) || "error";
  if (code !== "paid_ok") return { code, changed: false };

  const payer = look && look.payer ? String(look.payer) : null;
  const { data, error } = await admin.rpc("credit_online_topup", {
    p_reference: row.reference,
    p_payer: payer,
  });
  if (error) return { code: "error", changed: false };

  // credit_online_topup answers true only for the call that actually credited,
  // so the SMS goes out exactly once
  const changed = data === true;
  if (changed) await smsWalletLoaded(admin, String(row.reference));
  return { code: "paid_ok", changed };
}

// END OF FILE
                         
