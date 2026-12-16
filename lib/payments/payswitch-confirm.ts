// Finishes a PaySwitch payment by handing its reference to the SAME
// confirmation code Moolre payments use. That code never trusts the
// message: it asks PaySwitch for the real status before crediting anything.
import { POST as orderHook } from "@/app/api/moolre/webhook/route";
import { POST as walletHook } from "@/app/api/moolre/wallet-webhook/route";
import { POST as listingHook } from "@/app/api/moolre/webhook/listing-webhook/route";
import { POST as ussdPackHook } from "@/app/api/moolre/ussd-webhook/route";
import { payswitchStatus, setTransactionStatus } from "@/lib/payments/payswitch";

// Our references: MSP-W- wallet top-up, MSP-L- own product, MSP-U- USSD pack, others = orders
export async function confirmReference(reference: string): Promise<string> {
  const req = new Request("https://internal.local/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ externalref: reference, reference }),
  });
  let res: Response;
  if (reference.startsWith("MSP-W-")) res = await walletHook(req);
  else if (reference.startsWith("MSP-L-")) res = await listingHook(req);
  else if (reference.startsWith("MSP-U-")) res = await ussdPackHook(req);
  else res = await orderHook(req);
  let note = "";
  try {
    const j: any = await res.json();
    note = String((j && (j.note || j.error)) || (j && j.ok ? "ok" : ""));
  } catch {
    note = "";
  }
  return res.status + " " + note;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Checks one PaySwitch transaction; when paid, confirms it. Returns what happened.
export async function checkTransaction(row: any): Promise<string> {
  const id = String(row.transaction_id);
  const st = await payswitchStatus(id);
  if (st.paid) {
    await setTransactionStatus(id, "approved", st.payer);
    return "paid -> " + (await confirmReference(String(row.reference)));
  }
  if (st.final && st.ok) {
    await setTransactionStatus(id, "failed");
    return "failed (" + st.code + " " + st.reason + ")";
  }
  return "pending" + (st.error ? " (" + st.error + ")" : "");
}

// Watches a prompt payment for up to about 50 seconds
export async function watchTransaction(row: any): Promise<string> {
  let last = "pending";
  for (let i = 0; i < 6; i++) {
    await wait(i === 0 ? 10000 : 8000);
    last = await checkTransaction(row);
    if (last.indexOf("pending") !== 0) return last;
  }
  return last;
}

// END OF FILE
                         
