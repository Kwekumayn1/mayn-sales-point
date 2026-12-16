import { NextResponse } from "next/server";
import { transactionById } from "@/lib/payments/payswitch";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The customer comes back here from the PaySwitch payment page.
// PaySwitch adds ?code=..&status=.. to the address; we ignore those and
// ask PaySwitch for the real status, then send the customer on to the
// page they would have seen with Moolre.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("t") || url.searchParams.get("transaction_id") || "";
  const site = String(process.env.SITE_URL || url.origin).replace(/\/+$/, "");
  const row = await transactionById(raw);
  if (!row) return NextResponse.redirect(site + "/");
  if (row.status !== "approved") {
    try {
      const result = await checkTransaction(row);
      console.log("payswitch return", row.transaction_id, row.reference, result);
    } catch (e: any) {
      console.log("payswitch return check failed", row.transaction_id, e && e.message);
    }
  }
  const to = String(row.redirect || "");
  return NextResponse.redirect(to.indexOf("http") === 0 ? to : site + "/");
}

// PaySwitch may also post the result here
export async function POST(request: Request) {
  return GET(request);
}

// END OF FILE
