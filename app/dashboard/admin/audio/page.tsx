"use client";

// Audio guides: recordings that appear on every queued MTN order in the vendors' My Orders.
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { button, card, clock, dangerButton, input, lightButton, MAX_MB, removeStored, tinyButton, uploadFile } from "../manual/media";
import { useRecorder } from "../manual/use-recorder";

export default function AudioGuidesPage() {
  const supabase: any = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<any[] | null>(null);
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("Twi");
  const [file, setFile] = useState<{ blob: Blob; name: string; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const take = (blob: Blob, name: string) => setFile({ blob, name, preview: URL.createObjectURL(blob) });
  const rec = useRecorder(300, take);

  async function load() {
    const { data, error } = await supabase.from("audio_guides").select("*").order("sort_order").order("created_at");
    if (error) setMsg("Error: " + error.message);
    setRows(data || []);
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function work(job: () => Promise<any>, done: string) {
    setBusy(true);
    setMsg("");
    try {
      const r = await job();
      if (r && r.error) throw new Error(r.error.message);
      setMsg(done);
    } catch (e: any) {
      setMsg("Error: " + (e && e.message ? e.message : "Something went wrong."));
    }
    await load();
    setBusy(false);
  }

  function pick(f: File | undefined) {
    if (!f) return;
    if (!/^audio\//.test(f.type)) return setMsg("Error: Choose an audio file.");
    if (f.size > MAX_MB * 1024 * 1024) return setMsg("Error: The file is bigger than " + MAX_MB + "MB.");
    setMsg("");
    take(f, f.name);
  }

  function add() {
    if (!title.trim()) return setMsg("Error: Type a title first.");
    if (!file) return setMsg("Error: Record or choose an audio first.");
    void work(async () => {
      const url = await uploadFile(supabase, file.blob, file.name, "guides");
      const last = Math.max(0, ...(rows || []).map((r) => r.sort_order));
      const r = await supabase.from("audio_guides").insert({ title: title.trim().slice(0, 80), language: language.trim().slice(0, 30) || "English", url, sort_order: last + 1 });
      if (r.error) await removeStored(supabase, [url]);
      else {
        setTitle("");
        setFile(null);
      }
      return r;
    }, "Added. Vendors see it on queued orders now.");
  }

  function move(i: number, by: number) {
    const list = [...(rows || [])];
    const [x] = list.splice(i, 1);
    list.splice(i + by, 0, x);
    void work(async () => {
      for (let n = 0; n < list.length; n++) {
        const r = await supabase.from("audio_guides").update({ sort_order: n + 1 }).eq("id", list[n].id);
        if (r.error) return r;
      }
    }, "Order saved.");
  }

  function remove(r: any) {
    if (!window.confirm('Delete "' + r.title + '"?')) return;
    void work(async () => {
      const d = await supabase.from("audio_guides").delete().eq("id", r.id);
      if (!d.error) await removeStored(supabase, [r.url]);
      return d;
    }, "Deleted.");
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-8">
      <div>
        <h1 className="font-display text-2xl text-indigo">Audio guides</h1>
        <p className="mt-1 text-sm text-ink/60">Every audio that is ON shows on all queued MTN orders, for vendors to play or share with customers.</p>
      </div>
      {msg && <p className={"rounded-xl p-3 text-sm " + (msg.startsWith("Error") ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800")}>{msg}</p>}

      {rows === null ? <p className="text-sm text-ink/60">Loading...</p> : null}
      {rows && rows.length === 0 ? <p className="text-sm text-ink/60">No audio yet. Add the first one below.</p> : null}
      {(rows || []).map((r, i) => (
        <section key={r.id} className={card}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-ink">{r.title}</p>
              <p className="text-xs text-ink/60">{r.language}</p>
            </div>
            <span className={"shrink-0 text-xs font-bold " + (r.active ? "text-leaf" : "text-red-600")}>{r.active ? "ON" : "OFF"}</span>
          </div>
          <audio controls preload="none" src={r.url} className="mt-3 w-full" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={tinyButton} disabled={busy} onClick={() => work(() => supabase.from("audio_guides").update({ active: !r.active }).eq("id", r.id), r.active ? "Hidden from vendors." : "Vendors can play it now.")}>
              {r.active ? "Turn off" : "Turn on"}
            </button>
            <button className={tinyButton} disabled={busy || i === 0} onClick={() => move(i, -1)}>Move up</button>
            <button className={tinyButton} disabled={busy || i === (rows || []).length - 1} onClick={() => move(i, 1)}>Move down</button>
            <button className={tinyButton + " text-red-700"} disabled={busy} onClick={() => remove(r)}>Delete</button>
          </div>
        </section>
      ))}

      <section className={card + " space-y-3"}>
        <h2 className="font-semibold text-ink">Add your own</h2>
        <input className={input} aria-label="Title" placeholder="Title, e.g. How BMI works" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className={input} aria-label="Language" placeholder="Language" maxLength={30} value={language} onChange={(e) => setLanguage(e.target.value)} />
        {rec.recording ? (
          <button className={dangerButton + " w-full"} onClick={rec.stop}>Stop recording ({clock(rec.seconds)})</button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button className={lightButton} disabled={busy} onClick={async () => setMsg(await rec.start().then((e) => (e ? "Error: " + e : "")))}>
              {file ? "Record again" : "Record my voice"}
            </button>
            <label className={lightButton + " cursor-pointer"}>
              Choose audio file
              <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
        )}
        {file && !rec.recording && (
          <div>
            <p className="text-xs text-ink/60">{file.name}</p>
            <audio controls src={file.preview} className="mt-1 w-full" />
          </div>
        )}
        <button className={button + " w-full"} disabled={busy || rec.recording} onClick={add}>{busy ? "Saving..." : "Add to queued orders"}</button>
      </section>
    </main>
  );
}

// END OF FILE
