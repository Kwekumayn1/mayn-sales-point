// Yebeck payments and our records (payswitch_tx, IDs like "YBK-123456789012").
import { createAdminClient } from "@/lib/supabase/admin";
import { yebeckCollect, yebeckStatus, yebeckNetworkFor, YebeckNetwork, YebeckCollect } from "@/lib/payments/yebeck";

async function save(id: string, row: any) {
  const admin: any = createAdminClient();
  const { error } = await admin
    .from("payswitch_tx")
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq("transaction_id", id);
  if (error) console.error("Yebeck record not saved", id, JSON.stringify(row), error.message);
}

// Sends the prompt for a saved record and keeps Yebeck's reference
export async function yebeckSend(row: any, payer: string, network: YebeckNetwork): Promise<YebeckCollect> {
  const id = String(row.transaction_id);
  const r = await yebeckCollect({ id, payer, network, amount: row.amount, reference: String(row.reference) });
  if (r.kind === "sent") await save(id, { provider_ref: r.ref });
  else if (r.kind === "error") await save(id, { status: "failed" });
  return r;
}

// Yebeck never answered the first request: ask again with the SAME key and details.
// It gives back the original payment, so the customer is never charged twice.
// A refusal here changes nothing, because the first request may still be alive.
export async function yebeckRecover(row: any, network: YebeckNetwork | null): Promise<string> {
  if (!row || row.provider_ref || !row.payer || !network) return "";
  const id = String(row.transaction_id);
  const r = await yebeckCollect({ id, payer: String(row.payer), network, amount: row.amount, reference: String(row.reference), tries: 1 });
  if (r.kind !== "sent") return "";
  await save(id, { provider_ref: r.ref });
  return r.ref;
}

export async function yebeckStatusFor(row: any) {
  let ref = String((row && row.provider_ref) || "");
  // A USSD prompt from the last 90 seconds without a reference yet
  if (!ref && row && row.kind === "prompt" && row.status === "pending" && Date.now() - new Date(row.created_at).getTime() < 90000) {
    ref = await yebeckRecover(row, yebeckNetworkFor(String(row.payer || "")));
  }
  if (ref) {
    const st = await yebeckStatus(ref);
    return { ...st, payer: st.payer || String(row.payer || "") };
  }
  // Payment page opened but no prompt sent, or no reference from Yebeck:
  // keep waiting. A signed Yebeck webhook can still fill the reference in.
  return {
    ok: true,
    paid: false,
    final: false,
    code: "",
    status: "pending",
    reason: "",
    amount: "",
    payer: String((row && row.payer) || ""),
    error: undefined as string | undefined,
  };
}

// Finds our record for a signed Yebeck webhook
export async function rowForWebhook(rec: any): Promise<any | null> {
  const ref = String((rec && rec.reference) || "");
  if (!ref) return null;
  const admin: any = createAdminClient();
  const { data } = await admin.from("payswitch_tx").select("*").eq("provider_ref", ref).maybeSingle();
  if (data) return data;
  // The request timed out before we got the reference: match by our own order reference
  const m = String(rec.narration || "").match(/MSP-[A-Z0-9-]+/i);
  if (!m) return null;
  const { data: rows } = await admin
    .from("payswitch_tx")
    .select("*")
    .eq("reference", m[0])
    .like("transaction_id", "YBK-%")
    .is("provider_ref", null)
    .eq("status", "pending")
    .limit(2);
  if (!rows || rows.length !== 1) return null;
  await save(String(rows[0].transaction_id), { provider_ref: ref });
  return { ...rows[0], provider_ref: ref };
}

// END OF FILE
