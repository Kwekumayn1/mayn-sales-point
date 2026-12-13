"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export type ManualNotice = {
  item: { at: string; title: string; id: string } | null;
  closed: string;
  close: () => void;
};

// Shows NEW when the Manual has a section added, edited or re-announced
// (admin's "Notify vendors" button) since this device last opened the Manual.
export function useManualNotice(ready: boolean, pathname: string): ManualNotice {
  const [item, setItem] = useState<ManualNotice["item"]>(null);
  const [closed, setClosed] = useState("");

  useEffect(() => {
    if (!ready) return;
    let dead = false;
    (async () => {
      const supabase: any = createClient();
      const { data } = await supabase
        .from("manual_entries")
        .select("id, title, updated_at, created_at")
        .eq("published", true)
        .order("updated_at", { ascending: false })
        .limit(1);
      const top: any = data && data[0];
      if (dead || !top) return;
      const at = String(top.updated_at || top.created_at || "");
      let seen = "";
      let shut = "";
      try {
        seen = window.localStorage.getItem("msp_manual_seen") || "";
        shut = window.localStorage.getItem("msp_manual_banner") || "";
      } catch {
        /* ignore */
      }
      setClosed(shut);
      if (pathname.startsWith("/dashboard/manual") || (seen && at <= seen)) setItem(null);
      else setItem({ at, title: String(top.title || ""), id: String(top.id) });
    })();
    return () => {
      dead = true;
    };
  }, [ready, pathname]);

  function close() {
    if (!item) return;
    try {
      window.localStorage.setItem("msp_manual_banner", item.at);
    } catch {
      /* ignore */
    }
    setClosed(item.at);
  }

  return { item, closed, close };
}

// The "New in the Manual" bar above every dashboard page
export function ManualBanner({ notice }: { notice: ManualNotice }) {
  const m = notice.item;
  if (!m || notice.closed === m.at) return null;
  return (
    <div className="mx-auto mt-3 flex max-w-4xl items-center gap-3 px-4">
      <Link
        href={"/dashboard/manual?open=" + m.id}
        className="msp-chrome flex flex-1 items-center gap-3 rounded-2xl px-4 py-3 text-sm text-white shadow-lg"
      >
        <span className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-black uppercase">New</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-white/70">New on MaynTV</span>
          <span className="block truncate font-bold">{m.title}</span>
        </span>
        <span className="font-bold">Watch &rarr;</span>
      </Link>
      <button onClick={notice.close} aria-label="Close" className="rounded-full px-2 py-1 text-lg text-ink/50">
        &times;
      </button>
    </div>
  );
}

// Floating MaynTV button on every dashboard page (sits above the WhatsApp button)
export function MaynTVButton({ notice, pathname }: { notice: ManualNotice; pathname: string }) {
  if (pathname.startsWith("/dashboard/manual")) return null;
  const isNew = !!notice.item;
  return (
    <Link
      href={isNew && notice.item ? "/dashboard/manual?open=" + notice.item.id : "/dashboard/manual"}
      aria-label="Open MaynTV"
      className="msp-tv-fab msp-chrome fixed bottom-[5.75rem] right-5 z-30 flex h-14 w-14 flex-col items-center justify-center rounded-2xl text-white shadow-xl ring-2 ring-white/70 active:scale-95"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-[11px] leading-none">
        {"\u25B6"}
      </span>
      <span className="mt-0.5 text-[10px] font-black leading-none tracking-tight">
        Mayn<span className="text-red-300">TV</span>
      </span>
      {isNew && (
        <span className="absolute -right-2 -top-2 animate-pulse rounded-full bg-gold px-1.5 py-0.5 text-[9px] font-black uppercase text-white ring-2 ring-white">
          New
        </span>
      )}
    </Link>
  );
}

// END OF FILE
    
