/** Formatting helpers shared by server and client components. All dates are Asia/Karachi. */

export const TZ = "Asia/Karachi";

/** PKR value of a deal from its own currency and frozen FX rate. */
export function toPkr(value: string | number, fxRate: string | number = 1): number {
  return Number(value) * Number(fxRate);
}

/** 31,600,000 → "31.6M"; 950,000 → "950K". */
export function short(n: number, digits = 1): string {
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(digits) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(digits) + "M";
  if (a >= 1e3) return Math.round(n / 1e3) + "K";
  return String(Math.round(n));
}

export function money(value: string | number, currency = "PKR"): string {
  return `${currency} ${short(Number(value))}`;
}

const dShort = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: TZ });
const dWeek = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
const dFull = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const dTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });

const asDate = (d: string | Date) => (typeof d === "string" ? new Date(d.length === 10 ? d + "T12:00:00+05:00" : d) : d);

export const fmtDate = (d: string | Date | null | undefined) => (d ? dShort.format(asDate(d)) : "—");
export const fmtDay = (d: string | Date | null | undefined) => (d ? dWeek.format(asDate(d)) : "—");
export const fmtFull = (d: string | Date | null | undefined) => (d ? dFull.format(asDate(d)) : "—");
export const fmtTime = (d: string | Date | null | undefined) => (d ? dTime.format(asDate(d)) : "—");

/** Whole days from today (Karachi) to d; negative = past. */
export function daysFrom(d: string | Date | null | undefined, now = new Date()): number | null {
  if (!d) return null;
  const k = (x: Date) => new Date(x.toLocaleString("en-US", { timeZone: TZ }));
  const a = k(asDate(d));
  const b = k(now);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

/** "Today", "Tomorrow", "Overdue 3 days", "In 5 days", or a date beyond a fortnight. */
export function dueLabel(d: string | Date | null | undefined): { text: string; tone: "overdue" | "today" | "" } {
  const n = daysFrom(d);
  if (n === null) return { text: "—", tone: "" };
  if (n < 0) return { text: `Overdue ${-n} day${n === -1 ? "" : "s"}`, tone: "overdue" };
  if (n === 0) return { text: "Today", tone: "today" };
  if (n === 1) return { text: "Tomorrow", tone: "" };
  if (n <= 14) return { text: fmtDay(d), tone: "" };
  return { text: fmtDate(d), tone: "" };
}

export function ago(d: string | Date | null | undefined, now = new Date()): string {
  if (!d) return "—";
  const ms = now.getTime() - asDate(d).getTime();
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60_000))} min ago`;
  if (h < 48) return `${h} h ago`;
  return `${Math.floor(h / 24)} days ago`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
