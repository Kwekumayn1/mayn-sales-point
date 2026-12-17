"use client";

// Team MANAGER: floating "My team profit" button on every page.
// Shows what the manager earns per package (their price minus their cost,
// full range by default) and every profit received from their sellers' sales.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

const CED = "GH\u20B5";
const SEEN_KEY = "msp_mgr_profit_seen_v1";

type Rate = {
  product_name: string;
  variant_name: string | null;
  cost: number;
  mgr_min: number;
  mgr_max: number;
  my_price: number;
  custom: boolean;
};
type Earn = {
  created_at: string;
  amount: number;
  order_number: string;
  product_name: string;
  variant_name: string | null;
  seller_name: string | null;
  seller_code: string | null;
};

function when(t: string) {
  return new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function ManagerEarnings({ hidden }: { hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"rates" | "earned">("rates");
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [earned, setEarned] = useState<Earn[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    try {
      setIsNew(window.localStorage.getItem(SEEN_KEY) !== "1");
    } catch {
      setIsNew(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    try {
      window.localStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* private mode */
    }
    setIsNew(false);
    (async () => {
      const supabase: any = createClient();
      const [r, e] = await Promise.all([supabase.rpc("team_my_prices"), supabase.rpc("team_manager_earnings", { p_limit: 500 })]);
      if (r.error) setErr(r.error.message);
      else
        setRates(
          (r.data || []).map((x: any) => ({
            ...x,
            cost: Number(x.cost),
            mgr_min: Number(x.mgr_min),
            mgr_max: Number(x.mgr_max),
            my_price: Number(x.my_price),
          }))
        );
      if (!e.error) setEarned((e.data || []).map((x: any) => ({ ...x, amount: Number(x.amount) })));
      else setEarned([]);
    })();
  }, [open]);

  // Stop the page behind scrolling while open; Esc closes
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (hidden) return null;

  const search = q.trim().toLowerCase();
  const list = (rates || []).filter(
    (r) => !search || (r.product_name + " " + (r.variant_name || "")).toLowerCase().indexOf(search) !== -1
  );
  const groups: { name: string; items: Rate[] }[] = [];
  list.forEach((r) => {
    let g = groups.find((x) => x.name === r.product_name);
    if (!g) {
      g = { name: r.product_name, items: [] };
      groups.push(g);
    }
    g.items.push(r);
  });
  const total = (earned || []).reduce((a, x) => a + x.amount, 0);
  const today = new Date().toLocaleDateString("en-GB", { timeZone: "Africa/Accra" });
  const todayTotal = (earned || [])
    .filter((x) => new Date(x.created_at).toLocaleDateString("en-GB", { timeZone: "Africa/Accra" }) === today)
    .reduce((a, x) => a + x.amount, 0);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="msp-chrome fixed bottom-6 left-4 z-40 flex items-center gap-2 rounded-pill px-4 py-3 text-sm font-extrabold text-white shadow-2xl"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs">{"\u20B5"}</span>
        My team profit
        {isNew && <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-gold">NEW</span>}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="msp-modal-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => setOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="msp-modal-card flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
              onClick={(ev) => ev.stopPropagation()}
            >
              <div className="msp-chrome p-4 text-white">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-extrabold">My team profit</div>
                    <div className="mt-0.5 text-xs text-white/75">
                      What you earn when the sellers you registered make a sale. It goes into your Profit wallet.
                    </div>
                  </div>
                  <button
                    onClick={() => setOpen(false)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
                    aria-label="Close"
                  >
                    {"\u2715"}
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(["rates", "earned"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      className={"rounded-pill py-2 text-sm font-extrabold " + (tab === t ? "bg-white text-ink" : "bg-white/15 text-white")}
                    >
                      {t === "rates" ? "Per package" : "What I earned"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                <div className="mb-3 rounded-2xl border-2 border-gold bg-paper p-3 text-sm">
                  <b>Good news:</b> you now earn the <b>full profit range</b> on every package your sellers sell, even if you
                  never set a price. You can <b>lower or raise</b> your profit on any package, as long as it stays inside the
                  range set by the admin.
                  <Link
                    href="/dashboard/team-prices"
                    onClick={() => setOpen(false)}
                    className="mt-2 block w-fit rounded-pill bg-gold px-4 py-2 text-xs font-extrabold text-white"
                  >
                    Change my profit cuts
                  </Link>
                </div>

                {err && <p className="text-sm text-red-600">{err}</p>}

                {tab === "rates" && (
                  <>
                    {!err && !rates && <p className="text-sm text-ink/60">Loading...</p>}
                    {rates && (
                      <>
                        <input
                          className="mb-3 w-full rounded-xl border border-line bg-white p-3 text-sm"
                          placeholder="Search a product or package"
                          value={q}
                          onChange={(ev: any) => setQ(ev.target.value)}
                        />
                        {groups.length === 0 && <p className="text-sm text-ink/60">No products found.</p>}
                        {groups.map((g) => (
                          <div key={g.name} className="mb-4">
                            <div className="mb-1 text-xs font-black uppercase tracking-wide text-ink/60">{g.name}</div>
                            <div className="divide-y divide-line/70 rounded-2xl border border-line">
                              {g.items.map((r, i) => {
                                const mine = Math.max(0, r.my_price - r.cost);
                                const lo = Math.max(0, r.mgr_min - r.cost);
                                const hi = Math.max(0, r.mgr_max - r.cost);
                                return (
                                  <div key={g.name + i} className="px-3 py-2.5 text-sm">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold">{r.variant_name || g.name}</span>
                                      {mine > 0 ? (
                                        <span className="font-extrabold text-leaf">
                                          +{CED} {mine.toFixed(2)}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-ink/50">No profit set</span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-ink/55">
                                      {hi > lo
                                        ? "Range " + CED + " " + lo.toFixed(2) + " to " + CED + " " + hi.toFixed(2)
                                        : "Fixed by the admin"}
                                      {" | "}
                                      {r.custom ? "Set by you" : "Full range (default)"}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </>
                )}

                {tab === "earned" && (
                  <>
                    {!earned && <p className="text-sm text-ink/60">Loading...</p>}
                    {earned && (
                      <>
                        <div className="mb-3 grid grid-cols-2 gap-2">
                          <div className="rounded-2xl bg-paper p-3">
                            <div className="text-xs text-ink/60">Total earned</div>
                            <div className="text-lg font-black text-leaf">
                              {CED} {total.toFixed(2)}
                            </div>
                          </div>
                          <div className="rounded-2xl bg-paper p-3">
                            <div className="text-xs text-ink/60">Today</div>
                            <div className="text-lg font-black">
                              {CED} {todayTotal.toFixed(2)}
                            </div>
                          </div>
                        </div>
                        {earned.length === 0 && (
                          <p className="text-sm text-ink/60">No profit yet. It shows here as soon as one of your sellers makes a sale.</p>
                        )}
                        <div className="divide-y divide-line/70 rounded-2xl border border-line">
                          {earned.map((x, i) => (
                            <div key={i} className="px-3 py-2.5 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold">
                                  {x.product_name}
                                  {x.variant_name ? " " + x.variant_name : ""}
                                </span>
                                <span className="font-extrabold text-leaf">
                                  +{CED} {x.amount.toFixed(2)}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-ink/55">
                                {x.seller_name || "Seller"}
                                {x.seller_code ? " (ID " + x.seller_code + ")" : ""} | {x.order_number} | {when(x.created_at)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

// END OF FILE
  
