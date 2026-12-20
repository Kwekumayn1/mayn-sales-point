// Ghana phone number checks, shared by the store checkout, Buy for Customer
// and the server. A number must end up as exactly 10 digits: 0XXXXXXXXX
// (mobile numbers start with 02 or 05). +233 / 233 numbers are turned into 0 form.

// Fields that hold a phone number (Beneficiary, Recipient, Phone, ...).
// "Meter number", "Account number", "Index number" etc. are NOT phone fields.
const PHONE_WORDS = /(phone|beneficiary|recipient|msisdn|mobile|contact|momo|whatsapp|receiver)/i;
const NOT_PHONE = /(meter|account|index|card|serial|reference|voucher|pin\b|policy|invoice|\bid\b|ghana\s*card)/i;

export function isPhoneField(label: any, fieldType?: any): boolean {
  const t = String(fieldType || "").toLowerCase();
  if (t === "tel" || t === "phone") return true;
  const l = String(label || "");
  if (NOT_PHONE.test(l)) return false;
  return PHONE_WORDS.test(l) || /number/i.test(l);
}

function digitsOf(raw: any): string {
  return String(raw || "").replace(/\D/g, "");
}

// 0XXXXXXXXX, or null when it is not a valid Ghana mobile number
export function ghanaLocal(raw: any): string | null {
  let d = digitsOf(raw);
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length === 12) d = "0" + d.slice(3);
  return /^0[25][0-9]{8}$/.test(d) ? d : null;
}

// "" when fine, otherwise a short message telling the customer what to fix
export function phoneProblem(raw: any): string {
  const s = String(raw || "").trim();
  if (!s) return "Enter the phone number.";
  if (ghanaLocal(s)) return "";
  let d = digitsOf(s);
  if (d.indexOf("00233") === 0) d = d.slice(2);
  if (d.indexOf("233") === 0 && d.length > 9) {
    return "After 233 there must be 9 digits. Easier: type the number starting with 0, e.g. 0241234567.";
  }
  if (d.charAt(0) !== "0") return "Start the number with 0, e.g. 0241234567.";
  if (d.length < 10) return "Too short: " + d.length + " digits. A number must have exactly 10 digits.";
  if (d.length > 10) return "Too long: " + d.length + " digits. A number must have exactly 10 digits.";
  return "This is not a mobile number. It should start with 02 or 05.";
}

// While typing: keep only digits (and a leading +). Extra digits are NOT cut off,
// so a wrong number is flagged instead of silently changed.
export function cleanPhoneTyping(raw: any): string {
  const s = String(raw || "");
  const plus = s.trim().charAt(0) === "+";
  return (plus ? "+" : "") + digitsOf(s).slice(0, 15);
}

// Which network a Ghana number belongs to (for airtime): "mtn", "telecel", "at" or ""
export function networkOf(raw: any): "mtn" | "telecel" | "at" | "" {
  const local = ghanaLocal(raw) || String(raw || "").replace(/\D/g, "");
  const p = local.slice(0, 3);
  if (["024", "054", "055", "059", "025", "053"].indexOf(p) !== -1) return "mtn";
  if (["020", "050"].indexOf(p) !== -1) return "telecel";
  if (["026", "056", "027", "057"].indexOf(p) !== -1) return "at";
  return "";
}

// END OF FILE
  
