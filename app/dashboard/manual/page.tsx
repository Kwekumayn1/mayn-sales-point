"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Social, { EMPTY_STATS } from "./social";
import type { Stats } from "./social";

type Entry = {
  id: string;
  title: string;
  body: string;
  video_url: string | null;
  audio_url: string | null;
  changed: string;
};

const SEEN_KEY = "msp_manual_seen";

function readSeen(): string {
  try {
    return window.localStorage.getItem(SEEN_KEY) || "";
  } catch {
    return "";
  }
}

const card = "rounded-2xl border border-line bg-white";

// A YouTube link becomes an embedded player; anything else plays as a video file
function youTubeId(url: string): string {
  const m =
    url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) ||
    url.match(/[?&]v=([A-Za-z0-9_-]{6,})/) ||
    url.match(/youtube\.com\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

function VideoBlock({ url }: { url: string }) {
  const yt = youTubeId(url);
  if (yt) {
    return (
      <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ paddingTop: "56.25%" }}>
        <iframe
          src={"https://www.youtube-nocookie.com/embed/" + yt}
          title="MaynTV video"
          className="absolute inset-0 h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }
  return <video src={url} controls playsInline preload="metadata" className="w-full rounded-xl bg-black" />;
}

export default function ManualPage() {
  const supabase: any = useMemo(() => createClient(), []);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState("");
  const [search, setSearch] = useState("");
  const [seenBefore, setSeenBefore] = useState("");
  const [stats, setStats] = useState<Record<string, Stats>>({});

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("manual_entries")
        .select("id, title, body, video_url, audio_url, created_at, updated_at")
        .eq("published", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      const list = ((data ?? []) as any[]).map((x) => ({
        id: String(x.id),
        title: String(x.title || ""),
        body: String(x.body || ""),
        video_url: x.video_url ? String(x.video_url) : null,
        audio_url: x.audio_url ? String(x.audio_url) : null,
        changed: String(x.updated_at || x.created_at || ""),
      }));
      setEntries(list);
      // Likes, dislikes and comment counts for every section
      if (list.length) {
        const res: any = await supabase.rpc("manual_social", { p_ids: list.map((e: Entry) => e.id) });
        const map: Record<string, Stats> = {};
        (res && res.data ? res.data : []).forEach((r: any) => {
          map[String(r.entry_id)] = {
            likes: Number(r.likes) || 0,
            dislikes: Number(r.dislikes) || 0,
            my_vote: Number(r.my_vote) || 0,
            comments: Number(r.comments) || 0,
          };
        });
        setStats(map);
      }
      // What was new since the last visit, then remember this visit
      const before = readSeen();
      setSeenBefore(before || new Date(Date.now() - 7 * 86400000).toISOString());
      const latest = list.reduce((m: string, e: Entry) => (e.changed > m ? e.changed : m), "");
      try {
        if (latest) window.localStorage.setItem(SEEN_KEY, latest);
      } catch {
        /* ignore */
      }
      // Opened from a notification: open that topic
      let want = "";
      try {
        want = new URLSearchParams(window.location.search).get("open") || "";
      } catch {
        want = "";
      }
      const target = list.find((e: Entry) => e.id === want);
      if (target) {
        setOpenId(target.id);
        setTimeout(() => {
          const el = document.getElementById("m-" + target.id);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 300);
      } else if (list.length > 0) setOpenId(list[0].id);
      setLoading(false);
    })();
  }, [supabase]);

  // A view counts when a topic stays open for 5 seconds (once per visit to this page)
  const counted = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!openId || counted.current.has(openId)) return;
    const id = openId;
    const t = setTimeout(() => {
      counted.current.add(id);
      void supabase.rpc("manual_view", { p_entry: id });
    }, 5000);
    return () => clearTimeout(t);
  }, [openId, supabase]);

  const q = search.trim().toLowerCase();
  const shown = q
    ? entries.filter((e) => e.title.toLowerCase().includes(q) || e.body.toLowerCase().includes(q))
    : entries;

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <p className="text-xs uppercase tracking-wide text-ink/50">Mayn Sales Point</p>
      <h1 className="mt-1 font-display text-3xl font-black text-indigo">
        Mayn<span className="text-gold">TV</span>
      </h1>
      <p className="mt-1 text-sm text-ink/60">
        Videos and guides on how to use the platform. Tap a topic to open it, then like, dislike or comment.
      </p>

      {entries.length > 3 && (
        <input
          value={search}
          onChange={(e: any) => setSearch(e.target.value)}
          placeholder="Search MaynTV"
          className="mt-5 w-full rounded-xl border border-line bg-white px-4 py-3 text-sm"
        />
      )}

      {loading ? (
        <p className="mt-6 text-sm text-ink/50">Loading...</p>
      ) : shown.length === 0 ? (
        <div className={card + " mt-6 p-5 text-sm text-ink/60"}>
          {q ? "Nothing matches your search." : "MaynTV is coming soon."}
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {shown.map((e, i) => {
            const open = openId === e.id || q !== "";
            const isNew = !!seenBefore && e.changed > seenBefore;
            return (
              <section key={e.id} id={"m-" + e.id} className={card + (isNew ? " ring-2 ring-gold" : "")}>
                <button
                  onClick={() => setOpenId(openId === e.id ? "" : e.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold/20 text-xs font-bold text-indigo">
                      {i + 1}
                    </span>
                    <span className="font-semibold text-ink">{e.title}</span>
                    {isNew && (
                      <span className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                        New
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-ink/50">
                    {e.video_url ? "Video " : ""}
                    {e.audio_url ? "Audio " : ""}
                    {open ? "\u25B2" : "\u25BC"}
                  </span>
                </button>
                {open && (
                  <div className="space-y-4 border-t border-line px-5 py-4">
                    {e.video_url && <VideoBlock url={e.video_url} />}
                    {e.audio_url && (
                      <div>
                        <p className="mb-1 text-xs text-ink/50">Listen</p>
                        <audio src={e.audio_url} controls preload="none" className="w-full" />
                      </div>
                    )}
                    {e.body && <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink/80">{e.body}</p>}
                    <Social
                      entryId={e.id}
                      stats={stats[e.id] || EMPTY_STATS}
                      onStats={(s: Stats) => setStats((m: Record<string, Stats>) => ({ ...m, [e.id]: s }))}
                    />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}

// END OF FILE
