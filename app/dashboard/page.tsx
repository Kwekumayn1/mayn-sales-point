import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { OWN_PRODUCTS } from "@/lib/features";
import { createAdminClient } from "@/lib/supabase/admin";
import ProfitCard from "./profit-card";
import CopyButton from "./copy-button";
import AdminOverview from "./admin-overview";
import { NavIcon } from "./nav-icons";
import CountUp from "./count-up";

// Kente-style stripe in the colours of the Ghana flag
const KENTE =
  "linear-gradient(90deg, rgb(var(--c-gold-hi)) 0%, rgb(var(--c-gold-dark)) 50%, var(--chrome-b) 100%)";

// Tiles alternate between a soft theme tint and a soft grey
const TINTS = [
  { bg: "rgb(var(--c-gold) / 0.07)", border: "rgb(var(--c-gold) / 0.22)" },
  { bg: "#F5F5F7", border: "#DADAE0" },
];

type Action = { href: string; label: string; icon: string };

const VENDOR_ACTIONS: Action[] = [
  { href: "/dashboard/products", label: "My Prices", icon: "💰" },
  { href: "/dashboard/my-orders", label: "My Orders", icon: "📦" },
  { href: "/dashboard/store", label: "My Storefront", icon: "🏪" },
  { href: "/dashboard/wallet-order", label: "Buy for Customer", icon: "🛒" },
  { href: "/dashboard/wallet", label: "My Wallet", icon: "👛" },
  { href: "/dashboard/sms", label: "SMS Marketing", icon: "💬" },
  { href: "/dashboard/ussd", label: "My USSD", icon: "📲" },
  ...(OWN_PRODUCTS ? [{ href: "/dashboard/my-listings", label: "Sell own product", icon: "🏷️" }] : []),
];

const LEVEL1_ACTIONS: Action[] = [
  { href: "/dashboard/affiliates", label: "My Affiliates", icon: "🤝" },
  { href: "/dashboard/sub-vendors", label: "My Sub-vendors", icon: "👥" },
];

const ADMIN_ACTIONS: Action[] = [
  { href: "/dashboard/admin/products", label: "Manage products", icon: "🧰" },
  { href: "/dashboard/admin/order-status", label: "Order status", icon: "🚚" },
  { href: "/dashboard/admin/wallets", label: "Wallet top-ups", icon: "💳" },
  { href: "/dashboard/admin/withdrawals", label: "Withdrawals", icon: "🏦" },
  { href: "/dashboard/admin/accounts", label: "Account review", icon: "🔎" },
  { href: "/dashboard/admin/sms-prices", label: "SMS prices", icon: "✉️" },
  { href: "/dashboard/admin/ussd-prices", label: "USSD prices", icon: "📞" },
  { href: "/dashboard/admin/sms-provider", label: "SMS provider", icon: "📡" },
  { href: "/dashboard/admin/justice", label: "Supplier orders", icon: "🚚" },
  { href: "/dashboard/admin/audio", label: "Audio guides", icon: "🔊" },
  { href: "/dashboard/admin/payments", label: "Payment provider", icon: "🔁" },
  { href: "/dashboard/admin/team", label: "Team prices", icon: "👑" },
  { href: "/dashboard/admin/affiliates", label: "Affiliate prices", icon: "🤝" },
];

function ordinal(n: number): string {
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return n + "th";
}

function ActionGrid(props: { actions: Action[] }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
      {props.actions.map((a, i) => {
        const t = TINTS[i % TINTS.length];
        return (
          <Link
            key={a.href}
            href={a.href}
            className="msp-rise msp-lift flex flex-col items-center rounded-2xl px-2 py-4 text-center shadow-sm"
            style={{ background: t.bg, border: "1px solid " + t.border, animationDelay: 120 + i * 45 + "ms" }}
          >
            <NavIcon href={a.href} active={false} />
            <span className="mt-2 text-[12px] font-extrabold leading-tight text-ink">{a.label}</span>
          </Link>
        );
      })}
    </div>
  );
}

