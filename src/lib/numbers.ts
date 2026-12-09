/**
 * Reading numbers the way people type them. Shared by forms (live preview) and server actions (validation),
 * so "3,000,000", "PKR 3,000,000/-", "30,00,000", "3M", "2.5 lakh", "1.234,56" and "15%" all mean what they say.
 * No "server-only" import: this runs in the browser too.
 */
import { z } from "zod";

/** Number words and short forms → multiplier. Lakh and crore are how amounts are said in Pakistan. */
const SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  thousands: 1e3,
  l: 1e5,
  lac: 1e5,
  lacs: 1e5,
  lakh: 1e5,
  lakhs: 1e5,
  m: 1e6,
  mn: 1e6,
  mil: 1e6,
  mio: 1e6,
  million: 1e6,
  millions: 1e6,
  cr: 1e7,
  crore: 1e7,
  crores: 1e7,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  billions: 1e9,
};

/** Currency codes and signs people paste in front of (or after) an amount. Longest first. */
const CURRENCY = /us\$|\b(?:pkr|rs|inr|usd|aed|sar|qar|omr|kwd|bhd|eur|gbp|dhs?|dirhams?|riyals?|rupees?|dollars?)\b\.?|[$€£₨₹¥﷼]|د\.إ|ر\.س/g;

/** Eastern Arabic (٠-٩) and Urdu/Persian (۰-۹) digits → 0-9. */
function westernDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Reads a typed amount. Returns null when it can't be read as one number.
 *  - grouping: 3,000,000 · 30,00,000 · 3 000 000 · 3'000'000 · 3.000.000 · 3_000_000
 *  - decimals: 1,234.56 · 1.234,56 · 12,5 · 278.5
 *  - words: 3M · 2.5 lakh · 1.2 crore · 950k · 1bn
 *  - currency and extras: PKR 3,000,000/- · $1,200 · Rs. 50,000 · 15%
 * One separator with exactly three digits after it ("1,234") is read as grouping for a comma
 * and as a decimal point for a dot ("1.234"): rupee amounts are written with commas.
 */
export function parseAmount(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  let s = westernDigits(raw.normalize("NFKC")).toLowerCase().trim();
  if (!s) return null;
  s = s.replace(/٫/g, ".").replace(/[٬،]/g, ",");

  // (1,200) is accounting for minus 1,200.
  let neg = false;
  const paren = s.match(/^\((.*)\)$/);
  if (paren) {
    neg = true;
    s = paren[1].trim();
  }

  s = s
    .replace(/\/-$/, "") // "Rs. 50,000/-"
    .replace(/%$/, "")
    .replace(/\bonly$/, "") // "Rupees 5 lakh only"
    .replace(CURRENCY, " ")
    .trim();

  if (/^[-−–]/.test(s)) {
    neg = !neg;
    s = s.slice(1).trim();
  } else if (s.startsWith("+")) s = s.slice(1).trim();

  const m = s.match(/^([\d][\d.,'’\s_]*)\s*([a-z]*)\.?$/);
  if (!m) return null;
  const word = m[2];
  const scale = word ? SCALE[word] : 1;
  if (scale === undefined) return null;

  let body = m[1].replace(/[\s'’_]/g, "");
  const commas = (body.match(/,/g) ?? []).length;
  const dots = (body.match(/\./g) ?? []).length;
  if (commas && dots) {
    // The later one is the decimal point: 1,234.56 or 1.234,56.
    const dec = body.lastIndexOf(",") > body.lastIndexOf(".") ? "," : ".";
    const group = dec === "," ? "." : ",";
    if ((body.split(dec).length - 1) > 1) return null;
    body = body.split(group).join("").replace(dec, ".");
  } else if (commas) {
    if (commas > 1) body = body.replace(/,/g, "");
    else {
      const [int, frac] = body.split(",");
      // "1,234" groups thousands; "12,5" or "0,75" is a decimal comma.
      body = frac.length === 3 && int !== "0" && int !== "" ? int + frac : `${int || "0"}.${frac}`;
    }
  } else if (dots > 1) {
    body = body.replace(/\./g, ""); // 3.000.000
  }

  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(body)) return null;
  const n = Number(body) * scale;
  if (!Number.isFinite(n)) return null;
  // Keep 2.5 lakh at 250000, not 250000.00000000003.
  const clean = Number(n.toPrecision(15));
  return neg ? -clean : clean;
}

const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

/** 3000000 → "3,000,000"; 278.5 → "278.5". The format forms tidy amounts into. */
export function formatAmount(n: number): string {
  return grouped.format(n);
}

/** True when the typed text isn't already plain digits, so showing how we read it helps. */
export function needsReading(raw: string): boolean {
  return !/^\s*\d*(\.\d*)?\s*$/.test(raw);
}

/**
 * Like z.coerce.number(), but reads the way people type numbers (see parseAmount).
 * A blank box counts as 0, just as z.coerce.number() did, so optional fields keep their meaning.
 */
export function num<T extends z.ZodType<number>>(schema: T) {
  return z.preprocess((v) => {
    if (v === null) return 0;
    if (typeof v === "string") {
      if (!v.trim()) return 0;
      return parseAmount(v) ?? Number.NaN;
    }
    return v;
  }, schema);
}
