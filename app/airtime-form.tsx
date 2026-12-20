"use client";

// Airtime form (any amount GHS 1-500), used in two places:
//   mode "store":  a customer on a store link pays by MoMo (website provider)
//   mode "wallet": a vendor buys for a customer from the purchase wallet
// The network is picked from the number automatically and can be changed.
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ghanaLocal, phoneProblem, networkOf } from "@/lib/phone";

const CED = "GH\u20B5";
const QUICK = [1, 2, 5, 10, 20, 50];
const NETS: { id: "mtn" | "telecel" | "at"; name: string; bg: string; fg: string }[] = [
  { id: "mtn", name: "MTN", bg: "#FFCC00", fg: "#1a1400" },
  { id: "telecel", name: "Telecel", bg: "#E60000", fg: "#ffffff" },
  { id: "at", name: "AT", bg: "#0057B8", fg: "#ffffff" },
];

export default function AirtimeForm(props: { mode: "store" | "wallet"; vendorId?: string; onBought?: () => void }) {
  const [info, setInfo] = useState<any>(null);
  const [phone, setPhone] = useState("");
  const [network, setNetwork] = useState<"" | "mtn" | "telecel" | "at">("");
  const [picked, setPicked] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string>("");

  useEffect(() => {
    fetch("/api/airtime/initiate")
      .then((r) => r.json())
      .then((j) => setInfo(j))
      .catch(() => setInfo({ enabled: false }));
  }, []);

  // Pick the network from the number unless the person chose one
  useEffect(() => {
    if (picked) return;
    const n = networkOf(phone);
    if (n) setNetwork(n);
  }, [phone, picked]);

  const amt = Math.round(Number(amount) * 100) / 100;
  const amountOk = amt >= 1 && amt <= 500;
  const fee = Number((info && info.order_fee) || 0);
  const pct = Number((info && info.percent) || 0);
  const cost = Math.round(amt * (1 - pct / 100) * 100) / 100;
  const net = NETS.find((n) => n.id === network);

  async function submit() {
    setError("");
    const local = ghanaLocal(phone);
    if (!local) return setError(phoneProblem(phone));
    if (!network) return setError("Choose the network.");
    if (!amountOk) return setError("Enter an amount from " + CED + "1 to " + CED + "500.");
    setBusy(true);
    if (props.mode === "store") {
      const res = await fetch("/api/airtime/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId: props.vendorId, phone: local, network, amount: amt }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.authorizationUrl) {
        setBusy(false);
        return setError(j.error || "Could not start payment. Try again.");
      }
      window.location.href = j.authorizationUrl;
      return;
    }
    // Wallet: pay now from the purchase wallet, then send to Muviin
    const supabase: any = createClient();
    const { data, error: err } = await supabase.rpc("vendor_buy_airtime", { p_phone: local, p_network: network, p_amount: amt });
    if (err) {
      setBusy(false);
      return setError(err.message);
    }
    const row = Array.isArray(data) ? data[0] : data;
    const order = String((row && row.order_number) || "");
    if (order) {
      void fetch("/api/justice/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_number: order }),
      }).catch(() => {});
    }
    setBusy(false);
    setDone(
      "Airtime sent\nOrder: " + order + "\nNumber: " + local + " (" + (net ? net.name : network) + ")\nAirtime: " + CED + amt.toFixed(2) +
        "\nPaid from wallet: " + CED + Number((row && row.unit_price) ?? cost).toFixed(2)
    );
    if (props.onBought) props.onBought();
  }

  if (!info) {
    return <div className="h-64 animate-pulse rounded-3xl bg-line/60" />;
  }
  if (!info.enabled) {
    return (
      <div className="rounded-3xl bg-white p-6 text-center ring-1 ring-line">
        <p className="text-sm font-bold text-ink">Airtime is not available right now.</p>
        <p className="mt-1 text-xs text-ink/60">Please check again later.</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="msp-rise rounded-3xl bg-white p-6 text-center ring-1 ring-line">
        <div className="msp-float mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-leaf text-2xl text-white">{"\u2713"}</div>
        <pre className="mt-4 whitespace-pre-wrap text-left text-sm font-semibold text-ink">{done}</pre>
        <button
          onClick={() => {
            setDone("");
            setAmount("");
            setPhone("");
            setPicked(false);
            setNetwork("");
          }}
          className="mt-4 w-full rounded-pill bg-gold py-3 text-sm font-extrabold text-white"
        >
          Buy more airtime
        </button>
      </div>
    );
  }

  return (
    <div className="msp-rise overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-line">
      <div className="msp-chrome relative overflow-hidden px-5 py-4 text-white">
        <span className="msp-drift pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-gold/30 blur-2xl" />
        <p className="relative text-[11px] font-bold uppercase tracking-[0.18em] text-red-200">Airtime top-up</p>
        <p className="relative mt-1 text-2xl font-black">Any amount, any network</p>
        {props.mode === "wallet" && pct > 0 && (
          <p className="relative mt-1 text-xs text-white/75">You pay {(100 - pct).toFixed(pct % 1 ? 1 : 0)}% of the airtime value ({pct}% off).</p>
        )}
      </div>

      <div className="space-y-4 p-5">
        <div>
          <label className="text-sm font-extrabold text-ink">Number to top up</label>
          <input
            type="tel"
            inputMode="tel"
            placeholder="024XXXXXXX"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ""))}
            className="mt-1 w-full rounded-2xl border-2 border-ink bg-white px-4 py-3 text-center text-2xl font-black tracking-widest text-ink outline-none"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          {NETS.map((n) => {
            const on = network === n.id;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setNetwork(n.id);
                  setPicked(true);
                }}
                className={"rounded-2xl py-3 text-sm font-black transition-all duration-300 " + (on ? "scale-105 shadow-lg" : "opacity-45")}
                style={{ background: n.bg, color: n.fg }}
              >
                {n.name}
              </button>
            );
          })}
        </div>

        <div>
          <label className="text-sm font-extrabold text-ink">Airtime amount</label>
          <div className="mt-1 flex items-center rounded-2xl border-2 border-ink bg-white px-4 focus-within:border-gold">
            <span className="text-xl font-black text-ink/50">{CED}</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              className="w-full bg-transparent px-2 py-3 text-2xl font-black text-ink outline-none placeholder:text-ink/30"
            />
          </div>
          <div className="mt-2 grid grid-cols-6 gap-1.5">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setAmount(String(q))}
                className={"rounded-xl py-2 text-xs font-bold ring-1 transition " + (amt === q ? "bg-ink text-white ring-ink" : "bg-paper text-ink ring-line")}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {amountOk && (
          <div className="msp-rise rounded-2xl bg-paper p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-ink/60">Airtime</span>
              <b>
                {CED}
                {amt.toFixed(2)}
              </b>
            </div>
            {props.mode === "store" && fee > 0 && (
              <div className="flex justify-between">
                <span className="text-ink/60">Service fee</span>
                <b>
                  {CED}
                  {fee.toFixed(2)}
                </b>
              </div>
            )}
            <div className="mt-1 flex justify-between border-t border-line pt-1 text-base">
              <span className="font-bold">{props.mode === "store" ? "You pay" : "From your wallet"}</span>
              <b className="text-gold">
                {CED}
                {(props.mode === "store" ? amt + fee : cost).toFixed(2)}
              </b>
            </div>
          </div>
        )}

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{error}</p>}

        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="w-full rounded-pill bg-gold py-4 text-base font-extrabold text-white disabled:opacity-60"
        >
          {busy ? "Please wait..." : props.mode === "store" ? "Pay with MoMo" : "Send airtime"}
        </button>
        <p className="text-center text-[11px] text-ink/50">Sent within a few minutes after payment.</p>
      </div>
    </div>
  );
}

// END OF FILE
