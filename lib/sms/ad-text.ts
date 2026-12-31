// Writes one customer's ad: the template with that customer's own vendor filled in.
// Used by the server and by the preview on the page, so what is shown is what is sent.
export type AdVendor = { code: string; slug: string | null; vphone?: string | null };

export const AD_LIMIT = 160;
const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

export function cleanAd(body: string): string {
  return String(body || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/\bMTN\s*/gi, "") // networks silently block SMS that name MTN
    .replace(/ {2,}/g, " ")
    .trim();
}

// linkless: the vendor's link did not fit (or there is none), so only the USSD code is given
export function adText(body: string, v: AdVendor, ussd: string, site: string): { text: string; linkless: boolean; problem: string } {
  const t = cleanAd(body);
  const vp = String(v.vphone || "").replace(/\D/g, "").slice(-9);
  const base = t
    .split("{vendors_ussd}").join(ussd + " ID " + v.code)
    .split("{vendor_phone}").join(vp ? "0" + vp : "your vendor");
  const bare = site.replace(/^https?:\/\//, "").replace(/\/+$/, "") + "/s/" + encodeURIComponent(String(v.slug || ""));
  let text = base;
  let linkless = false;
  if (base.includes("{vendors_link}")) {
    const full = base.split("{vendors_link}").join("https://" + bare);
    const short = base.split("{vendors_link}").join(bare);
    if (v.slug && full.length <= AD_LIMIT) text = full;
    else if (v.slug && short.length <= AD_LIMIT) text = short;
    else {
      linkless = true;
      text = base.replace(/\s*(?:,|\bor\b|\band\b)?\s*(?:\b(?:visit|use|at|through|via)\b\s*)?:?\s*\{vendors_link\}/gi, "").replace(/ {2,}/g, " ").trim();
    }
  }
  const bad = text.split("").find((c) => GSM7.indexOf(c) === -1);
  const problem = !text
    ? "Write the message first."
    : /\{[^}]*\}/.test(text)
    ? "Unknown tag " + (text.match(/\{[^}]*\}/) || [""])[0] + "."
    : bad
    ? 'Remove this character: "' + bad + '"'
    : text.length > AD_LIMIT
    ? "Too long: " + text.length + " characters for vendor ID " + v.code + " (the limit is 160)."
    : "";
  return { text, linkless, problem };
}

// END OF FILE
