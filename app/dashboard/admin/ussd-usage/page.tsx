"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type VRow = {
  vendor: string;
  vendorCode: string;
  name: string;
  phone: string;
  balance: number;
  usedPeriod: number;
  usedTotal: number;
  bought: number;
  purchases: number;
  spent: number;
  lastUsed: string | null;
  lastPurchase: string | null;
  alertedAt: string | null;
  alertSent: boolean | null;
};
type Purchase = {
  createdAt: string;
  vendorCode: string;
  name: string;
  sessions: number;
  amount: number | null;
};

const card = "rounded-2xl border border-line bg-white p-5";
const input = "w-full rounded-xl border border-line bg-white px-3 py-3 text-sm";
const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";

const DEFAULT_ALERT =
  "Mayn Sales Point: you have {{balance}} USSD sessions left. Buy more on My USSD so customers can keep reaching you on {{ussd_code}} with ID {{vendor_id}}.";

const PERIODS: [number, string][] = [
  [1, "Last 24 hours"],
  [7, "7 days"],
  [30, "30 days"],
  [36500, "All time"],
];

function when(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("en-GB", {
      timeZone: "Africa/Accra",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function money(n: number): string {
  return "GHS " + Number(n || 0).toFixed(2);
}

function alertPreview(t: string, threshold: string, code: string): string {
  return (t || DEFAULT_ALERT)
    .split("{{balance}}")
    .join(threshold || "100")
    .split("{{vendor_id}}")
    .join("116")
    .split("{{ussd_code}}")
    .join(code);
}

function status(balance: number, limit: number): { text: string; cls: string } {
  if (balance <= 0) return { text: "Empty", cls: "bg-red-100 text-red-800" };
  if (balance <= limit) return { text: "Low", cls: "bg-amber-100 text-amber-900" };
  return { text: "OK", cls: "bg-green-100 text-green-800" };
}

export default function UssdUsagePage() {
  const supabase: any = useMemo(() => createClient(), []);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [days, setDays] = useState(7);
  const [sort, setSort] = useState("used");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<VRow[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [billing, setBilling] = useState(false);
  const [ussdCode, setUssdCode] = useState("*426*240#");
  const [alertOn, setAlertOn] = useState(true);
  const [threshold, setThreshold] = useState("100");
  const [alertMsg, setAlertMsg] = useState(DEFAULT_ALERT);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRows = useCallback(
    async (d: number) => {
      const { data, error } = await supabase.rpc("admin_ussd_overview", { p_days: d });
      if (error) {
        setNotice({ ok: false, text: error.message });
        return;
      }
      setRows(
        ((data ?? []) as any[]).map((r) => ({
          vendor: String(r.vendor),
          vendorCode: r.vendor_code ? String(r.vendor_code) : "",
          name: r.full_name ? String(r.full_name) : "",
          phone: r.phone ? String(r.phone) : "",
          balance: Number(r.balance) || 0,
          usedPeriod: Number(r.used_period) || 0,
          usedTotal: Number(r.used_total) || 0,
          bought: Number(r.purchased_sessions) || 0,
          purchases: Number(r.purchases) || 0,
          spent: Number(r.spent) || 0,
          lastUsed: r.last_used || null,
          lastPurchase: r.last_purchase || null,
          alertedAt: r.alerted_at || null,
          alertSent: typeof r.alert_sent === "boolean" ? r.alert_sent : null,
        }))
      );
    },
    [supabase]
  );

  const loadOther = useCallback(async () => {
    const { data: s } = await supabase.rpc("admin_ussd_summary");
    setSummary(s || null);

    const { data: p } = await supabase.rpc("admin_ussd_purchases", { p_limit: 30 });
    setPurchases(
      ((p ?? []) as any[]).map((x) => ({
        createdAt: String(x.created_at),
        vendorCode: x.vendor_code ? String(x.vendor_code) : "",
        name: x.full_name ? String(x.full_name) : "",
        sessions: Number(x.sessions) || 0,
        amount: x.amount_paid === null || x.amount_paid === undefined ? null : Number(x.amount_paid),
      }))
    );

    const { data: st } = await supabase
      .from("ussd_settings")
      .select("billing_enabled, ussd_code, low_alert_enabled, low_alert_threshold, low_alert_message")
      .eq("id", 1)
      .maybeSingle();
    if (st) {
      setBilling(st.billing_enabled === true);
      if (st.ussd_code) setUssdCode(String(st.ussd_code));
      setAlertOn(st.low_alert_enabled !== false);
      if (st.low_alert_threshold) setThreshold(String(st.low_alert_threshold));
      if (st.low_alert_message) setAlertMsg(String(st.low_alert_message));
    }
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
      if (ok) await loadOther();
    })();
  }, [supabase, loadOther]);

  useEffect(() => {
    if (allowed) void loadRows(days);
  }, [allowed, days, loadRows]);

  const limit = parseInt(threshold, 10) > 0 ? parseInt(threshold, 10) : 100;

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter(
      (r) => !q || (r.name + " " + r.vendorCode + " " + r.phone).toLowerCase().includes(q)
    );
    const sorted = list.slice();
    if (sort === "low") sorted.sort((a, b) => a.balance - b.balance);
    else if (sort === "spent") sorted.sort((a, b) => b.spent - a.spent || b.bought - a.bought);
    else sorted.sort((a, b) => b.usedPeriod - a.usedPeriod || b.usedTotal - a.usedTotal);
    return sorted;
  }, [rows, search, sort]);

  const lowCount = rows.filter((r) => r.balance <= limit).length;
  const preview = alertPreview(alertMsg, threshold, ussdCode);
  const plain = /^[\x20-\x7E]*$/.test(preview);

  async function saveAlerts() {
    setBusy("alerts");
    setNotice(null);
    const { error } = await supabase.rpc("admin_set_ussd_alerts", {
      p_enabled: alertOn,
      p_threshold: parseInt(threshold, 10),
      p_message: alertMsg,
    });
    setBusy("");
    if (error) {
      setNotice({ ok: false, text: error.message });
      return;
    }
    setNotice({ ok: true, text: "Reminder settings saved." });
  }

  async function remind(r: VRow) {
    const who = (r.name || "Vendor") + " (ID " + (r.vendorCode || "-") + ")";
    if (!window.confirm("Send a low-sessions reminder SMS to " + who + "?")) return;
    setBusy(r.vendor);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/ussd-remind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor: r.vendor }),
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok) {
        setNotice({ ok: false, text: (json && json.error) || "Could not send the reminder." });
      } else {
        setNotice({ ok: true, text: "Reminder sent to " + who + "." });
        await loadRows(days);
      }
    } catch {
      setNotice({ ok: false, text: "Network problem. Try again." });
    }
    setBusy("");
  }

  if (allowed === null) {
    return <main className="mx-auto max-w-4xl px-6 py-10 text-sm text-ink/60">Loading...</main>;
  }
  if (!allowed) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10 text-sm text-red-700">
        This page is for admins only.
      </main>
    );
  }

  const tiles = [
    { label: "Sessions used today", value: Number(summary?.today ?? 0).toLocaleString(), color: "#CE1126" },
    { label: "Used in 7 days", value: Number(summary?.week ?? 0).toLocaleString(), color: "#006B3F" },
    { label: "Used in 30 days", value: Number(summary?.month ?? 0).toLocaleString(), color: "#FCD116" },
    { label: "Sessions sold", value: Number(summary?.sold ?? 0).toLocaleString(), color: "#111827" },
    { label: "Earned from sessions", value: money(Number(summary?.revenue ?? 0)), color: "#006B3F" },
    { label: "Vendors running low", value: lowCount.toLocaleString(), color: "#CE1126" },
  ];

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <p className="text-xs uppercase tracking-wide text-ink/50">Admin</p>
      <h1 className="mt-1 font-display text-2xl text-indigo">USSD usage</h1>
      <p className="mt-1 text-sm text-ink/60">
        Charging is{" "}
        <b className={billing ? "text-green-700" : "text-amber-700"}>{billing ? "ON" : "OFF"}</b>. Sessions are
        only used, and reminders only sent, while charging is on.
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

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div
            key={t.label}
            className="rounded-2xl bg-white p-4 shadow-sm"
            style={{ borderTop: "4px solid " + t.color }}
          >
            <p className="text-xs text-ink/60">{t.label}</p>
            <p className="mt-1 font-display text-xl text-ink">{t.value}</p>
          </div>
        ))}
      </div>

      <section className={card + " mt-6"}>
        <h2 className="font-display text-lg text-indigo">Low-sessions reminder</h2>
        <p className="mt-1 text-xs text-ink/50">
          When a vendor drops to the threshold or below, they get one SMS on their registration number. The next
          one only goes out after they buy sessions again. Placeholders: {"{{balance}}"}, {"{{vendor_id}}"},{" "}
          {"{{ussd_code}}"}.
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={alertOn} onChange={(e) => setAlertOn(e.target.checked)} />
          Send reminders automatically
        </label>
        <label className="mt-3 block text-xs text-ink/50">
          Remind when sessions are at or below
          <input
            className={input + " mt-1"}
            inputMode="numeric"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </label>
        <label className="mt-3 block text-xs text-ink/50">
          Message
          <textarea
            className={input + " mt-1 min-h-[100px]"}
            value={alertMsg}
            onChange={(e) => setAlertMsg(e.target.value)}
          />
        </label>
        <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-xs">{preview}</p>
        <p className="mt-1 text-xs text-ink/50">
          About {preview.length} characters.{" "}
          {preview.length > 160 || !plain
            ? "Longer than 160 characters or has special symbols, so it goes through the backup provider."
            : "Short and plain, so it goes through Moolre."}
        </p>
        <button className={button + " mt-3"} onClick={saveAlerts} disabled={busy !== ""}>
          {busy === "alerts" ? "Saving..." : "Save reminder settings"}
        </button>
      </section>

      <section className={card + " mt-6"}>
        <h2 className="font-display text-lg text-indigo">Vendor performance</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {PERIODS.map((p) => (
            <button
              key={p[0]}
              onClick={() => setDays(p[0])}
              className={
                days === p[0]
                  ? "rounded-full bg-indigo px-3 py-1.5 text-xs font-bold text-white"
                  : "rounded-full border border-line bg-white px-3 py-1.5 text-xs"
              }
            >
              {p[1]}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            ["used", "Most used"],
            ["low", "Lowest remaining"],
            ["spent", "Top buyers"],
          ].map((s) => (
            <button
              key={s[0]}
              onClick={() => setSort(s[0])}
              className={
                sort === s[0]
                  ? "rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-indigo"
                  : "rounded-full border border-line bg-white px-3 py-1.5 text-xs"
              }
            >
              {s[1]}
            </button>
          ))}
        </div>
        <input
          className={input + " mt-3"}
          placeholder="Search name, vendor ID or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="mt-3 space-y-3">
          {shown.map((r, i) => {
            const st = status(r.balance, limit);
            return (
              <div key={r.vendor} className="rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">
                      {i + 1}. {r.name || "No name"}
                    </div>
                    <div className="text-xs text-ink/50">
                      Vendor ID {r.vendorCode || "-"} &middot; {r.phone || "No phone"}
                    </div>
                  </div>
                  <span className={"shrink-0 rounded-full px-3 py-1 text-xs font-semibold " + st.cls}>
                    {st.text}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-paper p-2">
                    <div className="text-[11px] text-ink/50">Used</div>
                    <div className="font-display text-lg">{r.usedPeriod.toLocaleString()}</div>
                  </div>
                  <div className="rounded-lg bg-paper p-2">
                    <div className="text-[11px] text-ink/50">Remaining</div>
                    <div className="font-display text-lg">{r.balance.toLocaleString()}</div>
                  </div>
                  <div className="rounded-lg bg-paper p-2">
                    <div className="text-[11px] text-ink/50">Bought</div>
                    <div className="font-display text-lg">{r.bought.toLocaleString()}</div>
                  </div>
                </div>
                <div className="mt-2 text-xs text-ink/60">
                  Spent {money(r.spent)} in {r.purchases} purchase(s) &middot; Last bought {when(r.lastPurchase)}{" "}
                  &middot; Last used {when(r.lastUsed)}
                </div>
                <div className="mt-1 text-xs text-ink/60">
                  Last reminder:{" "}
                  {r.alertedAt
                    ? when(r.alertedAt) + (r.alertSent === false ? " (not delivered)" : "")
                    : "none"}
                </div>
                <button
                  className="mt-2 rounded-full border border-indigo px-4 py-1.5 text-xs font-semibold text-indigo disabled:opacity-50"
                  onClick={() => remind(r)}
                  disabled={busy !== "" || !r.phone}
                >
                  {busy === r.vendor ? "Sending..." : "Remind"}
                </button>
              </div>
            );
          })}
          {shown.length === 0 && (
            <p className="py-3 text-sm text-ink/50">No vendor has bought or used USSD sessions yet.</p>
          )}
        </div>
      </section>

      <section className={card + " mt-6"}>
        <h2 className="font-display text-lg text-indigo">Recent session purchases</h2>
        <div className="mt-3 divide-y divide-line">
          {purchases.map((p, i) => (
            <div key={p.createdAt + "-" + i} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <div className="truncate font-semibold">{p.name || "No name"}</div>
                <div className="text-xs text-ink/50">
                  Vendor ID {p.vendorCode || "-"} &middot; {when(p.createdAt)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold">{p.sessions.toLocaleString()} sessions</div>
                <div className="text-xs text-ink/50">{p.amount === null ? "-" : money(p.amount)}</div>
              </div>
            </div>
          ))}
          {purchases.length === 0 && <p className="py-3 text-sm text-ink/50">No purchases yet.</p>}
        </div>
      </section>
    </main>
  );
}

// END OF FILE
