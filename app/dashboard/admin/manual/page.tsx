"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Entry = {
  id: string;
  title: string;
  body: string;
  video_url: string | null;
  audio_url: string | null;
  sort_order: number;
  published: boolean;
};

const BUCKET = "manual";
const MAX_MB = 50;
const MAX_RECORD_SECONDS = 600;

const card = "rounded-2xl border border-line bg-white p-5";
const input = "w-full rounded-xl border border-line bg-white px-3 py-3 text-sm";
const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
const lightButton =
  "rounded-xl border border-line px-4 py-3 text-sm font-semibold text-ink disabled:opacity-50";
const dangerButton =
  "rounded-xl border border-red-300 px-4 py-3 text-sm font-semibold text-red-700 disabled:opacity-50";
const tinyButton =
  "rounded-lg border border-line px-3 py-2 text-xs font-semibold disabled:opacity-40";

function youTubeId(url: string): string {
  const m =
    url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) ||
    url.match(/[?&]v=([A-Za-z0-9_-]{6,})/) ||
    url.match(/youtube\.com\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}

// File ending from the file name, or from its type
function extFor(blob: Blob, name: string): string {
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
function storedPath(url: string | null): string {
  if (!url) return "";
  const marker = "/storage/v1/object/public/" + BUCKET + "/";
  const i = url.indexOf(marker);
  return i >= 0 ? decodeURIComponent(url.slice(i + marker.length).split("?")[0]) : "";
}

function pickRecordingType(): string {
  const MR: any = typeof window !== "undefined" ? (window as any).MediaRecorder : null;
  if (!MR || typeof MR.isTypeSupported !== "function") return "";
  const options = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
  for (const t of options) {
    if (MR.isTypeSupported(t)) return t;
  }
  return "";
}

function clock(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ":" + (r < 10 ? "0" : "") + r;
}

export default function AdminManualPage() {
  const supabase: any = useMemo(() => createClient(), []);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // The form
  const [editingId, setEditingId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [videoLink, setVideoLink] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioName, setAudioName] = useState("");
  const [audioPreview, setAudioPreview] = useState("");

  // Recording
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<any>(null);
  const streamRef = useRef<any>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const secondsRef = useRef(0);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("manual_entries")
      .select("id, title, body, video_url, audio_url, sort_order, published")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    setEntries(
      ((data ?? []) as any[]).map((x) => ({
        id: String(x.id),
        title: String(x.title || ""),
        body: String(x.body || ""),
        video_url: x.video_url ? String(x.video_url) : null,
        audio_url: x.audio_url ? String(x.audio_url) : null,
        sort_order: Number(x.sort_order) || 0,
        published: x.published === true,
      }))
    );
  }, [supabase]);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setAllowed(false);
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      const ok = profile && (profile.role === "admin" || profile.role === "super_admin");
      setAllowed(!!ok);
      if (ok) await load();
    })();
  }, [supabase, load]);

  function stopTracks() {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t: any) => t.stop());
      }
    } catch {
      // nothing to stop
    }
    streamRef.current = null;
  }

  function clearTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }

  useEffect(() => {
    return () => {
      clearTimer();
      stopTracks();
    };
  }, []);

  function resetForm() {
    if (recording) stopRecording();
    setEditingId("");
    setTitle("");
    setBody("");
    setVideoLink("");
    setVideoFile(null);
    setVideoPreview("");
    setAudioUrl("");
    setAudioBlob(null);
    setAudioName("");
    setAudioPreview("");
  }

  function startNew() {
    resetForm();
    setNotice(null);
    setEditingId("new");
  }

  function startEdit(e: Entry) {
    resetForm();
    setNotice(null);
    setEditingId(e.id);
    setTitle(e.title);
    setBody(e.body);
    setVideoLink(e.video_url || "");
    setAudioUrl(e.audio_url || "");
    setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 50);
  }

  function chooseVideo(ev: any) {
    const f: File | null = ev.target.files && ev.target.files[0] ? ev.target.files[0] : null;
    ev.target.value = "";
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) {
      setNotice({
        ok: false,
        text: "That video is over " + MAX_MB + " MB. Shorten it, or upload it to YouTube and paste the link instead.",
      });
      return;
    }
    setVideoFile(f);
    setVideoLink("");
    setVideoPreview(URL.createObjectURL(f));
  }

  function chooseAudio(ev: any) {
    const f: File | null = ev.target.files && ev.target.files[0] ? ev.target.files[0] : null;
    ev.target.value = "";
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) {
      setNotice({ ok: false, text: "That audio file is over " + MAX_MB + " MB." });
      return;
    }
    setAudioBlob(f);
    setAudioName(f.name);
    setAudioUrl("");
    setAudioPreview(URL.createObjectURL(f));
  }

  async function startRecording() {
    setNotice(null);
    const MR: any = (window as any).MediaRecorder;
    if (!MR || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setNotice({ ok: false, text: "This browser cannot record. Record on your phone's voice app and upload the file instead." });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const type = pickRecordingType();
      const rec = type ? new MR(stream, { mimeType: type }) : new MR(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e: any) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const finalType = (rec.mimeType || type || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type: finalType });
        setAudioBlob(blob);
        setAudioName("Recording (" + clock(Math.max(1, secondsRef.current)) + ")");
        setAudioUrl("");
        setAudioPreview(URL.createObjectURL(blob));
        stopTracks();
      };
      recorderRef.current = rec;
      rec.start(1000);
      secondsRef.current = 0;
      setSeconds(0);
      setRecording(true);
      clearTimer();
      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= MAX_RECORD_SECONDS) stopRecording();
      }, 1000);
    } catch {
      stopTracks();
      setNotice({ ok: false, text: "Microphone not allowed. Allow microphone access for this site and try again." });
    }
  }

  function stopRecording() {
    clearTimer();
    setRecording(false);
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    } catch {
      stopTracks();
    }
  }

  function removeVideo() {
    setVideoFile(null);
    setVideoPreview("");
    setVideoLink("");
  }

  function removeAudio() {
    setAudioBlob(null);
    setAudioName("");
    setAudioPreview("");
    setAudioUrl("");
  }

  async function uploadFile(blob: Blob, name: string, folder: string): Promise<string> {
    const ext = extFor(blob, name);
    const path = folder + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + ext;
    const contentType = (blob.type || "").split(";")[0] || undefined;
    const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType, upsert: false });
    if (up.error) throw new Error(up.error.message || "Upload failed.");
    const pub = supabase.storage.from(BUCKET).getPublicUrl(path);
    return String(pub.data.publicUrl);
  }

  async function removeStored(urls: (string | null)[]) {
    const paths = urls.map(storedPath).filter((p) => p !== "");
    if (paths.length === 0) return;
    try {
      await supabase.storage.from(BUCKET).remove(paths);
    } catch {
      // the file just stays in storage
    }
  }

  async function save() {
    if (recording) {
      setNotice({ ok: false, text: "Stop the recording first." });
      return;
    }
    const t = title.trim();
    if (!t) {
      setNotice({ ok: false, text: "Give this section a title." });
      return;
    }
    const link = videoLink.trim();
    if (!videoFile && link && !/^https?:\/\//i.test(link)) {
      setNotice({ ok: false, text: "The video link must start with https://" });
      return;
    }
    setBusy("save");
    setNotice(null);
    try {
      let video: string | null = link || null;
      if (videoFile) {
        setNotice({ ok: true, text: "Uploading video... keep this page open." });
        video = await uploadFile(videoFile, videoFile.name, "video");
      }
      let audio: string | null = audioUrl || null;
      if (audioBlob) {
        setNotice({ ok: true, text: "Uploading audio..." });
        audio = await uploadFile(audioBlob, audioName, "audio");
      }
      const payload: any = {
        title: t,
        body: body.trim(),
        video_url: video,
        audio_url: audio,
        updated_at: new Date().toISOString(),
      };
      const old = entries.find((e) => e.id === editingId) || null;
      if (editingId === "new") {
        const next = entries.length ? Math.max(...entries.map((e) => e.sort_order)) + 1 : 1;
        const { error } = await supabase.from("manual_entries").insert({ ...payload, sort_order: next, published: true });
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.from("manual_entries").update(payload).eq("id", editingId);
        if (error) throw new Error(error.message);
        if (old) {
          const gone: (string | null)[] = [];
          if (old.video_url && old.video_url !== video) gone.push(old.video_url);
          if (old.audio_url && old.audio_url !== audio) gone.push(old.audio_url);
          await removeStored(gone);
        }
      }
      resetForm();
      await load();
      setNotice({ ok: true, text: "Saved. Vendors can see it on their Manual page." });
    } catch (e: any) {
      setNotice({ ok: false, text: "Could not save: " + (e && e.message ? e.message : "please try again.") });
    }
    setBusy("");
  }

  async function remove(e: Entry) {
    if (!window.confirm('Delete "' + e.title + '" from the manual? This cannot be undone.')) return;
    setBusy("del:" + e.id);
    const { error } = await supabase.from("manual_entries").delete().eq("id", e.id);
    if (error) {
      setNotice({ ok: false, text: error.message });
    } else {
      await removeStored([e.video_url, e.audio_url]);
      if (editingId === e.id) resetForm();
      setNotice({ ok: true, text: "Deleted." });
      await load();
    }
    setBusy("");
  }

  async function togglePublished(e: Entry) {
    setBusy("pub:" + e.id);
    const { error } = await supabase
      .from("manual_entries")
      .update({ published: !e.published })
      .eq("id", e.id);
    if (error) setNotice({ ok: false, text: error.message });
    await load();
    setBusy("");
  }

  async function move(index: number, dir: number) {
    const target = index + dir;
    if (target < 0 || target >= entries.length) return;
    setBusy("move");
    const list = [...entries];
    const tmp = list[index];
    list[index] = list[target];
    list[target] = tmp;
    for (let i = 0; i < list.length; i++) {
      if (list[i].sort_order !== i + 1) {
        await supabase.from("manual_entries").update({ sort_order: i + 1 }).eq("id", list[i].id);
      }
    }
    await load();
    setBusy("");
  }

  if (allowed === null) {
    return <main className="mx-auto max-w-3xl px-6 py-10 text-sm text-ink/50">Loading...</main>;
  }
  if (!allowed) {
    return <main className="mx-auto max-w-3xl px-6 py-10 text-sm text-ink/60">Admins only.</main>;
  }

  const ytPreview = !videoFile && videoLink.trim() ? youTubeId(videoLink.trim()) : "";

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
      <h1 className="mt-1 font-display text-2xl text-indigo">Manual editor</h1>
      <p className="mt-1 text-sm text-ink/60">
        Write how-to sections for vendors. Each section can have text, a video and an audio recording.
      </p>

      {notice && (
        <div
          className={
            "mt-4 rounded-xl px-4 py-3 text-sm font-semibold " +
            (notice.ok ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900")
          }
        >
          {notice.text}
        </div>
      )}

      {editingId === "" ? (
        <button className={button + " mt-6"} onClick={startNew}>
          + Add a section
        </button>
      ) : (
        <section className={card + " mt-6 space-y-5"}>
          <h2 className="font-display text-lg text-indigo">
            {editingId === "new" ? "New section" : "Edit section"}
          </h2>

          <div>
            <label className="text-sm font-semibold">Title</label>
            <input
              className={input + " mt-1"}
              value={title}
              onChange={(e: any) => setTitle(e.target.value)}
              placeholder="e.g. How to load your wallet"
              maxLength={120}
            />
          </div>

          <div>
            <label className="text-sm font-semibold">Text</label>
            <textarea
              className={input + " mt-1 min-h-[180px]"}
              value={body}
              onChange={(e: any) => setBody(e.target.value)}
              placeholder={"Step 1: ...\nStep 2: ..."}
            />
          </div>

          <div className="rounded-xl border border-line p-4">
            <p className="text-sm font-semibold">Video (optional)</p>
            <p className="mt-1 text-xs text-ink/50">
              Upload a video up to {MAX_MB} MB, or paste a YouTube link for longer videos.
            </p>
            {videoFile ? (
              <div className="mt-3 space-y-2">
                <video src={videoPreview} controls playsInline className="w-full rounded-xl bg-black" />
                <p className="text-xs text-ink/60">{videoFile.name} (uploads when you tap Save)</p>
                <button className={tinyButton} onClick={removeVideo}>
                  Remove video
                </button>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <label className={lightButton + " inline-block cursor-pointer"}>
                  Upload video
                  <input type="file" accept="video/*" className="hidden" onChange={chooseVideo} />
                </label>
                <input
                  className={input}
                  value={videoLink}
                  onChange={(e: any) => setVideoLink(e.target.value)}
                  placeholder="or paste a link, e.g. https://youtu.be/..."
                />
                {ytPreview && <p className="text-xs text-green-700">YouTube link recognised.</p>}
                {videoLink.trim() && !ytPreview && storedPath(videoLink.trim()) && (
                  <video src={videoLink.trim()} controls playsInline preload="metadata" className="w-full rounded-xl bg-black" />
                )}
                {videoLink.trim() && (
                  <button className={tinyButton} onClick={removeVideo}>
                    Remove video
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line p-4">
            <p className="text-sm font-semibold">Audio (optional)</p>
            <p className="mt-1 text-xs text-ink/50">
              Record your voice here, or upload an audio file. Up to {MAX_RECORD_SECONDS / 60} minutes when recording.
            </p>
            {recording ? (
              <div className="mt-3 flex items-center gap-3">
                <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" />
                <span className="text-sm font-semibold">Recording {clock(seconds)}</span>
                <button className={dangerButton} onClick={stopRecording}>
                  Stop
                </button>
              </div>
            ) : audioPreview || audioUrl ? (
              <div className="mt-3 space-y-2">
                <audio src={audioPreview || audioUrl} controls className="w-full" />
                {audioBlob && <p className="text-xs text-ink/60">{audioName} (uploads when you tap Save)</p>}
                <div className="flex flex-wrap gap-2">
                  <button className={tinyButton} onClick={startRecording}>
                    Record again
                  </button>
                  <button className={tinyButton} onClick={removeAudio}>
                    Remove audio
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={lightButton} onClick={startRecording}>
                  &#9679; Record
                </button>
                <label className={lightButton + " inline-block cursor-pointer"}>
                  Upload audio
                  <input type="file" accept="audio/*" className="hidden" onChange={chooseAudio} />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button className={button} onClick={save} disabled={busy !== "" || recording}>
              {busy === "save" ? "Saving..." : "Save"}
            </button>
            <button className={lightButton} onClick={resetForm} disabled={busy === "save"}>
              Cancel
            </button>
          </div>
        </section>
      )}

      <section className="mt-8 space-y-3">
        <h2 className="font-display text-lg text-indigo">Sections ({entries.length})</h2>
