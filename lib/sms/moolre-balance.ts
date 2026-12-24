// Reads the Moolre SMS credit balance (SMS Account Status, type 2).
// Server only: uses the same MOOLRE_VAS_KEY the site already sends SMS with.
const URL_STATUS = "https://api.moolre.com/open/sms/status";

export type SmsBalance = { ok: boolean; balance: number | null; note: string };

export async function moolreSmsBalance(): Promise<SmsBalance> {
  const key = process.env.MOOLRE_VAS_KEY;
  if (!key) return { ok: false, balance: null, note: "MOOLRE_VAS_KEY not set" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(URL_STATUS, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-VASKEY": key },
      body: JSON.stringify({ type: 2 }),
      cache: "no-store",
      signal: ctrl.signal,
    });
    const j: any = await res.json().catch(() => null);
    const raw = j && j.data ? j.data.balance : undefined;
    const n = Number(raw);
    if (j && Number(j.status) === 1 && raw !== undefined && raw !== null && Number.isFinite(n)) {
      return { ok: true, balance: n, note: "" };
    }
    console.log("moolre sms balance: unexpected reply", res.status, j && j.code, j && j.message);
    return { ok: false, balance: null, note: String((j && j.message) || "HTTP " + res.status) };
  } catch (e: any) {
    console.log("moolre sms balance failed", e && e.message);
    return { ok: false, balance: null, note: "Moolre not reachable" };
  } finally {
    clearTimeout(timer);
  }
}

// END OF FILE
