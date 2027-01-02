"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useManualNotice, ManualBanner, MaynTVButton } from "./manual-notice";
import UssdWidget from "./ussd-widget";
import LogoutButton from "./logout-button";
import { NavIcon, WalletChip, useWalletBalance } from "./nav-icons";
import ManagerEarnings from "./manager-earnings";
import GrowAlert from "./grow-alert";
import { OWN_PRODUCTS } from "@/lib/features";
import XmasWidget from "./xmas-widget";
import ThemePicker from "../theme-picker";

type Item = { href: string; label: string };

const HOME_ITEMS: Item[] = [
  { href: "/dashboard", label: "Home" },
  { href: "/dashboard/manual", label: "MaynTV" },
  { href: "/dashboard/games", label: "Play Dame" },
  { href: "/dashboard/account", label: "My Account" },
];

const VENDOR_ITEMS: Item[] = [
  { href: "/dashboard/store", label: "My Storefront" },
  { href: "/dashboard/products", label: "My Prices" },
  ...(OWN_PRODUCTS
    ? [
        { href: "/dashboard/my-listings", label: "Sell own product" },
        { href: "/dashboard/listing-orders", label: "Product orders" },
      ]
    : []),
  { href: "/dashboard/my-orders", label: "My Orders" },
  { href: "/dashboard/wallet", label: "My Wallet" },
  { href: "/dashboard/wallet-order", label: "Buy for Customer" },
  { href: "/dashboard/sms", label: "SMS Marketing" },
  { href: "/dashboard/ussd", label: "My USSD" },
  { href: "/dashboard/ads", label: "Ad Maker" },
  { href: "/dashboard/checker", label: "Results Checker" },
  { href: "/dashboard/affiliates", label: "My Affiliates" },
  { href: "/dashboard/sub-vendors", label: "My Sub-vendors" },
];

const ADMIN_ITEMS: Item[] = [
  { href: "/dashboard/admin/vendors", label: "Create 1st vendor" },
  { href: "/dashboard/admin/community", label: "Community link" },
  { href: "/dashboard/admin/products", label: "Manage products" },
  { href: "/dashboard/admin/categories", label: "Manage categories" },
  { href: "/dashboard/admin/order-status", label: "Order status" },
  { href: "/dashboard/admin/check-payments", label: "Check payments" },
  { href: "/dashboard/admin/payments", label: "Payment provider" },
  { href: "/dashboard/admin/justice", label: "Justice orders" },
  { href: "/dashboard/admin/audio", label: "Audio guides" },
  { href: "/dashboard/admin/muviin", label: "Instant Data & Airtime" },
  { href: "/dashboard/admin/listings", label: "Vendor listings" },
  { href: "/dashboard/admin/export", label: "Export orders" },
  { href: "/dashboard/admin/vendor-prices", label: "Set vendor prices" },
  { href: "/dashboard/admin/accounts", label: "Account review" },
  { href: "/dashboard/admin/notify", label: "Send notification" },
  { href: "/dashboard/admin/wallets", label: "Wallet top-ups" },
  { href: "/dashboard/admin/withdrawals", label: "Withdrawals" },
  { href: "/dashboard/admin/refunds", label: "Refunds" },
  { href: "/dashboard/admin/sms-prices", label: "SMS prices" },
  { href: "/dashboard/admin/sms-provider", label: "SMS provider" },
  { href: "/dashboard/admin/ussd-prices", label: "USSD prices" },
  { href: "/dashboard/admin/ussd-usage", label: "USSD usage" },
  { href: "/dashboard/admin/manual", label: "MaynTV editor" },
  { href: "/dashboard/admin/checker", label: "Results Checker" },
  { href: "/dashboard/admin/team", label: "Team prices" },
  { href: "/dashboard/admin/affiliates", label: "Affiliate prices" },
];