export default async function DashboardPage() {
  const supabase = createClient();
  const db: any = supabase;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Middleware already redirects unauthenticated visitors, but a server
  // component should never assume - check again before rendering anything.
  if (!user) {
    return null;
  }

  const { data: profile } = await db
    .from("profiles")
    .select("full_name, phone, role, vendor_id")
    .eq("id", user.id)
    .single();

  // Read every wallet row in pages, so balances stay correct even when
  // a vendor has more than 1000 transactions.
  const now = new Date();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  let profit = 0;
  let purchase = 0;
  let earnedMonth = 0;
  for (let from = 0; ; from += 1000) {
    const { data: rows } = await db
      .from("wallet_transactions")
      .select("amount, wallet_type, created_at, reason")
      .eq("vendor_id", user.id)
      .range(from, from + 999);
    const list: any[] = rows ?? [];
    for (const t of list) {
      const amt = Number(t.amount);
      if (t.wallet_type === "profit") {
        profit += amt;
        const why = String(t.reason || "");
        const thisMonth = !!t.created_at && new Date(t.created_at).getTime() >= monthStart;
        // Earnings this month: profits in, minus profits taken back by refunds
        // (released withdrawal money is not new earnings)
        if (thisMonth && amt > 0 && !why.startsWith("Withdrawal")) earnedMonth += amt;
        if (thisMonth && why.startsWith("Refund debit")) earnedMonth += amt;
      } else if (t.wallet_type === "purchase") {
        purchase += amt;
      }
    }
    if (list.length < 1000) break;
  }

  // Refund debit alerts (last 7 days): profit taken back because an order was refunded
  const { data: debitRows } = await db
    .from("wallet_transactions")
    .select("id, amount, wallet_type, reason, created_at")
    .eq("vendor_id", user.id)
    .or("reason.like.Refund debit:%,reason.like.Withdrawal reduced for%")
    .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .order("created_at", { ascending: false })
    .limit(20);
  const debits: any[] = debitRows ?? [];

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const [todayRes, paidRes, smsRes, ussdRes, levelRes, storeRes] = await Promise.all([
    db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("vendor_id", user.id)
      .gte("created_at", startOfDay.toISOString()),
    db
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("vendor_id", user.id)
      .in("status", ["paid", "processed", "delivered", "completed"]),
    db.rpc("my_sms_balance"),
    db.rpc("my_ussd_balance"),
    db.rpc("my_vendor_level"),
    db.from("storefronts").select("storefront_slug").eq("vendor_id", user.id).maybeSingle(),
  ]);

  let ordersToday = typeof todayRes.count === "number" ? todayRes.count : 0;
  let paidOrders = typeof paidRes.count === "number" ? paidRes.count : 0;
  const smsUnits = typeof smsRes.data === "number" ? smsRes.data : 0;
  const ussdSessions = typeof ussdRes.data === "number" ? ussdRes.data : 0;
  const level: number | null = typeof levelRes.data === "number" ? levelRes.data : null;
  const slug =
    storeRes.data && storeRes.data.storefront_slug
      ? String(storeRes.data.storefront_slug).trim()
      : "";

  const role = String(profile?.role ?? "");
  const isAdmin = role === "admin" || role === "super_admin";

  // Admins: order counts for the whole site (all vendors), not their own account
  if (isAdmin) {
    const all: any = createAdminClient();
    const [allToday, allPaidToday] = await Promise.all([
      all.from("orders").select("id", { count: "exact", head: true }).gte("created_at", startOfDay.toISOString()),
      all
        .from("orders")
        .select("id", { count: "exact", head: true })
        .gte("created_at", startOfDay.toISOString())
        .in("status", ["paid", "processed", "delivered", "completed"]),
    ]);
    if (typeof allToday.count === "number") ordersToday = allToday.count;
    if (typeof allPaidToday.count === "number") paidOrders = allPaidToday.count;
  }
  const roleLabel = isAdmin ? (role === "super_admin" ? "Super Admin" : "Admin") : "Vendor";

  const fullName = String(profile?.full_name ?? "").trim();
  const firstName = fullName.split(/\s+/)[0] || "there";
  const initialsSource = fullName || user.email || "M";
  const initials = initialsSource
    .split(/\s+/)
    .filter((w: string) => w.length > 0)
    .slice(0, 2)
    .map((w: string) => w.charAt(0).toUpperCase())
    .join("");

  const hour = now.getUTCHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const shortDate = now.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  const site = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
  const storePath = slug ? "/s/" + slug : "";
  const storeUrl = slug ? site + storePath : "";
  const storeShort = storeUrl.replace(/^https?:\/\//, "");

  const actions =
    isAdmin || level === 1 ? VENDOR_ACTIONS.concat(LEVEL1_ACTIONS) : VENDOR_ACTIONS;

  const stats = [
    { label: isAdmin ? "Orders today (all)" : "Orders today", value: Number(ordersToday) || 0, color: "rgb(var(--c-gold))" },
    { label: isAdmin ? "Paid today (all)" : "Paid orders", value: Number(paidOrders) || 0, color: "#0E9F6E" },
    { label: "SMS units left", value: Number(smsUnits) || 0, color: "#16161B" },
    { label: "USSD sessions left", value: Number(ussdSessions) || 0, color: "#111827" },
  ];

  return (
    <main className="mx-auto max-w-4xl px-4 py-4 sm:px-6">
      {/* Compact profile header */}
      <section
        className="msp-rise relative overflow-hidden rounded-3xl shadow-lg"
        style={{ backgroundImage: "radial-gradient(420px 160px at 0% 0%, rgb(var(--c-glow) / 0.5), rgb(var(--c-glow) / 0) 70%), linear-gradient(135deg, var(--chrome-a) 0%, var(--chrome-b) 55%, var(--chrome-c) 100%)" }}
      >
        <div className="h-1.5" style={{ backgroundImage: KENTE }} />
        <span className="msp-drift pointer-events-none absolute -right-12 -top-10 h-44 w-44 rounded-full bg-gold/20 blur-3xl" />
        <span className="msp-drift-slow pointer-events-none absolute -bottom-16 left-10 h-36 w-36 rounded-full bg-white/10 blur-3xl" />
        <div className="relative px-4 pb-4 pt-3 text-white">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold"
              style={{ background: "rgb(var(--c-gold))", color: "#FFFFFF" }}
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-xl leading-tight">
                {greeting}, {firstName}
              </h1>
              <p className="text-[11px] text-white/70">{shortDate}</p>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span className="rounded-full px-2.5 py-0.5" style={{ background: "rgb(var(--c-gold))", color: "#FFFFFF" }}>
              {roleLabel}
            </span>
            {level !== null && (
              <span className="rounded-full bg-white/20 px-2.5 py-0.5">{ordinal(level)}-level</span>
            )}
            <span className="rounded-full bg-white/20 px-2.5 py-0.5">
              Vendor ID {profile?.vendor_id ?? "not assigned yet"}
            </span>
          </div>

          <div className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs">
            <p className="truncate font-semibold">{fullName || "Name not added"}</p>
            <p className="mt-0.5 truncate text-white/80">
              {profile?.phone || "No phone"} &middot; {user.email}
            </p>
          </div>

          <div className="mt-2 flex items-center gap-2 rounded-xl bg-black/20 px-3 py-2">
            {slug ? (
              <div className="flex w-full items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-xs font-semibold">{storeShort}</p>
                <CopyButton text={storeUrl || storePath} label="Copy" />
                <a
                  href={storeUrl || storePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full px-4 py-2 text-xs font-semibold active:scale-95"
                  style={{ background: "rgb(var(--c-gold))", color: "#FFFFFF" }}
                >
                  Open
                </a>
              </div>
            ) : (
              <p className="text-xs">
                No store link yet.{" "}
                <Link href="/dashboard/store" className="font-semibold underline">
                  Set it now
                </Link>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Admin: today's business and what needs attention */}
      {isAdmin && <AdminOverview />}

      {/* Refund debit alerts */}
      {debits.length > 0 && (
        <section className="mt-6 rounded-2xl border-2 border-red-600 bg-red-50 p-4">
          <h2 className="text-base font-black text-red-800">Refund debit alert</h2>
          <p className="mt-1 text-xs font-semibold text-red-900/80">
            An order you earned from was refunded to the customer, so the profit from it was taken back.
          </p>
          <ul className="mt-2 space-y-2">
            {debits.map((d: any) => (
              <li key={d.id} className="rounded-xl bg-white p-3 text-sm text-ink">
                <span className="font-black text-red-700">
                  {Number(d.amount) < 0 ? "-" : ""}GH&#8373;{Math.abs(Number(d.amount)).toFixed(2)}
                </span>{" "}
                {d.wallet_type === "team" ? "(team wallet) " : ""}
                {String(d.reason || "")
                  .replace(/^Refund debit: /, "Taken back for ")
                  .replace(/^Withdrawal reduced for /, "Released from your pending withdrawal for ")}
                <span className="block text-[11px] text-ink/50">{new Date(d.created_at).toLocaleString("en-GB")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Wallets */}
      {isAdmin && <h2 className="mt-8 text-lg font-black text-ink">Your own wallet</h2>}
      <ProfitCard profit={profit} purchase={purchase} earnedMonth={earnedMonth} />

      {/* Stats */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s, i) => (
          <div
            key={s.label}
            className="msp-rise msp-lift relative overflow-hidden rounded-2xl bg-white p-4 shadow-sm ring-1 ring-line"
            style={{ animationDelay: 80 + i * 70 + "ms" }}
          >
            <span className="msp-grow absolute left-0 top-0 h-full w-1.5" style={{ background: s.color, animationDelay: 200 + i * 70 + "ms" }} />
            <p className="pl-1 text-[11px] font-bold uppercase tracking-wide text-ink/55">{s.label}</p>
            <p className="mt-1 pl-1 text-2xl font-black text-ink">
              <CountUp value={s.value} />
            </p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <h2 className="mt-8 text-lg font-black text-ink">Quick actions</h2>
      <ActionGrid actions={actions} />

      {isAdmin && (
        <div>
          <h2 className="mt-8 text-lg font-black text-ink">Admin shortcuts</h2>
          <ActionGrid actions={ADMIN_ACTIONS} />
        </div>
      )}

      <div className="mt-8 rounded-2xl border border-dashed border-line p-4 text-center text-xs text-ink/60">
        Open the menu (the three lines at the top left) to reach every tool.
      </div>
    </main>
  );
}

// END OF FILE
