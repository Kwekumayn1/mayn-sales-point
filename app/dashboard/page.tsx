import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import ProfitCard from "./profit-card";
import CopyButton from "./copy-button";

// Kente-style stripe in the colours of the Ghana flag
const KENTE =
  "repeating-linear-gradient(90deg, #CE1126 0 16px, #FCD116 16px 32px, #006B3F 32px 48px, #111827 48px 64px)";

const TINTS = [
  { bg: "#FFF4CC", border: "#F0D24F" },
  { bg: "#E6F4EA", border: "#9AD1AE" },
  { bg: "#FDE8E8", border: "#F1A5A5" },
  { bg: "#F1ECE1", border: "#D3C6A6" },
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
  { href: "/dashboard/my-listings", label: "Sell own product", icon: "🏷️" },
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
];

function ordinal(n: number): string {
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return n + "th";
}

function ActionGrid(props: { actions: Action[] }) {
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {props.actions.map((a, i) => {
        const t = TINTS[i % TINTS.length];
        return (
          <Link
            key={a.href}
            href={a.href}
            className="flex flex-col items-center rounded-2xl p-4 text-center shadow-sm active:scale-95"
            style={{ background: t.bg, border: "1px solid " + t.border }}
          >
            <span className="text-2xl">{a.icon}</span>
            <span className="mt-2 text-sm font-semibold text-ink">{a.label}</span>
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
      .select("amount, wallet_type, created_at")
      .eq("vendor_id", user.id)
      .range(from, from + 999);
    const list: any[] = rows ?? [];
    for (const t of list) {
      const amt = Number(t.amount);
      if (t.wallet_type === "profit") {
        profit += amt;
        if (amt > 0 && t.created_at && new Date(t.created_at).getTime() >= monthStart) {
          earnedMonth += amt;
        }
      } else if (t.wallet_type === "purchase") {
        purchase += amt;
      }
    }
    if (list.length < 1000) break;
  }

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

  const ordersToday = typeof todayRes.count === "number" ? todayRes.count : 0;
  const paidOrders = typeof paidRes.count === "number" ? paidRes.count : 0;
  const smsUnits = typeof smsRes.data === "number" ? smsRes.data : 0;
  const ussdSessions = typeof ussdRes.data === "number" ? ussdRes.data : 0;
  const level: number | null = typeof levelRes.data === "number" ? levelRes.data : null;
  const slug =
    storeRes.data && storeRes.data.storefront_slug
      ? String(storeRes.data.storefront_slug).trim()
      : "";

  const role = String(profile?.role ?? "");
  const isAdmin = role === "admin" || role === "super_admin";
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
  const dateText = now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const site = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
  const storePath = slug ? "/s/" + slug : "";
  const storeUrl = slug ? site + storePath : "";

  const actions =
    isAdmin || level === 1 ? VENDOR_ACTIONS.concat(LEVEL1_ACTIONS) : VENDOR_ACTIONS;

  const stats = [
    { label: "Orders today", value: ordersToday.toLocaleString(), color: "#CE1126" },
    { label: "Paid orders", value: paidOrders.toLocaleString(), color: "#006B3F" },
    { label: "SMS units left", value: smsUnits.toLocaleString(), color: "#FCD116" },
    { label: "USSD sessions left", value: ussdSessions.toLocaleString(), color: "#111827" },
  ];

  const detailBox = "rounded-xl bg-white/10 p-3";

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      {/* Profile header */}
      <section
        className="overflow-hidden rounded-3xl shadow-lg"
        style={{ backgroundImage: "linear-gradient(135deg, #075E54 0%, #0B7A6B 55%, #128C7E 100%)" }}
      >
        <div className="h-1.5" style={{ backgroundImage: KENTE }} />
        <div className="p-5 text-white">
          <div className="flex items-center gap-4">
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-xl font-bold"
              style={{ background: "#FCD116", color: "#064E3B" }}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs text-white/70">{greeting}</p>
              <h1 className="truncate font-display text-2xl">{firstName}</h1>
              <p className="text-xs text-white/70">{dateText}</p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full px-3 py-1" style={{ background: "#FCD116", color: "#064E3B" }}>
              {roleLabel}
            </span>
            {level !== null && (
              <span className="rounded-full bg-white/20 px-3 py-1">{ordinal(level)}-level vendor</span>
            )}
            <span className="rounded-full bg-white/20 px-3 py-1">
              Vendor ID {profile?.vendor_id ?? "not assigned yet"}
            </span>
          </div>

          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className={detailBox}>
              <p className="text-xs text-white/60">Full name</p>
              <p className="mt-0.5 truncate font-semibold">{fullName || "Not added"}</p>
            </div>
            <div className={detailBox}>
              <p className="text-xs text-white/60">Phone</p>
              <p className="mt-0.5 font-semibold">{profile?.phone || "Not added"}</p>
            </div>
            <div className={detailBox + " sm:col-span-2"}>
              <p className="text-xs text-white/60">Email</p>
              <p className="mt-0.5 truncate font-semibold">{user.email}</p>
            </div>
          </div>

          <div className="mt-4 rounded-2xl bg-black/20 p-3">
            <p className="text-xs text-white/60">Your store link</p>
            {slug ? (
              <div>
                <p className="mt-0.5 break-all text-sm font-semibold">{storeUrl}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <CopyButton text={storeUrl || storePath} />
                  <a
                    href={storeUrl || storePath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full px-4 py-2 text-xs font-semibold active:scale-95"
                    style={{ background: "#FCD116", color: "#064E3B" }}
                  >
                    Open store
                  </a>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-sm">
                You have not set a store link yet.{" "}
                <Link href="/dashboard/store" className="font-semibold underline">
                  Set it now
                </Link>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Wallets */}
      <ProfitCard profit={profit} purchase={purchase} earnedMonth={earnedMonth} />

      {/* Stats */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-2xl bg-white p-4 shadow-sm"
            style={{ borderTop: "4px solid " + s.color }}
          >
            <p className="text-xs text-ink/60">{s.label}</p>
            <p className="mt-1 font-display text-2xl text-ink">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <h2 className="mt-8 font-display text-lg text-indigo">Quick actions</h2>
      <ActionGrid actions={actions} />

      {isAdmin && (
        <div>
          <h2 className="mt-8 font-display text-lg text-indigo">Admin shortcuts</h2>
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