// Team managers have no store: only these pages
const MANAGER_ITEMS: Item[] = [
  { href: "/dashboard/team", label: "My Team" },
  { href: "/dashboard/team-prices", label: "Team prices" },
  { href: "/dashboard/downline-orders", label: "Sub-vendor sales" },
  { href: "/dashboard/wallet", label: "My Wallet" },
  { href: "/dashboard/manual", label: "MaynTV" },
  { href: "/dashboard/games", label: "Play Dame" },
  { href: "/dashboard/account", label: "My Account" },
];
const MANAGER_OK = ["/dashboard/games", "/dashboard/team", "/dashboard/team-prices", "/dashboard/downline-orders", "/dashboard/wallet", "/dashboard/manual", "/dashboard/account"];
const TEAM_ITEM: Item = { href: "/dashboard/team", label: "My Team" };
const DOWNLINE_ITEM: Item = { href: "/dashboard/downline-orders", label: "Sub-vendor sales" };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [level, setLevel] = useState<number | null>(null);
  const [teamRole, setTeamRole] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [waLink, setWaLink] = useState("");
  const [pendingTopups, setPendingTopups] = useState(0);
  const [pendingPayouts, setPendingPayouts] = useState(0);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("profiles")
        .select("full_name, role")
        .eq("id", user.id)
        .single();
      if (data) {
        setRole(data.role ?? null);
        setName(data.full_name ?? "");
      }
      // Blocked accounts are signed out straight away.
      const blk: any = await supabase.from("profiles").select("blocked").eq("id", user.id).maybeSingle();
      if (blk && blk.data && blk.data.blocked === true) {
        await supabase.auth.signOut();
        window.location.href = "/login?blocked=1";
        return;
      }
      const { data: lvl } = await supabase.rpc("my_vendor_level");
      setLevel(typeof lvl === "number" ? lvl : null);
      const tr: any = await supabase.rpc("team_my_role");
      setTeamRole(tr && typeof tr.data === "string" ? tr.data : null);
      const { data: wl } = await supabase.rpc("get_community_link");
      setWaLink(typeof wl === "string" ? wl : "");
      setReady(true);
    })();
  }, []);

  const isAdmin = role === "admin" || role === "super_admin";
  // Affiliates are only for 1st-level vendors (and admins).
  // Hidden by default until we know the level, so 2nd-level vendors never see it.
  const hideAffiliates = !isAdmin && level !== 1;
  const isManager = !isAdmin && teamRole === "manager";

  // Admin alerts: checked now, every 20 seconds, and when the tab is opened again.
  useEffect(() => {
    if (!isAdmin) return;
    const supabase: any = createClient();
    let stop = false;
    async function check() {
      // Manual top-ups older than 20 minutes expire before counting
      await supabase.rpc("msp_expire_topups");
      const t = await supabase
        .from("topup_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      const p = await supabase
        .from("listing_orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["accepted", "cancelled"]);
      if (stop) return;
      setPendingTopups(typeof t.count === "number" ? t.count : 0);
      setPendingPayouts(typeof p.count === "number" ? p.count : 0);
    }
    void check();
    const timer = setInterval(check, 20000);
    const onVis = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [isAdmin, pathname]);

  useEffect(() => {
    if (ready && hideAffiliates && pathname.startsWith("/dashboard/affiliates")) {
      router.replace("/dashboard");
    }
  }, [ready, hideAffiliates, pathname, router]);

  // Team managers have no store, so store pages send them to My Team
  useEffect(() => {
    if (!ready || !isManager) return;
    const ok = MANAGER_OK.some((h) => pathname === h || pathname.startsWith(h + "/"));
    if (!ok) router.replace("/dashboard/team");
  }, [ready, isManager, pathname, router]);

  function isActive(href: string) {
    return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
  }

  function badgeFor(href: string): number {
    if (href === "/dashboard/admin/wallets") return pendingTopups;
    if (href === "/dashboard/admin/listings") return pendingPayouts;
    return 0;
  }

  const notice = useManualNotice(ready, pathname);
  // Dame pages and the wallet checkout: no floating buttons over the content
  const gameScreen = pathname.startsWith("/dashboard/games") || pathname.startsWith("/dashboard/wallet-order/checkout");
  const manualNew = notice.item;
  // Money for selling (purchase wallet), shown at the top
  const walletBal = useWalletBalance(ready && !isManager, pathname);

  function renderItems(list: Item[]) {
    return list.map((it) => {
      const n = isAdmin ? badgeFor(it.href) : 0;
      return (
        <Link
          key={it.href}
          href={it.href}
          className={`msp-nav flex items-center justify-between rounded-xl px-3 py-2 text-sm ${
            isActive(it.href) ? "msp-nav-active font-bold text-white" : "font-semibold text-ink hover:bg-paper"
          }`}
        >
          <span className="flex min-w-0 items-center">
            <NavIcon href={it.href} active={isActive(it.href)} />
            <span className="truncate">{it.label}</span>
          </span>
          {it.href === "/dashboard/manual" && manualNew && (
            <span className="ml-2 animate-pulse rounded-full bg-gold px-2 py-0.5 text-[10px] font-black uppercase text-white">
              New
            </span>
          )}
          {n > 0 && (
            <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{n}</span>
          )}
        </Link>
      );
    });
  }

  return (
    <div className="min-h-screen">
      <header className="msp-chrome sticky top-0 z-30 flex items-center gap-3 px-4 py-3 text-white shadow-lg md:hidden">
        <button
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="relative rounded-lg bg-white/15 px-3 py-2 text-lg leading-none"
        >
          &#9776;
          {manualNew && <span className="absolute -right-1 -top-1 h-3 w-3 animate-pulse rounded-full bg-gold ring-2 ring-white" />}
        </button>
        <span className="msp-badge">M</span>
        <span className="min-w-0 truncate text-base font-extrabold tracking-tight">Mayn Sales Point</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <WalletChip balance={walletBal} />
          {isAdmin && pendingTopups + pendingPayouts > 0 && (
            <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold">{pendingTopups + pendingPayouts}</span>
          )}
        </div>
      </header>

      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col overflow-y-auto border-r border-line bg-white shadow-xl transition-transform duration-200 md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="msp-chrome flex items-center justify-between px-5 py-6 text-white">
          <div className="flex min-w-0 items-center gap-3">
            <span className="msp-badge">M</span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-red-200">Mayn Sales Point</div>
              <div className="mt-0.5 truncate text-lg font-extrabold">{name || "Welcome"}</div>
              <WalletChip balance={walletBal} big />
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close menu"
            className="rounded-lg bg-white/15 px-3 py-1.5 text-lg leading-none md:hidden"
          >
            &#10005;
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {isManager ? (
            <>
              <div className="msp-section px-4 pb-1 pt-2">Team manager</div>
              {renderItems(MANAGER_ITEMS)}
            </>
          ) : (
            <>
              {renderItems(HOME_ITEMS)}
              {teamRole && renderItems([TEAM_ITEM])}
              {!isAdmin && level === 1 && renderItems([DOWNLINE_ITEM])}

              <div className="msp-section px-4 pb-1 pt-4">
                Vendor tools
              </div>
              {renderItems(
                hideAffiliates
                  ? VENDOR_ITEMS.filter(
                      (it) => it.href !== "/dashboard/affiliates" && it.href !== "/dashboard/sub-vendors"
                    )
                  : VENDOR_ITEMS
              )}
            </>
          )}

          {isAdmin && (
            <>
              <div className="msp-section px-4 pb-1 pt-4">
                Admin tools
              </div>
              {renderItems(ADMIN_ITEMS)}
            </>
          )}
        </nav>

        <div className="border-t border-line px-5 py-4">
          <ThemePicker />
        </div>
        <div className="border-t border-line px-5 py-4">
          <LogoutButton />
        </div>
      </aside>

      <div className="md:pl-72">
        {isAdmin && pendingTopups > 0 && !pathname.startsWith("/dashboard/admin/wallets") && (
          <Link
            href="/dashboard/admin/wallets"
            className="block bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-900"
          >
            {pendingTopups} wallet top-up{pendingTopups === 1 ? "" : "s"} waiting for you. Tap to check and credit.
          </Link>
        )}
        {isAdmin && pendingPayouts > 0 && !pathname.startsWith("/dashboard/admin/listings") && (
          <Link
            href="/dashboard/admin/listings"
            className="block bg-blue-100 px-4 py-3 text-sm font-semibold text-blue-900"
          >
            {pendingPayouts} vendor payout{pendingPayouts === 1 ? "" : "s"} or refund{pendingPayouts === 1 ? "" : "s"} to
            settle. Tap to open.
          </Link>
        )}
        <ManualBanner notice={notice} />
        {!gameScreen && <MaynTVButton notice={notice} pathname={pathname} />}
        <UssdWidget hidden={!ready || isManager || gameScreen} pathname={pathname} />
        <ManagerEarnings hidden={!ready || !isManager || gameScreen} />
        <GrowAlert hidden={!ready || gameScreen || (teamRole !== "seller" && teamRole !== "affiliate")} pathname={pathname} />
        <XmasWidget hidden={!ready || gameScreen} />
        <div key={pathname} className="msp-page">
          {children}
        </div>
      </div>

      {waLink && !gameScreen && (
        <a
          href={waLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Join our WhatsApp community"
          className="fixed bottom-5 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg active:scale-95"
        >
          <svg viewBox="0 0 32 32" width="30" height="30" fill="currentColor" aria-hidden="true">
            <path d="M16.04 3C9.4 3 4.020 8.37 4.02 15c0 2.12.56 4.19 1.61 6.01L4 29l8.19-1.6A12 12 0 0 0 16.04 27C22.68 27 28 21.63 28 15S22.68 3 16.04 3zm0 21.9c-1.8 0-3.57-.48-5.11-1.4l-.37-.22-4.86.95.99-4.73-.24-.39A9.9 9.9 0 0 1 6.1 15c0-5.460 4.46-9.9 9.94-9.9 5.47 0 9.93 4.44 9.93 9.9s-4.46 9.9-9.93 9.9zm5.44-7.41c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.79-1.49-1.76-1.66-2.060-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.870.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35z" />
          </svg>
        </a>
      )}
    </div>
  );
}

// END OF FILE
