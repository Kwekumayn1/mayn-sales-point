"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type Stats = { likes: number; dislikes: number; my_vote: number; comments: number };
export const EMPTY_STATS: Stats = { likes: 0, dislikes: 0, my_vote: 0, comments: 0 };

type Comment = {
  id: string;
  body: string;
  created_at: string;
  author: string;
  author_code: string | null;
  mine: boolean;
  can_delete: boolean;
};

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 604800) return Math.floor(s / 86400) + "d ago";
  return new Date(iso).toLocaleDateString();
}

// Like / dislike / comment bar under each MaynTV video
export default function Social({
  entryId,
  stats,
  onStats,
}: {
  entryId: string;
  stats: Stats;
  onStats: (s: Stats) => void;
}) {
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function react(value: number) {
    // Update the screen straight away, then save
    const prev = stats;
    const next = { ...stats };
    if (stats.my_vote === 1) next.likes -= 1;
    if (stats.my_vote === -1) next.dislikes -= 1;
    if (stats.my_vote === value) next.my_vote = 0;
    else {
      next.my_vote = value;
      if (value === 1) next.likes += 1;
      else next.dislikes += 1;
    }
    onStats(next);
    const supabase: any = createClient();
    const { error } = await supabase.rpc("manual_react", { p_entry: entryId, p_value: value });
    if (error) {
      onStats(prev);
      setErr(error.message);
    }
  }

  async function loadComments() {
    const supabase: any = createClient();
    const { data, error } = await supabase.rpc("manual_comment_list", { p_entry: entryId, p_limit: 100 });
    if (error) setErr(error.message);
    else setComments(data || []);
  }

  function toggleComments() {
    const next = !showComments;
    setShowComments(next);
    if (next && comments === null) void loadComments();
  }

  async function post(e: any) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setErr("");
    const supabase: any = createClient();
    const { error } = await supabase.rpc("manual_add_comment", { p_entry: entryId, p_body: body });
    setBusy(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setText("");
    onStats({ ...stats, comments: stats.comments + 1 });
    await loadComments();
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this comment?")) return;
    const supabase: any = createClient();
    const { error } = await supabase.rpc("manual_delete_comment", { p_id: id });
    if (error) {
      setErr(error.message);
      return;
    }
    onStats({ ...stats, comments: Math.max(0, stats.comments - 1) });
    setComments((list: Comment[] | null) => (list || []).filter((c) => c.id !== id));
  }

  const pill = "flex items-center gap-1.5 rounded-pill border px-3.5 py-2 text-sm font-bold";

  return (
    <div className="border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => void react(1)}
          className={pill + (stats.my_vote === 1 ? " border-gold bg-gold text-white" : " border-line bg-white")}
          aria-label="Like"
        >
          <span aria-hidden>{"👍"}</span> {stats.likes}
        </button>
        <button
          onClick={() => void react(-1)}
          className={pill + (stats.my_vote === -1 ? " border-indigo bg-indigo text-white" : " border-line bg-white")}
          aria-label="Dislike"
        >
          <span aria-hidden>{"👎"}</span> {stats.dislikes}
        </button>
        <button
          onClick={toggleComments}
          className={pill + (showComments ? " border-gold bg-paper" : " border-line bg-white")}
        >
          <span aria-hidden>{"💬"}</span> {stats.comments} {stats.comments === 1 ? "comment" : "comments"}
        </button>
      </div>

      {err && <p className="mt-2 text-xs font-semibold text-red-600">{err}</p>}

      {showComments && (
        <div className="mt-3 space-y-3">
          <form onSubmit={post} className="flex gap-2">
            <input
              value={text}
              maxLength={500}
              onChange={(e: any) => setText(e.target.value)}
              placeholder="Add a comment or ask a question..."
              className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              className="shrink-0 rounded-xl bg-gold px-4 text-sm text-white disabled:opacity-50"
            >
              {busy ? "..." : "Post"}
            </button>
          </form>

          {comments === null && <p className="text-xs text-ink/50">Loading comments...</p>}
          {comments && comments.length === 0 && (
            <p className="text-xs text-ink/50">No comments yet. Be the first to comment.</p>
          )}
          {comments &&
            comments.map((c) => (
              <div key={c.id} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo text-xs font-black text-white">
                  {(c.author || "V").trim().charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1 rounded-2xl bg-paper px-3 py-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-bold">
                      {c.author}
                      {c.mine ? " (you)" : ""}
                    </span>
                    <span className="shrink-0 text-ink/50">{ago(c.created_at)}</span>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-ink/85">{c.body}</p>
                  {c.can_delete && (
                    <button onClick={() => void remove(c.id)} className="mt-1 text-xs font-semibold text-red-600">
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// END OF FILE
  
