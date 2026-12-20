"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Admin withdrawals: three statuses only (Processing, Paid, Rejected with a reason).
// Paid and Rejected are final (the database refuses later changes).
// Paid requests leave this page 24 hours after they were marked paid.
const DAY_MS = 24 * 60 * 60 * 1000;
const CEDI = "GH\u20B5";

function statusLabel(s: string): string {
  if (s === "paid") return "Paid";
  if (s === "rejected" || s === "failed") return "Rejected";
  if (s === "processing") return "Processing";
  return "New request";
}

function statusStyle(s: string): string {
  if (s === "paid") return "bg-green-700 text-white";
  if (s === "rejected" || s === "failed") return "bg-red-700 text-white";
  if (s === "processing") return "bg-blue-700 text-white";
  return "bg-amber-400 text-black";
}

function when(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older phones: copy through a hidden box
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.focus();
      t.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(t);
      return ok;
    } catch {
      return false;
    }
  }
}

function Card(props: { w: any; onSaved: () => void }) {
  const w = props.w;
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const final = w.status === "paid" || w.status === "rejected" || w.status === "failed";
  const amount = CEDI + Number(w.amount).toFixed(2);

  async function save(status: string, note: string | null) {
    setErr("");
    setBusy(true);
    const supabase: any = createClient();
    const { error } = await supabase.rpc("admin_update_withdrawal", { p_id: w.id, p_status: status, p_admin_note: note });
    setBusy(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setRejecting(false);
    setReason("");
    props.onSaved();
  }

  async function markPaid() {
    if (!window.confirm("Mark " + amount + " to " + w.momo_number + " as PAID?\n\nOnly do this after the money is sent. It can't be changed afterwards.")) return;
    await save("paid", null);
  }

  async function reject() {
    if (!reason.trim()) {
      setErr("Type the reason for rejecting. The vendor will see it.");
      return;
    }
    if (!window.confirm("Reject " + amount + "? The money goes back to the vendor's wallet. This can't be changed afterwards.")) return;
    await save("rejected", reason.trim());
  }

  async function copy() {
    const ok = await copyText(String(w.momo_number || "").trim());
    setCopied(ok);
    if (!ok) setErr("Could not copy. Press and hold the number to copy it.");
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="rounded-2xl border-2 border-ink/15 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-black leading-tight text-black">
            {w.profiles?.full_name || "Vendor"} <span className="text-base font-bold text-black/60">(ID {w.profiles?.vendor_id})</span>
          </p>
          <p className="mt-0.5 text-sm font-semibold text-black/70">
            {when(w.created_at)}
            {w.wallet_type === "team" ? " \u00B7 Team wallet" : ""}
          </p>
        </div>
        <span className={"shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold " + statusStyle(w.status)}>
          {statusLabel(w.status)}
        </span>
      </div>

      <p className="mt-3 text-3xl font-black text-black">{amount}</p>

      <div className="mt-3 rounded-xl bg-black/[0.04] p-3">
        <p className="text-sm font-bold uppercase tracking-wide text-black/60">{w.momo_network} Mobile Money</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <span className="select-all text-2xl font-black tracking-wider text-black">{w.momo_number}</span>
          <button
            onClick={() => void copy()}
            className={
              "rounded-full px-4 py-2 text-base font-extrabold " +
              (copied ? "bg-green-700 text-white" : "bg-black text-white active:scale-95")
            }
          >
            {copied ? "Copied \u2713" : "Copy number"}
          </button>
        </div>
        {w.account_name ? <p className="mt-1 text-base font-bold text-black">Name: {w.account_name}</p> : null}
      </div>

      {final ? (
        <p className="mt-3 text-base font-semibold text-black/80">
          {w.status === "paid" ? "Marked paid " + when(w.reviewed_at || w.created_at) + "." : "Rejected. Money returned to the vendor's wallet."}
          {w.admin_note ? <span className="block font-bold text-black">Reason: {w.admin_note}</span> : null}
        </p>
      ) : (
        <div className="mt-4">
          <p className="text-sm font-extrabold uppercase tracking-wide text-black/60">Set status</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button
              disabled={busy || w.status === "processing"}
              onClick={() => void save("processing", null)}
              className={
                "rounded-xl py-3 text-base font-extrabold " +
                (w.status === "processing" ? "bg-blue-700 text-white" : "border-2 border-blue-700 bg-white text-blue-800")
              }
            >
              Processing
            </button>
            <button
              disabled={busy}
              onClick={() => void markPaid()}
              className="rounded-xl border-2 border-green-700 bg-white py-3 text-base font-extrabold text-green-800 disabled:opacity-60"
            >
              Paid
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setErr("");
                setRejecting(!rejecting);
              }}
              className={
                "rounded-xl py-3 text-base font-extrabold " +
                (rejecting ? "bg-red-700 text-white" : "border-2 border-red-700 bg-white text-red-800")
              }
            >
              Rejected
            </button>
          </div>
          {rejecting && (
            <div className="mt-3 space-y-2">
              <textarea
                value={reason}
                onChange={(e: any) => setReason(e.target.value)}
                rows={2}
                placeholder="Reason (the vendor will see this), e.g. Wrong MoMo number"
                className="w-full rounded-xl border-2 border-black/30 p-3 text-base text-black outline-none focus:border-red-700"
              />
              <button
                disabled={busy}
                onClick={() => void reject()}
                className="w-full rounded-xl bg-red-700 py-3 text-base font-extrabold text-white disabled:opacity-60"
              >
                {busy ? "Saving..." : "Reject and return money"}
              </button>
            </div>
          )}
        </div>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-base font-bold text-red-800">{err}</p>}
    </div>
  );
}

export default function AdminWithdrawalsPage() {
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [filter, setFilter] = useState("open");
  const [refundsWaiting, setRefundsWaiting] = useState(0);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    const supabase: any = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";
    setAllowed(isAdmin);
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    // Everything except paid requests older than 24 hours
    const since = new Date(Date.now() - DAY_MS).toISOString();
    const { data } = await supabase
      .from("withdrawal_requests")
      .select(
        "id, amount, momo_network, momo_number, account_name, status, admin_note, created_at, reviewed_at, wallet_type, profiles(full_name, vendor_id)"
      )
      .or("status.neq.paid,reviewed_at.gte." + since)
      .order("created_at", { ascending: false })
      .limit(500);
    setRows(data || []);
    setLoading(false);
    // Refunds take back vendors' shares (and cut pending withdrawals), so do them first
    try {
      const res = await fetch("/api/admin/refunds", { cache: "no-store" });
      const j: any = await res.json();
      const list: any[] = j && j.ok ? j.rows || [] : [];
      setRefundsWaiting(list.filter((x: any) => ["pending", "refunding", "sending"].includes(x.status)).length);
    } catch {
      setRefundsWaiting(0);
    }
  }

  if (loading) return <main className="mx-auto max-w-3xl px-4 py-10 text-lg font-semibold text-black">Loading...</main>;
  if (!allowed) {
    return <main className="mx-auto max-w-3xl px-4 py-10 text-lg font-semibold text-black">You do not have access to this page.</main>;
  }

  const isOpen = (w: any) => !["paid", "rejected", "failed"].includes(w.status);
  const open = rows.filter(isOpen);
  const paid = rows.filter((w: any) => w.status === "paid");
  const rejected = rows.filter((w: any) => w.status === "rejected" || w.status === "failed");
  const openTotal = open.reduce((s: number, w: any) => s + Number(w.amount || 0), 0);
  const shown = filter === "paid" ? paid : filter === "rejected" ? rejected : open;
  const tabs: [string, string, number][] = [
    ["open", "To pay", open.length],
    ["paid", "Paid (24h)", paid.length],
    ["rejected", "Rejected", rejected.length],
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-black">
      <p className="text-sm font-extrabold uppercase tracking-wide text-black/60">Admin</p>
      <h1 className="mt-1 text-3xl font-black text-black">Withdrawals</h1>
      <p className="mt-2 text-base font-semibold text-black/75">
        {open.length} waiting &middot; {CEDI}
        {openTotal.toFixed(2)} to send. Paid requests clear from here 24 hours after you mark them paid.
      </p>

      {refundsWaiting > 0 && (
        <a
          href="/dashboard/admin/refunds"
          className="mt-4 block rounded-xl border-2 border-red-700 bg-red-50 p-3 text-base font-extrabold text-red-800"
        >
          {refundsWaiting} refund(s) waiting for you. Vendors&apos; shares were already taken back and may have
          reduced these withdrawals. Tap to open Refunds.
        </a>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {tabs.map((t: any) => (
          <button
            key={t[0]}
            onClick={() => setFilter(t[0])}
            className={
              "rounded-xl py-3 text-base font-extrabold " +
              (filter === t[0] ? "bg-black text-white" : "border-2 border-black/25 bg-white text-black")
            }
          >
            {t[1]} ({t[2]})
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-4">
        {shown.length === 0 && (
          <p className="rounded-2xl border-2 border-dashed border-black/20 p-6 text-center text-lg font-bold text-black/70">
            {filter === "open" ? "No withdrawals waiting." : "Nothing here."}
          </p>
        )}
        {shown.map((w: any) => (
          <Card key={w.id} w={w} onSaved={() => void load()} />
        ))}
      </div>
    </main>
  );
}

// END OF FILE
