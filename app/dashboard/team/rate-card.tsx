"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";

const CED = "GH₵";

type Rate = { product_name: string; variant_name: string | null; leader_cut: number; is_set: boolean };

// Team leader: floating button that opens "what I earn per sale" for every package
export default function RateCard() {
  const [open, setOpen] = useState(false);
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!open || rates) return;
    (async () => {
      const supabase: any = createClient();
      const { data, error } = await supabase.rpc("team_rate_card");
      if (error) setErr(error.message);
      else setRates((data || []).map((r: any) => ({ ...r, leader_cut: Number(r.leader_cut) })));
    })();
  }, [open, rates]);

  // Stop the page behind scrolling while open; Esc closes
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
  const paying = (rates || []).filter((r) => r.leader_cut > 0);
  const best = paying.length ? paying.reduce((a, r) => (r.leader_cut > a.leader_cut ? r : a), paying[0]) : null;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="msp-chrome fixed bottom-6 left-4 z-40 flex items-center gap-2 rounded-pill px-4 py-3 text-sm font-extrabold text-white shadow-2xl"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs">{"₵"}</span>
        My earnings per sale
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
              onClick={(e) => e.stopPropagation()}
            >
              <div className="msp-chrome flex items-start gap-3 p-4 text-white">
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-extrabold">What you earn per sale</div>
                  <div className="mt-0.5 text-xs text-white/75">
                    Each time anyone in your team sells one of these, this amount goes into your Team wallet.
                  </div>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
                  aria-label="Close"
                >
                  {"✕"}
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                {err && <p className="text-sm text-red-600">{err}</p>}
                {!err && !rates && <p className="text-sm text-ink/60">Loading...</p>}
                {rates && (
                  <>
                    {best && (
                      <p className="mb-3 rounded-2xl bg-paper p-3 text-sm">
                        Example: you gain <b className="text-gold">{CED} {best.leader_cut.toFixed(2)}</b> from each{" "}
                        <b>
                          {best.product_name}
                          {best.variant_name ? " " + best.variant_name : ""}
                        </b>{" "}
                        sold by your team.
                      </p>
                    )}
                    <input
                      className="mb-3 w-full rounded-xl border border-line bg-white p-3 text-sm"
                      placeholder="Search a product or package"
                      value={q}
                      onChange={(e: any) => setQ(e.target.value)}
                    />
                    {groups.length === 0 && <p className="text-sm text-ink/60">No products found.</p>}
                    {groups.map((g) => (
                      <div key={g.name} className="mb-4">
                        <div className="mb-1 text-xs font-black uppercase tracking-wide text-ink/60">{g.name}</div>
                        <div className="divide-y divide-line/70 rounded-2xl border border-line">
                          {g.items.map((r, i) => (
                            <div key={g.name + i} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                              <span className="font-semibold">{r.variant_name || g.name}</span>
                              {r.leader_cut > 0 ? (
                                <span className="font-extrabold text-leaf">
                                  +{CED} {r.leader_cut.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-xs text-ink/50">{r.is_set ? "No cut" : "Not set yet"}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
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
  
