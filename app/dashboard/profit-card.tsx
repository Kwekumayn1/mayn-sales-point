"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import CountUp from "./count-up";
import MtnOnlyNote from "./mtn-only-note";

const MOMO_NETWORKS = ["MTN Mobile Money", "Telecel Cash", "AirtelTigo Money"];
const money = (n: number) => "GHS " + Number(n).toFixed(2);

// Kente-style stripe in the colours of the Ghana flag
const KENTE =
  "linear-gradient(90deg, rgb(var(--c-gold-hi)) 0%, rgb(var(--c-gold-dark)) 50%, var(--chrome-b) 100%)";

export default function ProfitCard(props: {
  profit: number;
  purchase: number;
  earnedMonth?: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [network, setNetwork] = useState(MOMO_NETWORKS[0]);
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(e: any) {
    e.preventDefault();
    setError("");
    setMessage("");
    const value = Number(amount);
    if (Number.isNaN(value) || 0 >= value) {
      setError("Enter a valid amount.");
      return;
    }
    if (value > props.profit + 0.0001) {
      setError("You can only withdraw up to " + money(props.profit) + ".");
      return;
    }
    if (!number.trim()) {
      setError("Enter your Mobile Money number.");
      return;
    }
    setBusy(true);
    const supabase: any = createClient();
    const { error: err } = await supabase.rpc("request_withdrawal", {
      p_amount: value,
      p_momo_network: network,
      p_momo_number: number.trim(),
      p_account_name: name.trim() || null,
      p_note: null,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setAmount("");
    setNumber("");
    setName("");
    setMessage("Withdrawal requested. The money is on hold until an admin pays it out.");
    router.refresh();
  }

  const box =
    "mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-sm outline-none focus:border-indigo";

  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      {/* Profit wallet */}
      <div
        className="msp-rise msp-lift relative overflow-hidden rounded-3xl p-5 pb-7 text-white shadow-lg"
        style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-gold-hi)) 0%, rgb(var(--c-gold)) 45%, rgb(var(--c-gold-dark)) 100%)", animationDelay: "60ms" }}
      >
        <div className="msp-drift absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10" />
        <div className="msp-drift-slow absolute -bottom-10 right-10 h-24 w-24 rounded-full bg-white/5" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/70">
            Profit wallet
          </p>
          <p className="mt-2 font-display text-3xl">
            <CountUp value={props.profit} decimals={2} prefix="GHS " />
          </p>
          {typeof props.earnedMonth === "number" && (
            <p className="mt-1 text-xs text-white/75">
              Earned this month: {money(props.earnedMonth)}
            </p>
          )}
          <div className="mt-5 flex items-center gap-3">
            <button
              onClick={() => {
                setOpen(!open);
                setMessage("");
                setError("");
              }}
              className="rounded-full px-5 py-2 text-sm font-bold active:scale-95"
              style={{ background: "#FFFFFF", color: "rgb(var(--c-gold-dark))" }}
            >
              {open ? "Close" : "Withdraw"}
            </button>
            <Link href="/dashboard/wallet" className="text-sm text-white underline">
              History
            </Link>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1.5" style={{ backgroundImage: KENTE }} />
      </div>

      {/* Purchase wallet */}
      <div
        className="msp-rise msp-lift relative overflow-hidden rounded-3xl p-5 pb-7 text-white shadow-lg"
        style={{ backgroundImage: "linear-gradient(135deg, var(--chrome-b) 0%, var(--chrome-a) 100%)", animationDelay: "140ms" }}
      >
        <div
          className="msp-drift absolute -right-8 -top-8 h-32 w-32 rounded-full"
          style={{ background: "rgba(252, 209, 22, 0.12)" }}
        />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/60">
            Purchase wallet
          </p>
          <p className="mt-2 font-display text-3xl" style={{ color: "rgb(var(--c-gold-hi))" }}>
            <CountUp value={props.purchase} decimals={2} prefix="GHS " />
          </p>
          <p className="mt-1 text-xs text-white/60">
            Pays for customer orders, SMS units and USSD sessions
          </p>
          <div className="mt-5 flex items-center gap-3">
            <Link
              href="/dashboard/wallet"
              className="rounded-full border px-5 py-2 text-sm font-bold active:scale-95"
              style={{ borderColor: "rgb(var(--c-gold-hi))", color: "rgb(var(--c-gold-hi))" }}
            >
              Top up
            </Link>
            <Link href="/dashboard/wallet-order" className="text-sm text-white underline">
              Buy for customer
            </Link>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1.5" style={{ backgroundImage: KENTE }} />
      </div>

      {(open || message) && (
        <div className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:col-span-2">
          {message && <p className="mb-3 text-sm font-semibold text-leaf">{message}</p>}
          {open && (
            <form onSubmit={submit} className="space-y-3">
              <MtnOnlyNote />
              <h2 className="font-display text-lg text-indigo">Withdraw profit</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-sm font-medium">Amount (GHS)</label>
                  <input
                    required
                    inputMode="decimal"
                    value={amount}
                    onChange={(e: any) => setAmount(e.target.value)}
                    className={box}
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Network</label>
                  <select
                    value={network}
                    onChange={(e: any) => setNetwork(e.target.value)}
                    className={box}
                  >
                    {MOMO_NETWORKS.map((n: string) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-sm font-medium">Mobile Money number</label>
                  <input
                    required
                    inputMode="tel"
                    value={number}
                    onChange={(e: any) => setNumber(e.target.value)}
                    className={box}
                  />
                </div>
                <div>
                  <label className="text-sm font-medium">Account name (optional)</label>
                  <input
                    value={name}
                    onChange={(e: any) => setName(e.target.value)}
                    className={box}
                  />
                </div>
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-indigo px-6 py-3 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy ? "Requesting..." : "Request withdrawal"}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

// END OF FILE
