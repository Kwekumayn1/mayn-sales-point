"use client";

// Menu icons (one per page) and the wallet balance chip shown at the top.
import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Line drawings on a 24x24 grid
const P: Record<string, string> = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m7 2 5 5 5-5"/><path d="m10 11 5 3-5 3z"/>',
  dame: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h18" opacity=".4"/><circle cx="7.5" cy="7.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  store: '<path d="M3 9 4.5 4h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v9h14v-9"/><path d="M10 21v-5h4v5"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  pkgplus: '<path d="M21 9V8l-9-5-9 5v8l9 5 3-1.7"/><path d="m3 8 9 5 9-5M12 13v8"/><path d="M19 14v7M15.5 17.5h7"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6M9 18h3"/>',
  receipt: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5-2 1.5-2.5-1.5L5 21z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  wallet: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M6 6V5a2 2 0 0 1 2-2h10"/><path d="M16 11h6v5h-6a2.5 2.5 0 0 1 0-5z"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.6L21 8H6"/>',
  sms: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5A8 8 0 1 1 21 12z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
  keypad: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M9.5 7h.01M12 7h.01M14.5 7h.01M9.5 11h.01M12 11h.01M14.5 11h.01M9.5 15h.01M12 15h.01M14.5 15h.01M12 18.5h.01"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M16 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13"/>',
  cap: '<path d="M22 9 12 4 2 9l10 5 10-5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5"/><path d="M22 9v6"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.4.7 4 2.7 4 5.5"/>',
  userplus: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7"/><path d="M19 8v6M16 11h6"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  checks: '<path d="m3 6 2 2 4-4M3 14l2 2 4-4"/><path d="M13 6h8M13 14h8M13 20h8"/>',
  cardcheck: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="m14 15 2 2 4-4"/>',
  truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  topup: '<rect x="2" y="10" width="20" height="11" rx="2"/><path d="M12 2v10M8.5 8.5 12 12l3.5-3.5"/>',
  payout: '<rect x="2" y="10" width="20" height="11" rx="2"/><path d="M12 14V3M8.5 6.5 12 3l3.5 3.5"/>',
  smsprice: '<path d="M21 11a8 8 0 0 1-11.5 7.2L4 20l1.8-5A8 8 0 1 1 21 11z"/><path d="M13 7.5h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H9M11 6.5v1M11 13.5v1"/>',
  antenna: '<path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/><circle cx="12" cy="12" r="1.5"/>',
  calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>',
  bars: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
  trend: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-6"/><path d="M16 8h4v4"/>',
  tvedit: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m7 2 5 5 5-5"/><path d="m9 17 .8-2.6 4.6-4.6 1.8 1.8-4.6 4.6z"/>',
  crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><path d="M5 22h14"/>',
  percent: '<circle cx="12" cy="12" r="9"/><path d="m9 15 6-6"/><circle cx="9.5" cy="9.5" r=".8"/><circle cx="14.5" cy="14.5" r=".8"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/><circle cx="20" cy="8" r="1"/><circle cx="4" cy="16" r="1"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
};

