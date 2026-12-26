import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { transactionById } from "@/lib/payments/payswitch";
import { checkTransaction } from "@/lib/payments/payswitch-confirm";
import { isYebeckId, newYebeckId, yebeckNetworkFor, yebeckReady, YebeckNetwork } from "@/lib/payments/yebeck";
import { yebeckRecover, yebeckSend } from "@/lib/payments/yebeck-pay";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_TRIES = 4; // prompts per payment
const PAGE_MINUTES = 60;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Used by our Yebeck payment page (/pay/yebeck?t=YBK-...).
// The amount always comes from our own record, never from the browser.
export async function POST(request: Request) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const id = String(body.t || "");
  const row = isYebeckId(id) ? await transactionById(id) : null;
  if (!row || row.kind !== "page") return bad("This payment link is not valid.", 404);
  const picked: YebeckNetwork | null = ["mtn", "telecel", "at"].indexOf(body.network) !== -1 ? body.network : null;

  const view = (state: string, extra?: any) =>
    NextResponse.json({
      id: row.transaction_id,
      amount: Number(row.amount),
      reference: row.reference,
      state, // ready | waiting | paid | failed
      redirect: state === "paid" ? row.redirect : undefined,
      ...extra,
    });

  // Asks Yebeck about a prompt that was already sent
  async function look(): Promise<string> {
    if (row.status === "approved") return "paid";
    if (row.status === "failed") return "failed";
    if (!row.provider_ref) {
      const ref = await yebeckRecover(row, picked || yebeckNetworkFor(String(row.payer || "")));
      if (!ref) return "waiting";
    }
    const out = await checkTransaction(row);
    return out.indexOf("paid") === 0 ? "paid" : out.indexOf("failed") === 0 ? "failed" : "waiting";
  }

  if (body.action === "status") return view(row.status === "started" ? "ready" : await look());
  if (body.action !== "send") return bad("Unknown action.");
  if (!yebeckReady()) return bad("This payment method is not available right now.", 503);
  if (row.status === "started" && Date.now() - new Date(row.created_at).getTime() > PAGE_MINUTES * 60000) {
    return bad("This payment page has expired. Go back and place the order again.");
  }

  const phone = String(body.phone || "").replace(/\D/g, "").replace(/^233(?=\d{9}$)/, "0");
  if (!/^0\d{9}$/.test(phone)) return bad("Enter a correct 10-digit MoMo number.");
  const network = picked || yebeckNetworkFor(phone);
  if (!network) return bad("Choose the network of this number.");

  const admin: any = createAdminClient();
  let use = row;
  if (row.status !== "started") {
    // A prompt was already sent. Another one goes out only after it failed.
    const now = await look();
    if (now !== "failed") return view(now);
    const { data: tries } = await admin
      .from("payswitch_tx")
      .select("transaction_id, status")
      .eq("reference", row.reference)
      .like("transaction_id", "YBK-%");
    const list: any[] = tries || [];
    if (list.some((x) => x.status === "approved")) return view("paid");
    if (list.some((x) => x.transaction_id !== id && x.status !== "failed")) {
      return bad("Another prompt was already sent for this payment. Approve that one on your phone.");
    }
    if (list.length >= MAX_TRIES) return bad("Too many tries. Go back and place the order again.");
    use = {
      transaction_id: newYebeckId(),
      reference: row.reference,
      kind: "page",
      amount: row.amount,
      redirect: row.redirect,
      status: "started",
    };
    const { error } = await admin.from("payswitch_tx").insert(use);
    if (error) return bad("Could not start the payment. Please try again.", 500);
  }

  // Claim it first, so a double tap sends one prompt only
  const { data: mine } = await admin
    .from("payswitch_tx")
    .update({ status: "pending", payer: phone, updated_at: new Date().toISOString() })
    .eq("transaction_id", use.transaction_id)
    .eq("status", "started")
    .select("transaction_id");
  if (!mine || mine.length === 0) return view("waiting", { id: use.transaction_id });

  const r = await yebeckSend(use, phone, network);
  if (r.kind === "error") {
    return view("failed", {
      id: use.transaction_id,
      // Account or key trouble on our side is not the customer's number
      error: /verif|unauthori|forbidden|api key|not set/i.test(r.message)
        ? "This payment method is not available right now. Please try again later."
        : "The prompt could not be sent. Check the number and network, then try again.",
    });
  }
  return view("waiting", { id: use.transaction_id });
}

// END OF FILE
