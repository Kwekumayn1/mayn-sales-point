"use client";

import { useEffect, useState } from "react";
import OrderView from "./view";

type Svc = {
  key: string;
  kind: "voucher" | "result";
  label: string;
  price: number;
  needsYear: boolean;
  needsDob: boolean;
};

const CED = "GH₵";

function readUrl() {
  try {
    const q = new URLSearchParams(window.location.search);
    return { s: q.get("s") || "", r: q.get("r") || "", t: q.get("t") || "" };
  } catch {
    return { s: "", r: "", t: "" };
  }
}

function setUrl(s: string, r: string, t: string) {
  const q = new URLSearchParams();
  if (s) q.set("s", s);
  if (r) q.set("r", r);
  if (t) q.set("t", t);
  try {
    window.history.replaceState(null, "", "/checker?" + q.toString());
  } catch {
    /* ignore */
  }
}

export default function CheckerPage() {
  const [ready, setReady] = useState(false);
  const [slug, setSlug] = useState("");
  const [order, setOrder] = useState<{ r: string; t: string } | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [services, setServices] = useState<Svc[]>([]);
  const [loadErr, setLoadErr] = useState("");
  const [pick, setPick] = useState("");
  const [form, setForm] = useState({ phone: "", indexNumber: "", year: "", dob: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const u = readUrl();
    setSlug(u.s);
    if (u.r && u.t) setOrder({ r: u.r, t: u.t });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !slug) return;
    (async () => {
      try {
        const res = await fetch("/api/checker?s=" + encodeURIComponent(slug), { cache: "no-store" });
        const j = await res.json();
        if (!res.ok) {
          setLoadErr(j.error || "Store not found.");
          return;
        }
        setVendorName(j.vendorName || "");
        setServices(j.services || []);
      } catch {
        setLoadErr("Network error. Please refresh.");
      }
    })();
  }, [ready, slug]);

  const svc = services.find((x) => x.key === pick) || null;

  async function buy() {
    if (!svc) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/checker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", s: slug, service: svc.key, ...form }),
      });
      const j = await res.json();
      if (!res.ok) {
        setErr(j.error || "Could not start. Try again.");
      } else {
        setUrl(slug, j.reference, j.token);
        setOrder({ r: j.reference, t: j.token });
      }
    } catch {
      setErr("Network error. Try again.");
    }
    setBusy(false);
  }

  function startNew() {
    setUrl(slug, "", "");
    setOrder(null);
    setPick("");
    setErr("");
  }

  const input = "w-full rounded-xl border border-line bg-white p-3 text-base";
  const vouchers = services.filter((x) => x.kind === "voucher");
  const results = services.filter((x) => x.kind === "result");

  function list(title: string, items: Svc[]) {
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-ink/50">{title}</div>
        {items.map((x) => (
          <button
            key={x.key}
            onClick={() => {
              setPick(x.key);
              setErr("");
            }}
            className={`flex items-center justify-between rounded-2xl border bg-white p-4 text-left shadow-sm ${
              pick === x.key ? "border-gold ring-2 ring-gold" : "border-line"
            }`}
          >
            <span className="font-semibold">{x.label}</span>
            <span className="font-bold text-indigo">
              {CED} {x.price.toFixed(2)}
            </span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-4 pb-16">
      <header className="-mx-4 mb-5 bg-indigo px-5 py-6 text-white shadow-md">
        <h1 className="text-2xl">Results Checker</h1>
        <p className="mt-1 text-sm text-white/80">{vendorName ? "Sold by " + vendorName : "BECE, WASSCE and SHS placement"}</p>
      </header>

      {!ready ? (
        <p className="py-10 text-center text-sm text-ink/60">Loading...</p>
      ) : order ? (
        <OrderView r={order.r} t={order.t} onNew={startNew} />
      ) : !slug ? (
        <p className="py-10 text-center text-sm text-ink/60">Open this page from a seller&apos;s store link.</p>
      ) : loadErr ? (
        <p className="py-10 text-center text-sm text-red-600">{loadErr}</p>
      ) : services.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink/60">No checker services available right now.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {list("Checker vouchers (serial + PIN)", vouchers)}
          {list("Instant results (we check it for you)", results)}

          {svc && (
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
              <div className="font-bold">{svc.label}</div>
              {svc.kind === "result" && (
                <>
                  <input
                    className={input}
                    placeholder="Index number"
                    value={form.indexNumber}
                    onChange={(e: any) => setForm({ ...form, indexNumber: e.target.value })}
                  />
                  {svc.needsYear && (
                    <input
                      className={input}
                      inputMode="numeric"
                      placeholder="Exam year, e.g. 2025"
                      value={form.year}
                      onChange={(e: any) => setForm({ ...form, year: e.target.value })}
                    />
                  )}
                  {svc.needsDob && (
                    <label className="text-xs text-ink/60">
                      Date of birth
                      <input
                        type="date"
                        className={input}
                        value={form.dob}
                        onChange={(e: any) => setForm({ ...form, dob: e.target.value })}
                      />
                    </label>
                  )}
                </>
              )}
              <input
                className={input}
                inputMode="tel"
                placeholder="MoMo number to pay, e.g. 0241234567"
                value={form.phone}
                onChange={(e: any) => setForm({ ...form, phone: e.target.value })}
              />
              <p className="text-xs text-ink/60">A MoMo prompt will be sent to this number. Approve it to pay.</p>
              <button
                disabled={busy}
                onClick={buy}
                className="rounded-pill bg-gold py-3 text-base font-bold text-white shadow disabled:opacity-50"
              >
                {busy ? "Sending prompt..." : "Pay " + CED + " " + svc.price.toFixed(2)}
              </button>
              {err && <p className="text-sm text-red-600">{err}</p>}
            </div>
          )}

          {slug && (
            <a href={"/s/" + encodeURIComponent(slug)} className="text-center text-sm text-indigo underline">
              Back to store
            </a>
          )}
        </div>
      )}
    </main>
  );
}

// END OF FILE