const BY_HREF: Record<string, string> = {
  "/dashboard": "home",
  "/dashboard/manual": "tv",
  "/dashboard/games": "dame",
  "/dashboard/account": "user",
  "/dashboard/store": "store",
  "/dashboard/products": "tag",
  "/dashboard/my-listings": "pkgplus",
  "/dashboard/listing-orders": "clipboard",
  "/dashboard/my-orders": "receipt",
  "/dashboard/wallet": "wallet",
  "/dashboard/wallet-order": "cart",
  "/dashboard/sms": "sms",
  "/dashboard/ussd": "keypad",
  "/dashboard/ads": "megaphone",
  "/dashboard/checker": "cap",
  "/dashboard/affiliates": "share",
  "/dashboard/sub-vendors": "users",
  "/dashboard/team": "crown",
  "/dashboard/team-prices": "percent",
  "/dashboard/downline-orders": "trend",
  "/dashboard/admin/vendors": "userplus",
  "/dashboard/admin/community": "link",
  "/dashboard/admin/products": "box",
  "/dashboard/admin/categories": "grid",
  "/dashboard/admin/order-status": "checks",
  "/dashboard/admin/check-payments": "cardcheck",
  "/dashboard/admin/payments": "swap",
  "/dashboard/admin/justice": "truck",
  "/dashboard/admin/listings": "layers",
  "/dashboard/admin/export": "download",
  "/dashboard/admin/vendor-prices": "sliders",
  "/dashboard/admin/accounts": "shield",
  "/dashboard/admin/notify": "bell",
  "/dashboard/admin/wallets": "topup",
  "/dashboard/admin/withdrawals": "payout",
  "/dashboard/admin/sms-prices": "smsprice",
  "/dashboard/admin/sms-provider": "antenna",
  "/dashboard/admin/ussd-prices": "calc",
  "/dashboard/admin/ussd-usage": "bars",
  "/dashboard/admin/manual": "tvedit",
  "/dashboard/admin/checker": "cap",
  "/dashboard/admin/team": "percent",
  "/dashboard/admin/affiliates": "share",
  "/dashboard/grow": "userplus",
};

function Svg({ name, size }: { name: string; size: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[name] || P.dot }}
    />
  );
}

// The icon in front of a menu item. Active items get a white tile.
export function NavIcon({ href, active }: { href: string; active: boolean }) {
  return (
    <span
      className={`mr-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
        active ? "bg-white/20 text-white" : "bg-gold/10 text-gold"
      }`}
    >
      <Svg name={BY_HREF[href] || "dot"} size={18} />
    </span>
  );
}

// The money the user has for buying and selling (purchase wallet).
// Checked when the page changes, every minute, and when the app is opened again.
export function useWalletBalance(enabled: boolean, pathname: string): number | null {
  const [bal, setBal] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const supabase: any = createClient();
    let stop = false;
    async function check() {
      const { data, error } = await supabase.rpc("my_wallet_balances");
      if (stop || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setBal(Number(row.purchase) || 0);
    }
    void check();
    const t = setInterval(check, 60000);
    const onVis = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [enabled, pathname]);
  return bal;
}

export function WalletChip({ balance, big }: { balance: number | null; big?: boolean }) {
  if (balance === null) return null;
  return (
    <Link
      href="/dashboard/wallet"
      aria-label="My wallet balance"
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 font-extrabold text-white ring-1 ring-white/25 active:scale-95 ${
        big ? "mt-3 w-fit px-3 py-1.5 text-sm" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Svg name="wallet" size={big ? 17 : 15} />
      <span>GH&#8373; {balance.toFixed(2)}</span>
    </Link>
  );
}

// END OF FILE
  
th d="M19 8v6M16 11h6"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  checks: '<path d="m3 6 2 2 4-4M3 14l2 2 4-4"/><path d="M13 6h8M13 14h8M13 20h8"/>',
  cardcheck: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="m14 15 2 2 4-4"/>',
  truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  topup: '<rect x="2" y="10" width="20" height="11" rx="2"/><path d="M12 2v10M8.5 8.5 12 12l3.5-3.5"/>',
  payout: '<rect x="2" y="10" width="20" height="11" rx="2"/><path d="M12 14V3M8.5 6.5 12 3l3.5 3.5"/>',
  smsprice: '<path d="M21 11a8 8 0 0 1-11.5 7.2L4 20l1.8-5A8 8 0 1 1 21 11z"/><path d="M13 7.5h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H9M11 6.5v1M11 13.5v1"/>',
  antenna: '<path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/><circle cx="12" cy="12" r="1.5"/>',
  calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>',
  bars: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
  trend: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-6"/><path d="M16 8h4v4"/>',
  tvedit: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m7 2 5 5 5-5"/><path d="m9 17 .8-2.6 4.6-4.6 1.8 1.8-4.6 4.6z"/>',
  crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><path d="M5 22h14"/>',
  percent: '<circle cx="12" cy="12" r="9"/><path d="m9 15 6-6"/><circle cx="9.5" cy="9.5" r=".8"/><circle cx="14.5" cy="14.5" r=".8"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/><circle cx="20" cy="8" r="1"/><circle cx="4" cy="16" r="1"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
};

