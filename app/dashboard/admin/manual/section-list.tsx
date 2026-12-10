import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Entry } from "./media";
import { card, tinyButton } from "./media";

// Marks a section as new again (vendors see a NEW badge) and sends a phone
// notification to every vendor who has notifications switched on.
async function notifyVendors(e: Entry): Promise<string> {
  const supabase: any = createClient();
  const { error } = await supabase
    .from("manual_entries")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", e.id);
  if (error) return "Could not mark as new: " + error.message;
  try {
    const res = await fetch("/api/admin/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "send",
        audience: "vendors",
        title: "New in the Manual",
        body: String(e.title || "A new guide is ready").slice(0, 120) + " - tap to learn it.",
        url: "/dashboard/manual?open=" + e.id,
      }),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) return "Marked NEW for vendors. Phone notification failed: " + (j.error || res.status);
    if (j.note) return "Marked NEW for vendors. " + j.note;
    return "Marked NEW for vendors and sent to " + (j.sent || 0) + " phone(s).";
  } catch {
    return "Marked NEW for vendors. Phone notification could not be sent.";
  }
}

// The list of manual sections, with order, hide/show, edit and delete buttons
export default function SectionList(props: {
  entries: Entry[];
  busy: string;
  onEdit: (e: Entry) => void;
  onToggle: (e: Entry) => void;
  onDelete: (e: Entry) => void;
  onMove: (index: number, dir: number) => void;
}) {
  const { entries, busy } = props;
  const [sending, setSending] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function notify(e: Entry) {
    setSending(e.id);
    const msg = await notifyVendors(e);
    setNotes((n: Record<string, string>) => ({ ...n, [e.id]: msg }));
    setSending("");
  }
  return (
    <>
      {entries.length === 0 && <p className="text-sm text-ink/50">No sections yet.</p>}
      {entries.map((e, i) => (
        <div key={e.id} className={card}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold">
                {i + 1}. {e.title}
              </p>
              <p className="mt-1 text-xs text-ink/50">
                {e.published ? "Visible to vendors" : "Hidden"}
                {e.video_url ? " · Video" : ""}
                {e.audio_url ? " · Audio" : ""}
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <button className={tinyButton} onClick={() => props.onMove(i, -1)} disabled={busy !== "" || i === 0} aria-label="Move up">
                &#9650;
              </button>
              <button
                className={tinyButton}
                onClick={() => props.onMove(i, 1)}
                disabled={busy !== "" || i === entries.length - 1}
                aria-label="Move down"
              >
                &#9660;
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={tinyButton} onClick={() => props.onEdit(e)} disabled={busy !== ""}>
              Edit
            </button>
            <button className={tinyButton} onClick={() => props.onToggle(e)} disabled={busy !== ""}>
              {e.published ? "Hide" : "Show"}
            </button>
            <button
              className={tinyButton + " border-red-300 text-red-700"}
              onClick={() => props.onDelete(e)}
              disabled={busy !== ""}
            >
              Delete
            </button>
            {e.published && (
              <button
                className={tinyButton + " border-red-400 font-bold text-red-700"}
                onClick={() => notify(e)}
                disabled={busy !== "" || sending !== ""}
              >
                {sending === e.id ? "Sending..." : "Notify vendors"}
              </button>
            )}
          </div>
          {notes[e.id] && <p className="mt-2 text-xs font-semibold text-leaf">{notes[e.id]}</p>}
        </div>
      ))}
    </>
  );
}

// END OF FILE
