"use client";

// Supplier balances that move by themselves: digits roll, money flies out to each order, and the
// bar drains. Asks the server every few seconds, only while this page is open on the screen.
import { useEffect, useRef, useState } from "react";

type Sent = { order_number: string; supplier: string; pack: string; phone: string; at: string };
type Side = { ok: boolean; cedis?: number; message?: string; stale?: boolean };
type Move = { id: number; text: string; down: boolean };

const EVERY = 7000;
const f2 = (n: number) => n.toFixed(2);

const CSS = `
.lb-col{display:inline-block;height:1.15em;line-height:1.15em;overflow:hidden;vertical-align:bottom}
.lb-reel{display:block;transition:transform 1.1s cubic-bezier(.2,.85,.25,1)}
.lb-reel>span{display:block;height:1.15em;text-align:center}
@keyframes lb-float{0%{opacity:0;transform:translateY(10px) scale(.9)}15%{opacity:1;transform:none}70%{opacity:1}100%{opacity:0;transform:translateY(-26px)}}
.lb-float{animation:lb-float 3.6s ease-out both}
@keyframes lb-fly{0%{left:0;opacity:0;transform:scale(.6)}12%{opacity:1;transform:scale(1)}85%{opacity:1}100%{left:calc(100% - 3.6rem);opacity:0;transform:scale(.7)}}
.lb-fly{animation:lb-fly 2.4s cubic-bezier(.45,.05,.4,1) both}
@keyframes lb-hit{0%,100%{box-shadow:0 0 0 0 rgba(200,16,46,0)}30%{box-shadow:0 0 0 5px rgba(200,16,46,.18)}}
.lb-hit{animation:lb-hit 1.2s ease-out 2}
@keyframes lb-dot{0%,100%{opacity:1}50%{opacity:.3}}
.lb-dot{animation:lb-dot 1.8s ease-in-out infinite}
@keyframes lb-row{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}
.lb-row{animation:lb-row .5s ease-out both}
@media (prefers-reduced-motion:reduce){.lb-reel{transition:none}.lb-fly{display:none}.lb-float,.lb-hit,.lb-dot,.lb-row{animation:none}}
`;

