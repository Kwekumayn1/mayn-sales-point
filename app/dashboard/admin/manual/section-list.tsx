import type { Entry } from "./media";
import { card, tinyButton } from "./media";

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
          </div>
        </div>
      ))}
    </>
  );
}

// END OF FILE
