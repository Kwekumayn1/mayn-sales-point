// Admin overview on the dashboard home: today's business at a glance, and
// what needs your attention, each card linking to the page that handles it.
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import CountUp from "./count-up";
import { moolreSmsBalance } from "@/lib/sms/moolre-balance";

const CED = "GH\u20B5";
const PAID = ["paid", "processed", "delivered", "completed"];
const SMS_LOW = 200; // the SMS credit card turns red below this
const WAITING_OUT = ["requested", "under_review", "approved", "processing"];

async function sumOrders(db: any, sinceIso: string): Promise<{ n: number; total: number }> {
  let n = 0;
  let total = 0;
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await db
      .from("orders")
      .select("unit_price")
      .in("status", PAID)
      .gte("created_at", sinceIso)
      .range(from, from + 999);
    const rows: any[] = data ?? [];
    for (const r of rows) total += Number(r.unit_price || 0);
    n += rows.length;
    if (rows.length < 1000) break;
  }
  return { n, total };
}

export default async function AdminOverview() {
  const db: any = createAdminClient();
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  // Manual top-ups older than 20 minutes expire before counting
  await db.rpc("msp_expire_topups");

  const [today, month, topups, outs, review, unsent, vendors, newToday, tv, sms] = await Promise.all([
    sumOrders(db, dayStart),
    sumOrders(db, monthStart),
    db.from("topup_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("withdrawal_requests").select("amount").in("status", WAITING_OUT).limit(1000),
    db.from("orders").select("id", { count: "exact", head: true }).in("supplier_status", ["review", "failed"]),
    db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "paid")
      .is("supplier_status", null)
      .gte("created_at", new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString()),
    db.from("profiles").select("id", { count: "exact", head: true }).not("role", "in", "(admin,super_admin)"),
    db
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .not("role", "in", "(admin,super_admin)")
      .gte("created_at", dayStart),
    db.rpc("manual_view_stats"),
    moolreSmsBalance(),
  ]);
  const smsLow = sms.ok && (sms.balance as number) < SMS_LOW;
  const tvRows: any[] = (tv && tv.data) || [];
  const tvViews = tvRows.reduce((a, r) => a + Number(r.views || 0), 0);
  const tvToday = tvRows.reduce((a, r) => a + Number(r.today || 0), 0);

  const outList: any[] = outs.data ?? [];
  const outTotal = outList.reduce((a, r) => a + Number(r.amount || 0), 0);
  const num = (r: any) => (typeof r.count === "number" ? r.count : 0);

  const big = [
    { label: "Sales today", value: today.total, sub: today.n + " paid orders", href: "/dashboard/admin/order-status" },
    { label: "Sales this month", value: month.total, sub: month.n + " paid orders", href: "/dashboard/admin/order-status" },
  ];

  const attention = [
    {
      label: "Moolre SMS credit",
      value: sms.ok ? Number(sms.balance).toLocaleString("en-GB") : "Not available",
      href: "/dashboard/admin/sms-provider",
      hot: smsLow || !sms.ok,
      sub: !sms.ok ? sms.note : smsLow ? "Running low - top up on Moolre" : "Live from Moolre",
    },
    { label: "Top-ups to confirm", value: String(num(topups)), href: "/dashboard/admin/wallets", hot: num(topups) > 0 },
    {
      label: "Withdrawals to pay",
      value: outList.length + (outList.length ? " | " + CED + " " + outTotal.toFixed(2) : ""),
      href: "/dashboard/admin/withdrawals",
      hot: outList.length > 0,
    },
    { label: "Supplier orders to check", value: String(num(review)), href: "/dashboard/admin/justice", hot: num(review) > 0 },
    { label: "Paid, not sent yet", value: String(num(unsent)), href: "/dashboard/admin/justice", hot: num(unsent) > 0 },
    { label: "Accounts", value: String(num(vendors)), href: "/dashboard/admin/accounts", hot: false, sub: "+" + num(newToday) + " today" },
    { label: "MaynTV views", value: String(tvViews), href: "/dashboard/admin/manual", hot: false, sub: "+" + tvToday + " today" },
  ];

  return (
    <section className="mt-6">
      <h2 className="text-lg font-black text-ink">Business today</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {big.map((b, i) => (
          <div key={b.label} className="msp-rise" style={{ animationDelay: i * 90 + "ms" }}>
            <Link
              href={b.href}
              className={
                "msp-lift relative block h-full overflow-hidden rounded-3xl p-5 shadow-lg " +
                (i === 0 ? "msp-chrome text-white" : "bg-white text-ink ring-1 ring-line")
              }
            >
              {i === 0 && (
                <span className="msp-drift pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-gold/25 blur-2xl" />
              )}
              <p
                className={
                  "relative text-[11px] font-bold uppercase tracking-[0.16em] " + (i === 0 ? "text-red-200" : "text-gold")
                }
              >
                {b.label}
              </p>
              <p className="relative mt-1 text-3xl font-black">
                <CountUp value={b.value} decimals={2} prefix={CED + " "} />
              </p>
              <p className={"relative mt-1 text-xs " + (i === 0 ? "text-white/70" : "text-ink/60")}>{b.sub}</p>
            </Link>
          </div>
        ))}
      </div>

      <h2 className="mt-6 text-lg font-black text-ink">Needs your attention</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {attention.map((a, i) => (
          <Link
            key={a.label}
            href={a.href}
            className={
              "msp-rise msp-lift rounded-2xl p-4 shadow-sm " +
              (a.hot ? "bg-red-50 ring-2 ring-gold" : "bg-white ring-1 ring-line")
            }
            style={{ animationDelay: 180 + i * 60 + "ms" }}
          >
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink/60">
              {a.hot && <span className="msp-breathe inline-block h-1.5 w-1.5 rounded-full bg-gold" />}
              {a.label}
            </p>
            <p className={"mt-1 text-xl font-black " + (a.hot ? "text-gold" : "text-ink")}>{a.value}</p>
            {a.sub && <p className="text-[11px] text-ink/50">{a.sub}</p>}
            {a.hot && <p className="mt-1 text-[11px] font-bold text-gold">Tap to open {"\u2192"}</p>}
          </Link>
        ))}
      </div>
    </section>
  );
}

// END OF FILE
    
