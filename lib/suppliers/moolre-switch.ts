// Moving Airtime and Instant Data between Muviin and Moolre: used by the admin buttons and by
// the automatic switch when the Muviin money is finished.
import { moolreBundles, refreshMoolrePrices } from "@/lib/suppliers/moolre-sales";
import { muviinBalance } from "@/lib/suppliers/muviin";
import { isBalanceFailure } from "@/lib/suppliers/send-batch";

export type What = "airtime" | "instant";
type Done = { ok: true; off: string[] } | { ok: false; message: string };

async function readSettings(admin: any, keys: string[]): Promise<Record<string, string>> {
  const { data } = await admin.from("msp_settings").select("key, value").in("key", keys);
  const out: Record<string, string> = {};
  for (const r of (data || []) as any[]) out[r.key] = String(r.value ?? "");
  return out;
}

export async function setReseller(admin: any, what: What, to: "muviin" | "moolre"): Promise<Done> {
  if (to === "moolre") {
    // Never switch to something that cannot deliver
    const r = await moolreBundles();
    if (!r.ok) return { ok: false, message: "Moolre is not ready: " + r.message };
    if (what === "instant") await refreshMoolrePrices(admin, r.bundles);
  }
  // Instant Data: the supplier and the prices change together, or not at all
  if (what === "instant") {
    const { data, error } = await admin.rpc("instant_apply", { p_to: to });
    return error ? { ok: false, message: error.message } : { ok: true, off: (data && data.off) || [] };
  }
  // Airtime: the vendor's share comes out of the supplier's discount, so it changes with the supplier
  const s = await readSettings(admin, ["airtime_supplier", "airtime_vendor_percent", "airtime_percent_muviin", "moolre_vendor_percent"]);
  const save: { key: string; value: string }[] = [{ key: "airtime_supplier", value: to }];
  if (s.airtime_supplier !== to) {
    const share = to === "moolre" ? s.moolre_vendor_percent || "1" : s.airtime_percent_muviin || s.airtime_vendor_percent || "0";
    save.push({ key: "airtime_vendor_percent", value: share });
    if (to === "moolre") save.push({ key: "airtime_percent_muviin", value: s.airtime_vendor_percent || "0" });
  }
  const { error } = await admin.from("msp_settings").upsert(save, { onConflict: "key" });
  return error ? { ok: false, message: error.message } : { ok: true, off: [] };
}

// Under this, the Muviin wallet counts as finished (it cannot buy the common GHS 10 package)
export const MUVIIN_FINISHED = 10;

// Once Muviin has refused a paid order for lack of money AND its balance is under GHS 10, both
// products move to Moolre for good. The refused orders then go out through Moolre by themselves.
// Works once: it turns itself off, so going back to Muviin later stays the admin's choice.
export async function autoSwitchToMoolre(admin: any): Promise<string> {
  const s = await readSettings(admin, ["moolre_auto_switch", "airtime_supplier", "instant_supplier"]);
  if (s.moolre_auto_switch !== "on") return "";
  const todo = (["airtime", "instant"] as What[]).filter((w) => s[w + "_supplier"] !== "moolre");
  if (todo.length) {
    const { data: refused } = await admin
      .from("orders")
      .select("supplier_message")
      .eq("supplier", "muviin")
      .eq("status", "paid")
      .eq("supplier_status", "failed")
      .is("supplier_order_id", null)
      .limit(50);
    if (!((refused || []) as any[]).some((o) => isBalanceFailure(o.supplier_message))) return "";
    const bal = await muviinBalance();
    if (!bal.ok || bal.balance >= MUVIIN_FINISHED) return "";
    for (const w of todo) {
      const r = await setReseller(admin, w, "moolre");
      if (!r.ok) {
        console.log("auto switch to Moolre not done", w, r.message);
        return ""; // still armed: tries again next minute
      }
    }
  }
  await admin.from("msp_settings").upsert([{ key: "moolre_auto_switch", value: "off" }], { onConflict: "key" });
  console.log("auto switch: now on Moolre", todo.join(", "));
  return "switched";
}

// END OF FILE
