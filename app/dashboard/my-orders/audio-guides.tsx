"use client";

import { useEffect, useRef, useState } from "react";

// Short recordings a vendor plays to (or shares with) a customer whose order is queued.
// The admin manages them on "Audio guides". One plays at a time on the whole page.
let current: HTMLAudioElement | null = null;

const clock = (s: number) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");

function Row({ g }: { g: any }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [len, setLen] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => () => ref.current?.pause(), []);

  async function toggle() {
    const a = ref.current;
    if (!a) return;
    if (!a.paused) return a.pause();
    if (current && current !== a) current.pause();
    current = a;
    setNote("");
    try {
      await a.play();
    } catch {
      setNote("Could not play this audio. Check your internet and try again.");
    }
  }

  async function share() {
    const url = new URL(g.url, window.location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title: g.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote("Link copied. Paste it to your customer.");
      }
    } catch {
      // closed without sharing
    }
  }

  return (
    <div className="rounded-lg bg-white p-2 text-ink">
      <div className="flex items-center gap-2">
        <button
          onClick={() => void toggle()}
          aria-label={(playing ? "Pause " : "Play ") + g.title}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo text-white"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold">{g.title}</p>
          <p className="text-[11px] text-ink/60">
            {g.language}
            {len ? " \u00b7 " + clock(at) + " / " + clock(len) : ""}
          </p>
          {len > 0 && (
            <input
              type="range" min={0} max={len} step={0.5} value={at} aria-label={"Position in " + g.title} className="w-full"
              onChange={(e) => {
                if (ref.current) ref.current.currentTime = Number(e.target.value);
              }}
            />
          )}
        </div>
        <button onClick={() => void share()} className="shrink-0 rounded-pill border border-line px-3 py-2 text-xs font-semibold">
          Share
        </button>
      </div>
      {note && <p className="mt-1 text-xs">{note}</p>}
      <audio
        ref={ref} src={g.url} preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setAt(0)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onDurationChange={(e) => setLen(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
      />
    </div>
  );
}

export default function AudioGuides({ guides }: { guides: any[] }) {
  if (!guides.length) return null;
  return (
    <div className="mt-2 space-y-2">
      <p className="text-xs font-bold">Play this for your customer</p>
      {guides.map((g) => <Row key={g.id} g={g} />)}
    </div>
  );
}

// END OF FILE
