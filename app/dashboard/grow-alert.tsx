"use client";

// Floating "Grow your team" alert for team sellers and affiliates.
// Tapping it opens the Grow your team page with their affiliate link.
import Link from "next/link";
import { useEffect, useState } from "react";

const SEEN_KEY = "msp_grow_team_seen_v1";

export default function GrowAlert({ hidden, pathname }: { hidden?: boolean; pathname: string }) {
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    try {
      setIsNew(window.localStorage.getItem(SEEN_KEY) !== "1");
    } catch {
      setIsNew(false);
    }
  }, []);

  if (hidden || pathname.startsWith("/dashboard/grow")) return null;

  return (
    <Link
      href="/dashboard/grow"
      onClick={() => {
        try {
          window.localStorage.setItem(SEEN_KEY, "1");
        } catch {
          /* private mode */
        }
      }}
      className={
        "msp-chrome fixed bottom-6 left-4 z-40 flex items-center gap-2 rounded-pill px-4 py-3 text-sm font-extrabold text-white shadow-2xl " +
        (isNew ? "animate-bounce" : "")
      }
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs">+</span>
      Grow your team &amp; earn
      {isNew && <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-gold">NEW</span>}
    </Link>
  );
}

// END OF FILE
