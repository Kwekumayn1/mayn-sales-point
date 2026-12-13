"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

// Floating "your shortcode" chip above the MaynTV button, so every vendor
// sees (and learns) how customers reach their USSD store.
export default function UssdWidget({ hidden, pathname }: { hidden: boolean; pathname: string }) {
  const [code, setCode] = useState("*426*240#");
  const [vid, setVid] = useState("");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (hidden) return;
    (async () => {
      const supabase: any = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data: p } = await supabase.from("profiles").select("vendor_id").eq("id", user.id).maybeSingle();
      if (p && p.vendor_id) setVid(String(p.vendor_id));
      const { data: s } = await supabase.from("ussd_settings").select("ussd_code").eq("id", 1).maybeSingle();
      if (s && s.ussd_code) setCode(String(s.ussd_code));
    })();
  }, [hidden]);

  if (hidden || !vid || pathname.startsWith("/dashboard/ussd")) return null;

  const share = "Buy data from me on USSD: dial " + code + " then enter " + vid + " to see my packages and buy.";

  async function copy() {
    try {
      await navigator.clipboard.writeText(share);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="My USSD shortcode"
        className="fixed bottom-[10.25rem] right-3 z-30 flex flex-col items-center rounded-2xl bg-white px-2.5 py-1.5 text-center shadow-xl ring-2 ring-gold active:scale-95"
      >
        <span className="text-[9px] font-bold uppercase tracking-wide text-ink/50">My code</span>
        <span className="text-xs font-black leading-tight text-ink">{code}</span>
        <span className="text-[11px] font-black leading-tight text-gold">ID {vid}</span>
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
              className="msp-modal-card w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="msp-chrome flex items-start justify-between gap-3 p-4 text-white">
                <div>
                  <div className="text-lg font-extrabold">Your USSD shortcode</div>
                  <div className="text-xs text-white/75">Customers buy from you without internet.</div>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
                  aria-label="Close"
                >
                  {"✕"}
                </button>
              </div>
              <div className="space-y-4 p-5 text-center">
                <div>
                  <div className="text-xs font-semibold text-ink/50">1. Customer dials</div>
                  <div className="text-4xl font-black tracking-wide text-ink">{code}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-ink/50">2. Then enters your ID</div>
                  <div className="text-5xl font-black text-gold">{vid}</div>
                </div>
                <p className="text-xs text-ink/60">They see your packages and pay with Mobile Money. The sale counts for you.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => void copy()} className="rounded-pill border-2 border-ink py-2.5 text-sm font-bold">
                    {copied ? "Copied" : "Copy message"}
                  </button>
                  <a
                    href={"https://wa.me/?text=" + encodeURIComponent(share)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-pill bg-[#25D366] py-2.5 text-sm font-bold text-white"
                  >
                    Share on WhatsApp
                  </a>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a href={"tel:" + encodeURIComponent(code)} className="rounded-pill bg-gold py-2.5 text-sm text-white">
                    Dial to test
                  </a>
                  <Link
                    href="/dashboard/ussd"
                    onClick={() => setOpen(false)}
                    className="rounded-pill border border-line py-2.5 text-sm font-bold"
                  >
                    My USSD page
                  </Link>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

// END OF FILE
  