function Digits({ value }: { value: string }) {
  const chars = value.split("");
  return (
    <span aria-label={value} role="text" className="tabular-nums">
      {chars.map((c, i) => {
        const key = chars.length - i; // counted from the right, so the pesewas keep their place
        if (!/\d/.test(c)) return <span key={key} aria-hidden>{c}</span>;
        return (
          <span key={key} aria-hidden className="lb-col">
            <span className="lb-reel" style={{ transform: "translateY(-" + Number(c) * 10 + "%)" }}>
              {"0123456789".split("").map((d) => <span key={d}>{d}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

function Wallet({ title, side, orders, tick }: { title: string; side: Side | null; orders: Sent[]; tick: number }) {
  const last = useRef<number | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const [peak, setPeak] = useState(0);
  const [moves, setMoves] = useState<Move[]>([]);
  const [flying, setFlying] = useState<Sent[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const [hit, setHit] = useState(0);
  const timers = useRef<any[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));

  useEffect(() => {
    if (!side) return;
    // New orders since the last look (the first look only fills the list)
    const known = seen.current;
    const fresh2 = known ? orders.filter((o) => !known.has(o.order_number + o.at)) : [];
    seen.current = new Set([...(known ? Array.from(known) : []), ...orders.map((o) => o.order_number + o.at)]);
    if (fresh2.length) {
      setFresh(fresh2.map((o) => o.order_number));
      setFlying(fresh2.slice(0, 5));
      later(() => setFlying([]), 5000);
    }
    if (!side.ok || typeof side.cedis !== "number") return;
    const now = side.cedis;
    const diff = last.current === null ? 0 : Math.round((now - last.current) * 100) / 100;
    last.current = now;
    setPeak((p) => (diff > 0 || now > p ? now : p));
    if (diff) {
      const id = Date.now();
      setMoves((m) => [...m, { id, down: diff < 0, text: (diff < 0 ? "- " : "+ ") + f2(Math.abs(diff)) }]);
      if (diff < 0) setHit(id);
      later(() => setMoves((m) => m.filter((x) => x.id !== id)), 3700);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const left = side && side.ok && peak > 0 ? Math.max(2, Math.min(100, ((side.cedis || 0) / peak) * 100)) : 0;
  return (
    <div className="relative rounded-2xl border border-line bg-white p-4">
      {hit > 0 && <span key={hit} aria-hidden className="lb-hit pointer-events-none absolute inset-0 rounded-2xl" />}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink/60">{title}</p>
        {side && (side.stale || !side.ok) ? (
          <span className="text-[11px] font-bold text-amber-800">No answer, trying again</span>
        ) : (
          <span className="flex items-center gap-1.5 text-[11px] font-bold text-green-700">
            <span className="lb-dot h-2 w-2 rounded-full bg-green-600" /> Live
          </span>
        )}
      </div>
      <div className="relative mt-1">
        {!side ? (
          <p className="text-2xl font-bold text-ink/40">...</p>
        ) : side.ok ? (
          <p className="flex gap-2 text-2xl font-bold leading-[1.15] text-ink"><span>GHS</span><Digits value={f2(side.cedis || 0)} /></p>
        ) : (
          <p className="text-sm font-semibold text-red-700">Error: {side.message || "unknown"}</p>
        )}
        {moves.map((m) => (
          <span key={m.id} className={"lb-float absolute right-0 top-0 text-lg font-black " + (m.down ? "text-red-600" : "text-green-700")}>
            {m.text}
          </span>
        ))}
      </div>

      <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/70">
        <div
          className={"h-full rounded-full transition-all duration-1000 " + (left < 20 ? "bg-red-600" : "bg-green-600")}
          style={{ width: left + "%" }}
        />
      </div>

      {flying.length > 0 && (
        <div aria-hidden className="relative mt-2 h-7">
          <span className="absolute left-0 right-0 top-1/2 border-t border-dashed border-ink/20" />
          {flying.map((o, i) => (
            <span
              key={o.order_number}
              className="lb-fly absolute top-0.5 w-14 truncate rounded-full bg-red-600 px-1 py-1 text-center text-[11px] font-bold leading-none text-white"
              style={{ animationDelay: i * 0.5 + "s" }}
            >
              {o.pack}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2 divide-y divide-line/60">
        {orders.length === 0 && side && <p className="py-1 text-xs text-ink/60">No order sent yet.</p>}
        {orders.slice(0, 4).map((o) => (
          <div
            key={o.order_number + o.at}
            className={"flex items-center justify-between gap-2 py-1.5 text-xs " + (fresh.includes(o.order_number) ? "lb-row font-bold text-ink" : "text-ink/70")}
          >
            <span className="min-w-0 truncate">{o.pack} to {o.phone || "customer"}</span>
            <span className="shrink-0 tabular-nums">
              {o.order_number.replace("MSP-ORD-", "")}, {new Date(o.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LiveBalances() {
  const [data, setData] = useState<{ justice: Side; xpres: Side; orders: Sent[] } | null>(null);
  const [tick, setTick] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    let stop = false;
    async function look() {
      if (busy.current || document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        const res = await fetch("/api/admin/justice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "live" }),
        });
        const j = await res.json();
        if (!stop && j && j.justice) {
          // A supplier that misses one answer keeps its last figure on the screen
          const keep = (now: Side, old?: Side): Side => (!now.ok && old && old.ok ? { ...old, stale: true } : now);
          setData((d) => ({ ...j, justice: keep(j.justice, d?.justice), xpres: keep(j.xpres, d?.xpres) }));
          setTick((t) => t + 1);
        }
      } catch {
        // no network for a moment: the last figures stay and it tries again
      }
      busy.current = false;
    }
    void look();
    const t = setInterval(look, EVERY);
    document.addEventListener("visibilitychange", look);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);

  const of = (s: string) => (data ? data.orders.filter((o) => o.supplier === s) : []);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <Wallet title="Justice balance (MTN)" side={data && data.justice} orders={of("justice")} tick={tick} />
      <Wallet title="XpresPortal balance (ATishare)" side={data && data.xpres} orders={of("xpres")} tick={tick} />
    </>
  );
}

// END OF FILE
