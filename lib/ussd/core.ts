import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSms as sendSmsViaProviders } from "@/lib/sms/provider";

export const PAGE_SIZE = 5;
export const MAX_ORDERS_PER_HOUR = 5;

export type Item = {
  kind: "variant" | "product" | "airtime";
  id: string;
  label: string;
  price: number;
  field: string;
  group?: string; // Instant Data package type: Normal, Video, Social, Midnight...
};
export type Step = { message: string; end: boolean; state: string; data: any };

// Uzo: 2 = continuing response, 17 = final response
// MTN's USSD gateway refuses to show a screen that contains certain words
// (the customer sees "Data Service Not Whitelisted"). Every screen passes
// through here last, so no word can slip through from code, admin labels,
// product names or vendor names. Words that already work stay as they are:
// "dataa", "MTNn", "Yell(MTNn)", "Talktime".
export function ussdSafe(text: string): string {
  return String(text || "")
    .replace(/\bmtn\b/gi, "MTNn")
    .replace(/\bdata\b/gi, "dataa")
    .replace(/\bbundles?\b/gi, "pack")
    .replace(/\bairtime\b/gi, "Talktime")
    .replace(/\btop[\s-]?up\b/gi, "load")
    .replace(/\brecharge\b/gi, "load")
    .replace(/\binternet\b/gi, "net");
}

export function reply(message: string, end: boolean) {
  return NextResponse.json({
    message: ussdSafe(message).slice(0, 182),
    ussdServiceOp: end ? 17 : 2,
  });
}

