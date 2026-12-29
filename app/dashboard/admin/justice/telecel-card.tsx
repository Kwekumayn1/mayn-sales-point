"use client";

// Telecel data through Brosoleen: balance, settings and its own on/off switch.
import { useEffect, useState } from "react";

async function api(body: any): Promise<any> {
  try {
    const res = await fetch("/api/admin/brosoleen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return { error: "Could not reach the server." };
  }
}

export default function TelecelCard() {
  const [info, setInfo] = useState<any>(null);
  const [nets, setNets] = useState<{ id: number; name: string }[]>([]);
  const [net, setNet] = useState(0);
  const [unit, setUnit] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function load() {
    const r = await api({ action: "status" });
    if (r.error) return setMsg("Error: " + r.error);
    setInfo(r);
    setNet(r.settings.networkId);
    setUnit(r.settings.gbUnit);
  }
  useEffect(() => {
    void load();
  }, []);

  async function run(body: any, done: string) {
    setBusy(true);
    setMsg("");
    const r = await api(body);
    setBusy(false);
    setMsg(r.error ? "Error: " + r.error : done);
    if (!r.error && body.action !== "check") await load();
    return r;
  }

  async function check() {
    const r = await run({ action: "check" }, "Connected. Now choose Telecel below.");
    if (!r.error) setNets(r.networks || []);
  }

  if (!info) return msg ? <p className="mt-3 text-sm text-red-700">{msg}</p> : null;
  const s = info.settings;
  const ready = s.networkId > 0 && s.gbUnit > 0;
  const btn = "rounded-pill border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-50";
  const sel = "rounded-xl border border-line bg-white px-2 py-1.5 text-sm";

  function toggle() {
    const ask = s.on
      ? "Turn OFF Telecel auto-send? New Telecel orders will wait for you."
      : "Turn ON Telecel auto-send? " + info.waiting + " paid Telecel order(s) not sent yet will go out too. If you already served any of them yourself, mark them first.";
    if (window.confirm(ask)) void run({ action: "auto", on: !s.on }, s.on ? "Telecel auto-send is off." : "Telecel auto-send is on.");
  }

  return (
    <div className="mt-3 rounded-2xl border border-line bg-white p-4">
      <p className="text-xs text-ink/50">Brosoleen balance (Telecel)</p>
      <p className="mt-1 text-xl font-semibold text-ink">
        {info.balance.ok ? "GHS " + Number(info.balance.cedis).toFixed(2) : "Error: " + info.balance.message}
      </p>
      <p className="mt-2 text-sm text-ink">
        Telecel auto-send: <b className={s.on ? "text-leaf" : "text-red-600"}>{s.on ? "ON" : "OFF"}</b>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className={btn} disabled={busy} onClick={check}>
          Check Brosoleen
        </button>
        <button className={btn} disabled={busy || (!s.on && !ready)} onClick={toggle}>
          {s.on ? "Turn off" : "Turn on"}
        </button>
      </div>
      {(nets.length > 0 || ready) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label="Telecel network" className={sel} value={net} onChange={(e) => setNet(Number(e.target.value))}>
            <option value={0}>Choose Telecel</option>
            {net > 0 && !nets.some((n) => n.id === net) && <option value={net}>Network {net} (saved)</option>}
            {nets.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} (id {n.id})
              </option>
            ))}
          </select>
          <select aria-label="Size of 1GB" className={sel} value={unit} onChange={(e) => setUnit(Number(e.target.value))}>
            <option value={0}>1GB = ?</option>
            <option value={1000}>1GB = 1000</option>
            <option value={1024}>1GB = 1024</option>
          </select>
          <button
            className={btn}
            disabled={busy || !net || !unit}
            onClick={() => run({ action: "save", networkId: net, gbUnit: unit }, "Saved. Send one order to test before turning it on.")}
          >
            Save
          </button>
        </div>
      )}
      {msg && <p className="mt-2 text-sm text-ink">{msg}</p>}
      <p className="mt-2 text-xs text-ink/50">
        Checking and saving buy nothing. While this is off, &quot;Send now&quot; on a Telecel order still sends that one order.
      </p>
    </div>
  );
}

// END OF FILE
