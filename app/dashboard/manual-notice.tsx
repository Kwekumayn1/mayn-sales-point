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
          <span className="block text-xs text-white/70">New in the Manual</span>
          <span className="block truncate font-bold">{m.title}</span>
        </span>
        <span className="font-bold">Learn &rarr;</span>
      </Link>
      <button onClick={notice.close} aria-label="Close" className="rounded-full px-2 py-1 text-lg text-ink/50">
        &times;
      </button>
    </div>
  );
}

// END OF FILE
    