export function keyOk(given: string | null): boolean {
  const secret = process.env.USSD_SECRET || "";
  if (!secret || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function getAdmin(): any {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

// 233XXXXXXXXX, or "" when not a valid Ghana number
export function normalizePhone(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length === 12) return d;
  if (d.charAt(0) === "0" && d.length === 10) return "233" + d.slice(1);
  if (d.length === 9) return "233" + d;
  return "";
}

// 0XXXXXXXXX, or null
export function localPhone(raw: string): string | null {
  const n = normalizePhone(raw);
  return n ? "0" + n.slice(3) : null;
}

export function siteShort(): string {
  const raw = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "";
  return raw.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

// The vendor's extension from the dialled code, e.g. *426*116# gives 116
export function extractExtension(body: any): string {
  const candidates = [String(body?.ussdString ?? ""), String(body?.code ?? "")];
  for (const c of candidates) {
    const m = c.trim().match(/^\*\d+\*(\d{1,8})#?$/);
    if (m) return m[1];
  }
  return "";
}

export async function lookupVendor(
  admin: any,
  code: string
): Promise<{ id: string; name: string } | null> {
  const digits = String(code || "").trim();
  if (!/^[0-9]{1,8}$/.test(digits)) return null;
  const { data: p } = await admin
    .from("profiles")
    .select("id, full_name, blocked")
    .eq("vendor_id", digits)
    .maybeSingle();
  if (!p || p.blocked === true) return null;
  // Only plain characters every phone can show on a USSD screen
  const name = String(p.full_name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 &.'-]/g, "")
    // MTN's gateway rejects screens with certain words ("Data Service Not Whitelisted").
    // Drop "data" and "bundle", and say "Talktime" for "airtime", on USSD only
    // (the name is unchanged everywhere else).
    .replace(/\bbundles?\b/gi, "")
    .replace(/\bdata\b/gi, "")
    .replace(/\bairtime\b/gi, "Talktime")
    .replace(/\bmtn\b/gi, "MTNn")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24)
    .trim();
  return { id: String(p.id), name: name || "Mayn Sales Point" };
}

export async function getCategories(
  admin: any
): Promise<{ id: string; label: string }[]> {
  const { data } = await admin
    .from("product_categories")
    .select("id, ussd_label, ussd_sort")
    .not("ussd_label", "is", null)
    .order("ussd_sort", { ascending: true });
  return ((data ?? []) as any[])
    .filter((c) => c.ussd_label && String(c.ussd_label).trim() !== "")
    .map((c) => ({ id: String(c.id), label: String(c.ussd_label).trim() }));
}

// Muviin package type as customers read it ("Data" is shown as "Normal")
function niceType(t: any): string {
  const s = String(t || "").trim();
  if (!s || /^(data|regular|normal)$/i.test(s)) return "Normal";
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}
const GROUP_ORDER = ["Normal", "Video", "Social", "Midnight"];

function isPhoneField(f: any): boolean {
  const label = String(f.label || "");
  if (/card/i.test(label)) return false;
  return (
    f.field_type === "tel" ||
    /(number|phone|tel|beneficiary|mobile|contact|recipient)/i.test(label)
  );
}

// Everything this vendor sells in one network category, cheapest first
async function getItems(
  admin: any,
  vendorId: string,
  categoryId: string
): Promise<Item[]> {
  const { data: prods } = await admin
    .from("products")
    .select("id, name")
    .eq("category_id", categoryId)
    .eq("is_active", true);
  const products: any[] = prods ?? [];
  if (products.length === 0) return [];
  const pids = products.map((p) => p.id);

  // Only products that ask for exactly one thing: a phone number
  const { data: fieldRows } = await admin
    .from("product_fields")
    .select("product_id, label, field_type")
    .in("product_id", pids);
  const fieldCount: Record<string, number> = {};
  const phoneLabel: Record<string, string> = {};
  for (const f of (fieldRows ?? []) as any[]) {
    const pid = String(f.product_id);
    fieldCount[pid] = (fieldCount[pid] || 0) + 1;
    if (isPhoneField(f)) phoneLabel[pid] = String(f.label);
  }
  const eligible = products.filter(
    (p) => fieldCount[String(p.id)] === 1 && phoneLabel[String(p.id)]
  );
  if (eligible.length === 0) return [];
  const eids = eligible.map((p) => p.id);

  const { data: variantRows } = await admin
    .from("product_variants")
    .select("id, name, product_id, is_active")
    .in("product_id", eids);
  const variants: any[] = variantRows ?? [];

  // Instant Data packages carry a type (Normal, Video, Social, Midnight...)
  const groupOf: Record<string, string> = {};
  if (variants.length > 0) {
    const { data: mb } = await admin
      .from("muviin_bundles")
      .select("variant_id, bundle_type")
      .in(
        "variant_id",
        variants.map((v) => v.id)
      );
    for (const r of (mb ?? []) as any[]) groupOf[String(r.variant_id)] = niceType(r.bundle_type);
  }

  const vprice: Record<string, number> = {};
  if (variants.length > 0) {
    const { data: vp } = await admin
      .from("vendor_variant_prices")
      .select("variant_id, selling_price")
      .eq("vendor_id", vendorId)
      .in(
        "variant_id",
        variants.map((v) => v.id)
      );
    for (const r of (vp ?? []) as any[]) {
      vprice[String(r.variant_id)] = Number(r.selling_price);
    }
  }
  const pprice: Record<string, number> = {};
  const { data: pp } = await admin
    .from("vendor_prices")
    .select("product_id, selling_price")
    .eq("vendor_id", vendorId)
    .in("product_id", eids);
  for (const r of (pp ?? []) as any[]) {
    pprice[String(r.product_id)] = Number(r.selling_price);
  }

  const items: Item[] = [];
  for (const p of eligible) {
    const pid = String(p.id);
    const field = phoneLabel[pid];
    const vs = variants.filter((v) => String(v.product_id) === pid);
    if (vs.length > 0) {
      for (const v of vs) {
        const price = vprice[String(v.id)];
        if (v.is_active === true && price > 0) {
          items.push({
            kind: "variant",
            id: String(v.id),
            label: String(v.name).trim().slice(0, 22),
            price,
            field,
            group: groupOf[String(v.id)],
          });
        }
      }
    } else {
      const price = pprice[pid];
      if (price > 0) {
        items.push({
          kind: "product",
          id: pid,
          label: String(p.name).trim().slice(0, 22),
          price,
          field,
        });
      }
    }
  }
  items.sort((a, b) => a.price - b.price || a.label.localeCompare(b.label));
  return items;
}

// Package types in a category (empty when its packages have no types)
export async function getGroups(admin: any, vendorId: string, categoryId: string): Promise<string[]> {
  const items = await getItems(admin, vendorId, categoryId);
  const set = Array.from(new Set(items.map((i) => i.group).filter((g): g is string => !!g)));
  const rank = (g: string) => (GROUP_ORDER.indexOf(g) >= 0 ? GROUP_ORDER.indexOf(g) : 99);
  return set.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export async function renderPackages(admin: any, data: any, page: number) {
  let items = await getItems(admin, data.vendorId, data.categoryId);
  // Inside a package type, show only that type, without repeating its name
  if (data.group) {
    const g = String(data.group);
    const word = new RegExp("\\s*\\b" + (g === "Normal" ? "(data|regular|normal)" : g) + "\\b", "i");
    // ...and without "MTN" or "Data" tags: just the size, e.g. "1.54GiB"
    const tags = /\s*\b(mtn|data|bundle)\b/gi;
    items = items
      .filter((i) => i.group === g)
      .map((i) => ({
        ...i,
        // MB is shown as MiB (like GiB), since the gateway rejects data words
        label: i.label.replace(word, "").replace(tags, "").replace(/(\d)\s*MB\b/gi, "$1MiB").replace(/(\d+)\s*(day|hour)s?\b/gi, (_m, n, u) => n + u[0].toLowerCase()).replace(/\s{2,}/g, " ").trim(),
      }));
  }
  if (items.length === 0) return null;
  const pages = Math.ceil(items.length / PAGE_SIZE);
  const p = Math.min(Math.max(page, 1), pages);
  const slice = items.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);
  const hasMore = p < pages;
  // Each line reads "1 GH5.00 - 1": number, price, hyphen, then the package.
  // "1GB" is shown as "1", "2GB" as "2", "1.5GB" as "1.5".
  const build = (maxLabel: number) => {
    const lines = slice.map(
      (it, i) =>
        String(i + 1) +
        " GH" +
        it.price.toFixed(2) +
        " - " +
        it.label.replace(/(\d+(?:\.\d+)?)\s*gb\b/gi, "$1").slice(0, maxLabel).trim()
    );
    return "Select package\n" + lines.join("\n") + "\n" + (hasMore ? "0 More" : "0 Back");
  };
  // Long names are shortened only if the screen would be too long. Some phones
  // split screens over about 150 characters into "0 More / * Prev" pages, which
  // cuts packages in half, so the screen is kept under that.
  let text = build(22);
  for (let max = 21; text.length > 150 && max >= 8; max -= 1) text = build(max);
  return { text, pageItems: slice, page: p, hasMore };
}

function statusLabel(s: string): string {
  if (s === "pending_payment") return "Awaiting payment";
  if (s === "paid" || s === "processed") return "Processing";
  if (s === "delivered" || s === "completed") return "Delivered";
  return s;
}

export async function orderStatusText(
  admin: any,
  msisdn: string
): Promise<string> {
  const none = "No orders found for this number.";
  if (!msisdn) return none;
  const { data: rows } = await admin
    .from("ussd_orders")
    .select("order_number")
    .eq("msisdn", msisdn)
    .order("created_at", { ascending: false })
    .limit(3);
  const nums = ((rows ?? []) as any[]).map((r) => String(r.order_number));
  if (nums.length === 0) return none;
  const { data: orders } = await admin
    .from("orders")
    .select("order_number, status, unit_price")
    .in("order_number", nums);
  const byNumber: Record<string, any> = {};
  for (const o of (orders ?? []) as any[]) {
    byNumber[String(o.order_number)] = o;
  }
  const lines: string[] = [];
  for (const n of nums) {
    const o = byNumber[n];
    if (!o) continue;
    lines.push(
      n.slice(-6) + " GH" + Number(o.unit_price).toFixed(2) + " " + statusLabel(String(o.status))
    );
  }
  return lines.length > 0 ? "Your recent orders\n" + lines.join("\n") : none;
}

// Sends through the SMS providers (Moolre first, MaynData as backup,
// in the order the admin chose on the SMS provider page)
export async function sendSms(
  phone: string,
  message: string,
  ref: string
): Promise<boolean> {
  if (!phone) return false;
  return await sendSmsViaProviders(phone, message, ref);
}

// END OF FILE