const BY_HREF: Record<string, string> = {
  "/dashboard": "home",
  "/dashboard/manual": "tv",
  "/dashboard/games": "dame",
  "/dashboard/account": "user",
  "/dashboard/store": "store",
  "/dashboard/products": "tag",
  "/dashboard/my-listings": "pkgplus",
  "/dashboard/listing-orders": "clipboard",
  "/dashboard/my-orders": "receipt",
  "/dashboard/wallet": "wallet",
  "/dashboard/wallet-order": "cart",
  "/dashboard/sms": "sms",
  "/dashboard/ussd": "keypad",
  "/dashboard/ads": "megaphone",
  "/dashboard/checker": "cap",
  "/dashboard/affiliates": "share",
  "/dashboard/sub-vendors": "users",
  "/dashboard/team": "crown",
  "/dashboard/team-prices": "percent",
  "/dashboard/downline-orders": "trend",
  "/dashboard/admin/vendors": "userplus",
  "/dashboard/admin/community": "link",
  "/dashboard/admin/products": "box",
  "/dashboard/admin/categories": "grid",
  "/dashboard/admin/order-status": "checks",
  "/dashboard/admin/check-payments": "cardcheck",
  "/dashboard/admin/payments": "swap",
  "/dashboard/admin/justice": "truck",
  "/dashboard/admin/listings": "layers",
  "/dashboard/admin/export": "download",
  "/dashboard/admin/vendor-prices": "sliders",
  "/dashboard/admin/accounts": "shield",
  "/dashboard/admin/notify": "bell",
  "/dashboard/admin/wallets": "topup",
  "/dashboard/admin/withdrawals": "payout",
  "/dashboard/admin/sms-prices": "smsprice",
  "/dashboard/admin/sms-provider": "antenna",
  "/dashboard/admin/ussd-prices": "calc",
  "/dashboard/admin/ussd-usage": "bars",
  "/dashboard/admin/manual": "tvedit",
  "/dashboard/admin/checker": "cap",
  "/dashboard/admin/team": "percent",
};

function Svg({ name, size }: { name: string; size: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[name] || P.dot }}
    />
  );
}

// The icon in front of a menu item. Active items get a white tile.
export function NavIcon({ href, active }: { href: string; active: boolean }) {
  return (
    <span
      className={`mr-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
        active ? "bg-white/20 text-white" : "bg-gold/10 text-gold"
      }`}
    >
      <Svg name={BY_HREF[href] || "dot"} size={18} />
    </span>
  );
}

// The money the user has for buying and selling (purchase wallet).
// Checked when the page changes, every minute, and when the app is opened again.
export function useWalletBalance(enabled: boolean, pathname: string): number | null {
  const [bal, setBal] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const supabase: any = createClient();
    let stop = false;
    async function check() {
      const { data, error } = await supabase.rpc("my_wallet_balances");
      if (stop || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setBal(Number(row.purchase) || 0);
    }
    void check();
    const t = setInterval(check, 60000);
    const onVis = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [enabled, pathname]);
  return bal;
}

export function WalletChip({ balance, big }: { balance: number | null; big?: boolean }) {
  if (balance === null) return null;
  return (
    <Link
      href="/dashboard/wallet"
      aria-label="My wallet balance"
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 font-extrabold text-white ring-1 ring-white/25 active:scale-95 ${
        big ? "mt-3 w-fit px-3 py-1.5 text-sm" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Svg name="wallet" size={big ? 17 : 15} />
      <span>GH&#8373; {balance.toFixed(2)}</span>
    </Link>
  );
}

// END OF FILE
  
