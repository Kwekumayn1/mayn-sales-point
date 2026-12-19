"use client";

// Tiny floating Christmas badge (top right, under the header).
// Shows from 1 December to 6 January only. Tap it for a short greeting;
// the x in the greeting hides it for the rest of the season on this phone.
import { useEffect, useState } from "react";

function inSeason(d: Date): boolean {
  const m = d.getMonth(); // 0 = January
  const day = d.getDate();
  return m === 11 || (m === 0 && day <= 6);
}

function seasonKey(d: Date): string {
  // Dec 2026 and Jan 2027 count as the same season
  const year = d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
  return "msp-xmas-hidden-" + year;
}

export default function XmasWidget({ hidden }: { hidden?: boolean }) {
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const now = new Date();
    if (!inSeason(now)) return;
    let gone = false;
    try {
      gone = window.localStorage.getItem(seasonKey(now)) === "1";
    } catch {
      gone = false;
    }
    setShow(!gone);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 5000);
    return () => clearTimeout(t);
  }, [open]);

  if (!show || hidden) return null;

  function hideForSeason() {
    try {
      window.localStorage.setItem(seasonKey(new Date()), "1");
    } catch {
      // private mode: just hide for now
    }
    setShow(false);
  }

  return (
    <div className="pointer-events-none fixed right-3 top-[4.6rem] z-30 flex flex-col items-end">
      <button
        type="button"
        aria-label="Season's greetings"
        onClick={() => setOpen(!open)}
        className="msp-xmas pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-white text-lg ring-1 ring-line"
        style={{ boxShadow: "0 4px 14px rgb(var(--c-gold) / 0.25)" }}
      >
        <span aria-hidden="true">🎄</span>
      </button>
      {open && (
        <div className="msp-modal-card pointer-events-auto mt-2 w-48 rounded-2xl bg-white p-3 text-xs ring-1 ring-line">
          <div className="flex items-start justify-between gap-2">
            <p className="font-extrabold text-ink">Merry Christmas and a Happy New Year!</p>
            <button
              type="button"
              aria-label="Hide for this season"
              onClick={hideForSeason}
              className="-mr-1 -mt-1 px-1 text-sm font-bold text-ink/40"
            >
              ×
            </button>
          </div>
          <p className="mt-1 text-ink/60">Thank you for selling with Mayn Sales Point.</p>
        </div>
      )}
    </div>
  );
}

// END OF FILE
