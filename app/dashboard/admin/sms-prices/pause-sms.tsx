"use client";

// One switch that stops every SMS going out through Moolre
import { useEffect, useState } from "react";

export default function PauseSms() {
  const [paused, setPaused] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/admin/sms-delivery", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: any) => (j.error ? setErr(j.error) : setPaused(!!j.paused)))
      .catch(() => setErr("Could not read the SMS switch."));
  }, []);

  async function flip() {
    const on = !paused;
    if (!window.confirm(on ? "Stop every Moolre SMS on the site: customers, vendors, ads and alerts?" : "Start sending SMS through Moolre again? Messages missed while it was paused are not sent.")) return;
    setBusy(true);
    setErr("");
    try {
      const j = await (
        await fetch("/api/admin/sms-delivery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "pause", on }) })
      ).json();
      if (j.error) setErr(j.error);
      else setPaused(!!j.paused);
    } catch {
      setErr("Could not reach the server. Nothing was changed.");
    }
    setBusy(false);
  }

  if (paused === null && !err) return null;
  return (
    <section className={"mt-5 rounded-2xl border p-5 " + (paused ? "border-red-600 bg-red-50" : "border-line bg-white")}>
      <p className="text-sm font-bold text-ink">Moolre SMS: {paused === null ? "unknown" : paused ? "PAUSED" : "ON"}</p>
      <p className="mt-1 text-xs text-ink/75">
        {paused
          ? "No SMS is going out. Orders, payments and deliveries continue as normal. \"Test both routes\" still works, so you can check Moolre before you resume."
          : "Pause this if Moolre is not delivering, so you do not pay for SMS that never arrive."}
      </p>
      {err && <p className="mt-2 text-sm font-semibold text-red-700">{err}</p>}
      {paused !== null && (
        <button onClick={() => void flip()} disabled={busy} className="mt-3 rounded-pill bg-ink px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">
          {busy ? "Saving..." : paused ? "Resume SMS" : "Pause SMS"}
        </button>
      )}
    </section>
  );
}

// END OF FILE
