"use client";

import { useEffect, useState } from "react";

type Order = {
  reference: string;
  label: string;
  cpName: string;
  kind: "voucher" | "result";
  status: string;
  message: string;
  statusCode: string;
  price: number;
  phone: string;
  indexNumber: string;
  vouchers: { serial: string; pin: string }[];
  result: any;
  createdAt: string;
};

const CED = "GH₵";

function nice(k: string): string {
  return k
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}
const isUrl = (v: any) => typeof v === "string" && /^https?:\/\//.test(v);
const isPrim = (v: any) => v === null || ["string", "number", "boolean"].includes(typeof v);

// Shows any result shape: plain fields, tables for lists, buttons for links
function Fields({ value, depth }: { value: any; depth: number }) {
  if (value === null || value === undefined || depth > 3) return null;
  if (isPrim(value)) {
    return isUrl(value) ? (
      <a href={value} target="_blank" rel="noreferrer" className="font-semibold text-indigo underline">
        Open
      </a>
    ) : (
      <span>{String(value)}</span>
    );
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (value.every(isPrim)) return <span>{value.join(", ")}</span>;
    const cols = Array.from(
      new Set(value.flatMap((r: any) => (r && typeof r === "object" ? Object.keys(r).filter((k) => isPrim(r[k])) : [])))
    ).slice(0, 4);
    return (
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-ink/60">
            {cols.map((c) => (
              <th key={c} className="py-1 pr-2">
                {nice(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {value.map((r: any, i: number) => (
            <tr key={i} className="border-b border-line/60">
              {cols.map((c) => (
                <td key={c} className="py-1.5 pr-2 font-medium">
                  {r && r[c] !== undefined && r[c] !== null ? <Fields value={r[c]} depth={depth + 1} /> : ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const keys = Object.keys(value).filter((k) => value[k] !== null && value[k] !== undefined && value[k] !== "");
  const links = keys.filter((k) => isUrl(value[k]));
  const plain = keys.filter((k) => isPrim(value[k]) && !isUrl(value[k]));
  const nested = keys.filter((k) => !isPrim(value[k]));
  return (
    <div className="flex flex-col gap-3">
      {plain.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          {plain.map((k) => (
            <div key={k} className="contents">
              <div className="text-ink/60">{nice(k)}</div>
              <div className="break-words font-semibold">{String(value[k])}</div>
            </div>
          ))}
        </div>
      )}
      {links.map((k) => (
        <a
          key={k}
          href={value[k]}
          target="_blank"
          rel="noreferrer"
          className="block rounded-pill bg-gold py-3 text-center font-bold text-white shadow"
        >
          Download {nice(k).replace(/ ?url$/i, "") || "PDF"}
        </a>
      ))}
      {nested.map((k) => (
        <div key={k}>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink/50">{nice(k)}</div>
          <Fields value={value[k]} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
}

function needText(code: string): string {
  if (code === "InvalidIndexNumber") return "The index number was not found. Please correct it.";
  if (code === "InvalidDob") return "The date of birth does not match. Please correct it.";
  return "The details did not match. Please check and correct them.";
}

export default function OrderView({ r, t, onNew }: { r: string; t: string; onNew: () => void }) {
  const [o, setO] = useState<Order | null>(null);
  const [err, setErr] = useState("");
  const [fix, setFix] = useState({ indexNumber: "", year: "", dob: "" });
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stop = false;
    let timer: any = null;
    const started = Date.now();
    async function load() {
      try {
        const res = await fetch("/api/checker?r=" + encodeURIComponent(r) + "&t=" + encodeURIComponent(t), {
          cache: "no-store",
        });
        const j = await res.json();
        if (stop) return;
        if (!res.ok) {
          setErr(j.error || "Not found.");
          return;
        }
        setO(j.order);
        const open = j.order.status === "pending";
        if (open && Date.now() - started < 20 * 60 * 1000) timer = setTimeout(load, 5000);
      } catch {
        if (!stop) timer = setTimeout(load, 8000);
      }
    }
    load();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [r, t, tick]);

  async function sendFix() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/checker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "correct", r, t, ...fix }),
      });
      const j = await res.json();
      if (!res.ok) setErr(j.error || "Could not send.");
      else setTick((x: number) => x + 1);
    } catch {
      setErr("Network error. Try again.");
    }
    setBusy(false);
  }

  if (err && !o) return <p className="py-10 text-center text-sm text-red-600">{err}</p>;
  if (!o) return <p className="py-10 text-center text-sm text-ink/60">Loading...</p>;

  const input = "w-full rounded-xl border border-line bg-white p-3 text-base";
  const code = o.statusCode;
  const askIndex = code !== "InvalidDob";
  const askDob = code === "InvalidDob" || (code === "InvalidCredentials" && (o.cpName === "WasscePrivate" || o.cpName === "ShsPlacement"));
  const askYear = code === "InvalidCredentials" && o.cpName !== "ShsPlacement";

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-line bg-white p-4 text-sm">
        <div className="font-bold">{o.label}</div>
        <div className="mt-1 text-ink/60">
          {CED} {o.price.toFixed(2)} - Ref {o.reference}
        </div>
      </div>

      {o.status === "pending" && (
        <div className="rounded-2xl border border-gold bg-white p-4 text-sm">
          <p className="font-semibold text-indigo">Approve the MoMo prompt sent to {o.phone}.</p>
          <p className="mt-2 text-ink/70">
            MTN: if no pop-up shows, dial *170#, choose My Wallet, then My Approvals. This page updates by itself once
            payment is confirmed.
          </p>
          <p className="mt-3 animate-pulse text-xs text-ink/50">Waiting...</p>
        </div>
      )}

      {o.status === "needs_input" && (
        <div className="flex flex-col gap-3 rounded-2xl border border-gold bg-white p-4 text-sm">
          <p className="font-semibold text-indigo">{needText(code)}</p>
          {askIndex && (
            <input
              className={input}
              placeholder="Index number"
              value={fix.indexNumber}
              onChange={(e: any) => setFix({ ...fix, indexNumber: e.target.value })}
            />
          )}
          {askYear && (
            <input
              className={input}
              inputMode="numeric"
              placeholder="Exam year, e.g. 2025"
              value={fix.year}
              onChange={(e: any) => setFix({ ...fix, year: e.target.value })}
            />
          )}
          {askDob && (
            <label className="text-xs text-ink/60">
              Date of birth
              <input
                type="date"
                className={input}
                value={fix.dob}
                onChange={(e: any) => setFix({ ...fix, dob: e.target.value })}
              />
            </label>
          )}
          <button
            disabled={busy}
            onClick={sendFix}
            className="rounded-pill bg-gold py-3 font-bold text-white shadow disabled:opacity-50"
          >
            {busy ? "Sending..." : "Check again"}
          </button>
          {err && <p className="text-red-600">{err}</p>}
        </div>
      )}

      {o.status === "failed" && (
        <div className="rounded-2xl border border-red-300 bg-white p-4 text-sm">
          <p className="font-semibold text-red-700">This request was not completed.</p>
          <p className="mt-1 text-ink/70">{o.message}</p>
          <p className="mt-1 text-ink/70">If money left your wallet, contact the seller with Ref {o.reference}.</p>
        </div>
      )}

      {o.status === "complete" && o.kind === "voucher" && (
        <div className="flex flex-col gap-3">
          {o.vouchers.length === 0 && (
            <p className="rounded-2xl border border-line bg-white p-4 text-sm">
              Paid. Your voucher is being prepared. Refresh this page in a minute.
            </p>
          )}
          {o.vouchers.map((v, i) => (
            <div key={i} className="rounded-2xl border-2 border-indigo bg-white p-4">
              <div className="text-xs text-ink/60">Serial number</div>
              <div className="select-all break-all text-xl font-bold tracking-wider">{v.serial}</div>
              <div className="mt-2 text-xs text-ink/60">PIN</div>
              <div className="select-all break-all text-xl font-bold tracking-wider text-indigo">{v.pin}</div>
            </div>
          ))}
          <p className="text-xs text-ink/60">Write these down or take a screenshot. Keep this page link to see them again.</p>
        </div>
      )}

      {o.status === "complete" && o.kind === "result" && (
        <div className="rounded-2xl border-2 border-indigo bg-white p-4">
          {o.result ? (
            <Fields value={o.result} depth={0} />
          ) : (
            <p className="text-sm">Paid. Your result is being prepared. Refresh this page in a minute.</p>
          )}
          <p className="mt-3 text-xs text-ink/60">Keep this page link to see your result again.</p>
        </div>
      )}

      {o.status !== "pending" && o.status !== "needs_input" && (
        <button onClick={onNew} className="rounded-pill border border-line bg-white py-3 text-sm font-semibold">
          Buy another
        </button>
      )}
    </div>
  );
}

// END OF FILE
