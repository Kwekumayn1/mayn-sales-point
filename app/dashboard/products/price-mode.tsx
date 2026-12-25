"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Info = {
  show: boolean;
  mode?: "none" | "affiliate" | "customer";
  auto_back?: boolean;
  affiliates?: number;
  list?: { product: string; name: string; customer: number }[];
};

// Level 1 vendors choose a ready-made set of data prices (MTN, AT iShare, AT BigTime, Telecel): affiliate or customer.
// All the rules (who may switch, never below cost) are enforced in the database.
export default function PriceMode({ onChanged }: { onChanged: () => Promise<void> }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [ask, setAsk] = useState<"" | "affiliate" | "customer">("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    const supabase: any = createClient();
    const { data } = await supabase.rpc("my_price_mode");
    setInfo((data as Info) || { show: false });
  }
  useEffect(() => {
    void load();
  }, []);

  async function apply(mode: "affiliate" | "customer") {
    setBusy(true);
    setErr("");
    setMsg("");
    const supabase: any = createClient();
    const { error } = await supabase.rpc("set_my_price_mode", { p_mode: mode });
    if (error) {
      setErr(error.message);
    } else {
      setMsg(
        mode === "customer"
          ? "Customer prices are set. You can still edit any price below."
          : "Affiliate prices are set. You can still edit any price below."
      );
      await onChanged();
    }
    setAsk("");
    await load();
    setBusy(false);
  }

  if (!info || !info.show) return null;
  const locked = (info.affiliates || 0) > 0;
  const onCustomer = info.mode === "customer";

  const card = (on: boolean) =>
    "rounded-2xl border-2 p-4 text-left disabled:opacity-60 " + (on ? "border-indigo bg-indigo/5" : "border-line bg-white");

  return (
    <section className="mt-6 rounded-2xl border border-line bg-white p-4">
      <h2 className="font-display text-lg text-indigo">Quick price setup</h2>
      <p className="mt-1 text-sm text-ink/70">
        Set all your MTN, AT iShare, AT BigTime and Telecel data prices in one tap. You can still edit each one after.
      </p>

      {locked ? (
        <p className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          You have {info.affiliates} affiliate{info.affiliates === 1 ? "" : "s"} under you. They buy at your prices, so your
          account stays on affiliate prices. Customer prices would make data too costly for them.
        </p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <button disabled={busy} onClick={() => setAsk("affiliate")} className={card(info.mode === "affiliate")}>
              <p className="font-bold text-ink">Affiliate prices {info.mode === "affiliate" ? "\u2713" : ""}</p>
              <p className="mt-1 text-sm text-ink/70">Low prices set by the system. Choose this if you invite affiliates.</p>
            </button>
            <button disabled={busy} onClick={() => setAsk("customer")} className={card(onCustomer)}>
              <p className="font-bold text-ink">Customer prices {onCustomer ? "\u2713" : ""}</p>
              <p className="mt-1 text-sm text-ink/70">
                Higher profit. Choose this if you sell straight to customers only.
              </p>
            </button>
          </div>

          <p className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
            Do you plan to invite affiliates? Do not switch to customer prices. Your affiliates buy at your prices, so high
            prices leave them with little or no profit.
          </p>

          {ask && (
            <div className="mt-3 rounded-2xl border-2 border-indigo p-4">
              <p className="font-bold text-ink">
                {ask === "customer" ? "Switch to customer prices?" : "Switch to affiliate prices?"}
              </p>
              <p className="mt-1 text-sm text-ink/80">
                This replaces all your current MTN, AT iShare, AT BigTime and Telecel data prices, including any you typed yourself.
                Other products do not change.
              </p>
              {ask === "customer" && (
                <>
                  <p className="mt-2 text-sm text-ink/80">
                    If someone joins with your invite link later, your prices go back to affiliate prices automatically.
                  </p>
                  {Array.from(new Set((info.list || []).map((r) => r.product))).map((product) => (
                    <div key={product} className="mt-3">
                      <p className="text-sm font-bold text-ink">{product}</p>
                      <div className="mt-1 grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-5">
                        {(info.list || [])
                          .filter((r) => r.product === product)
                          .map((r) => (
                            <div key={r.name} className="rounded-xl bg-paper p-2">
                              <p className="text-ink/60">{r.name}</p>
                              <p className="font-bold text-ink">{Number(r.customer).toFixed(2)}</p>
                            </div>
                          ))}
                      </div>
                    </div>
                  ))}
                </>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  disabled={busy}
                  onClick={() => apply(ask)}
                  className="rounded-pill bg-indigo px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
                >
                  {busy ? "Setting..." : "Yes, set prices"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => setAsk("")}
                  className="rounded-pill border border-line px-5 py-2 text-sm font-bold text-ink"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {info.auto_back && (
        <p className="mt-3 text-sm font-semibold text-ink/80">
          An affiliate joined under you, so your data prices went back to affiliate prices.
        </p>
      )}
      {msg && <p className="mt-3 text-sm font-semibold text-leaf">{msg}</p>}
      {err && <p className="mt-3 text-sm font-semibold text-red-600">{err}</p>}
    </section>
  );
}

// END OF FILE
