// Shared pieces for the admin Manual editor.

export type Entry = {
  id: string;
  title: string;
  body: string;
  video_url: string | null;
  audio_url: string | null;
  sort_order: number;
  published: boolean;
};

export const BUCKET = "manual";
export const MAX_MB = 50;
export const MAX_RECORD_SECONDS = 600;

export const card = "rounded-2xl border border-line bg-white p-5";
export const input = "w-full rounded-xl border border-line bg-white px-3 py-3 text-sm";
export const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
export const lightButton =
  "rounded-xl border border-line px-4 py-3 text-sm font-semibold text-ink disabled:opacity-50";
export const dangerButton =
  "rounded-xl border border-red-300 px-4 py-3 text-sm font-semibold text-red-700 disabled:opacity-50";
export const tinyButton =
  "rounded-lg border border-line px-3 py-2 text-xs font-semibold disabled:opacity-40";

export function youTubeId(url: string): string {
  const m =
    url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) ||
    url.match(/[?&]v=([A-Za-z0-9_-]{6,})/) ||
    url.match(/youtube\.com\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

// File ending from the file name, or from its type
export function extFor(blob: Blob, name: string): string {
  const fromName = name.includes(".") ? name.split(".").pop() || "" : "";
  if (/^[a-z0-9]{2,5}$/i.test(fromName)) return fromName.toLowerCase();
  const t = (blob.type || "").split(";")[0];
  const map: Record<string, string> = {
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/mpeg": "mp3",
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
  };
  return map[t] || "bin";
}

// The storage path of a file we uploaded (empty for outside links)
export function storedPath(url: string | null): string {
  if (!url) return "";
  const marker = "/storage/v1/object/public/" + BUCKET + "/";
  const i = url.indexOf(marker);
  return i >= 0 ? decodeURIComponent(url.slice(i + marker.length).split("?")[0]) : "";
}

export function pickRecordingType(): string {
  const MR: any = typeof window !== "undefined" ? (window as any).MediaRecorder : null;
  if (!MR || typeof MR.isTypeSupported !== "function") return "";
  const options = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
  for (const t of options) {
    if (MR.isTypeSupported(t)) return t;
  }
  return "";
}

export function clock(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ":" + (r < 10 ? "0" : "") + r;
}

// Uploads a video or audio file to the manual's storage and returns its link
export async function uploadFile(supabase: any, blob: Blob, name: string, folder: string): Promise<string> {
  const ext = extFor(blob, name);
  const path = folder + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + ext;
  const contentType = (blob.type || "").split(";")[0] || undefined;
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType, upsert: false });
  if (up.error) throw new Error(up.error.message || "Upload failed.");
  const pub = supabase.storage.from(BUCKET).getPublicUrl(path);
  return String(pub.data.publicUrl);
}

// Deletes files we uploaded (outside links are left alone)
export async function removeStored(supabase: any, urls: (string | null)[]) {
  const paths = urls.map(storedPath).filter((p) => p !== "");
  if (paths.length === 0) return;
  try {
    await supabase.storage.from(BUCKET).remove(paths);
  } catch {
    // the file just stays in storage
  }
}

// END OF FILE
