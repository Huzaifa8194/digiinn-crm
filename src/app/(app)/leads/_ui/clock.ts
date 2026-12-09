/**
 * Response clock: working time between a lead arriving and its first touch, measured in the
 * working week of the lead's country. Pure and framework-free so the server pages and the
 * ticking client clock compute exactly the same figure.
 *
 * Working weeks (v1):
 * - Pakistan: Mon–Sat, 09:00–18:00 PKT (UTC+5).
 * - UAE, Oman: Mon–Fri, 09:00–18:00 local (UTC+4).
 * - Qatar: Mon–Fri, 09:00–18:00 local (UTC+3).
 * - Saudi Arabia: Mon–Fri, 09:00–18:00 local (UTC+3). Saudi private sector often works Sun–Thu
 *   with a Fri–Sat weekend; v1 treats it as Mon–Fri (Sat–Sun weekend), which is at most one day
 *   off and errs on the side of a stricter clock on Sundays.
 * - Any other or missing country: Pakistan's week, because the people answering sit in Islamabad.
 * None of these zones observe daylight saving, so fixed offsets are exact.
 *
 * SLA (all in working time): under 4 h on time, 4–24 h late (amber), over 24 h overdue (red).
 */

export type Region = { key: string; label: string; offsetMin: number; days: number[] };

const MON_SAT = [1, 2, 3, 4, 5, 6];
const MON_FRI = [1, 2, 3, 4, 5];

export const REGIONS = {
  pk: { key: "pk", label: "Pakistan week · Mon–Sat 9–18 PKT", offsetMin: 300, days: MON_SAT },
  ae: { key: "ae", label: "Gulf week · Mon–Fri 9–18 GST", offsetMin: 240, days: MON_FRI },
  om: { key: "om", label: "Gulf week · Mon–Fri 9–18 Muscat", offsetMin: 240, days: MON_FRI },
  qa: { key: "qa", label: "Gulf week · Mon–Fri 9–18 AST", offsetMin: 180, days: MON_FRI },
  sa: { key: "sa", label: "Gulf week · Mon–Fri 9–18 KSA", offsetMin: 180, days: MON_FRI },
} satisfies Record<string, Region>;

export function regionFor(country: string | null | undefined): Region {
  const c = (country ?? "").trim().toLowerCase().replace(/\./g, "");
  if (/^(uae|united arab emirates|emirates|dubai|abu dhabi|sharjah)$/.test(c)) return REGIONS.ae;
  if (/^(oman|sultanate of oman|muscat)$/.test(c)) return REGIONS.om;
  if (/^(qatar|doha)$/.test(c)) return REGIONS.qa;
  if (/^(saudi arabia|saudi|ksa|kingdom of saudi arabia|riyadh|jeddah)$/.test(c)) return REGIONS.sa;
  return REGIONS.pk;
}

const H = 3_600_000;
const DAY = 24 * H;
const OPEN_H = 9;
const CLOSE_H = 18;
export const WORK_DAY_MS = (CLOSE_H - OPEN_H) * H;

/** Working milliseconds between two instants in a region's working week. */
export function workingMs(from: Date | number, to: Date | number, region: Region): number {
  const off = region.offsetMin * 60_000;
  const a = +from + off;
  const b = +to + off;
  if (!(b > a)) return 0;
  let total = 0;
  // Cap the walk at ~3 years so a corrupt date can't spin forever.
  const start = Math.max(Math.floor(a / DAY) * DAY, b - 1100 * DAY);
  for (let d = start; d < b; d += DAY) {
    if (!region.days.includes(new Date(d).getUTCDay())) continue;
    const s = Math.max(a, d + OPEN_H * H);
    const e = Math.min(b, d + CLOSE_H * H);
    if (e > s) total += e - s;
  }
  return total;
}

/** The instant `n` full working days after `from` (used for the 3-working-day handover clock). */
export function addWorkingDays(from: Date | number, n: number, region: Region = REGIONS.pk): Date {
  const off = region.offsetMin * 60_000;
  let t = +from + off;
  let left = n;
  while (left > 0) {
    t += DAY;
    if (region.days.includes(new Date(t).getUTCDay())) left--;
  }
  return new Date(t - off);
}

export type Sla = "ok" | "late" | "overdue";
export const SLA_OK_MS = 4 * H;
export const SLA_OVERDUE_MS = 24 * H;

export function slaFor(ms: number): Sla {
  if (ms < SLA_OK_MS) return "ok";
  if (ms <= SLA_OVERDUE_MS) return "late";
  return "overdue";
}

/** 11_520_000 → "3 h 12 m"; under an hour → "42 m"; 24 h and over → "27 h". */
export function fmtClock(ms: number): string {
  const mins = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} m`;
  if (h >= 24) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")} m`;
}

export const SLA_LABEL: Record<Sla, string> = { ok: "Within 4 h", late: "Over 4 h", overdue: "! Overdue" };

/** Statuses on which the clock still runs when nobody has replied. */
export const RUNNING_STATUSES = new Set(["new", "contacted", "qualified"]);

export type ClockState =
  | { kind: "running"; ms: number; sla: Sla }
  | { kind: "answered"; ms: number; sla: Sla }
  | { kind: "stopped" };

export function clockState(
  lead: { receivedAt: Date | number; firstTouchAt: Date | number | null; status: string; country: string },
  now: Date | number,
): ClockState {
  const region = regionFor(lead.country);
  if (lead.firstTouchAt) {
    const ms = workingMs(lead.receivedAt, lead.firstTouchAt, region);
    return { kind: "answered", ms, sla: slaFor(ms) };
  }
  if (!RUNNING_STATUSES.has(lead.status)) return { kind: "stopped" };
  const ms = workingMs(lead.receivedAt, now, region);
  return { kind: "running", ms, sla: slaFor(ms) };
}

const isoFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" });
/** Calendar date in Karachi as YYYY-MM-DD, optionally shifted by whole days. */
export function karachiDate(d: Date | number, addDays = 0): string {
  return isoFmt.format(new Date(+d + addDays * DAY));
}

/** The reply clock in plain words: a tone for colour and a sentence that says what to do. */
export type ClockTone = "wait" | "late" | "overdue" | "replied" | "replied-late" | "stopped";
export function clockWords(c: ClockState): { tone: ClockTone; text: string; hint: string } {
  if (c.kind === "stopped") return { tone: "stopped", text: "Clock stopped", hint: "Closed without a reply, so the clock no longer counts." };
  const t = fmtClock(c.ms);
  if (c.kind === "answered") {
    return c.sla === "ok"
      ? { tone: "replied", text: `Replied in ${t}`, hint: "Answered within 4 working hours. Well done." }
      : { tone: "replied-late", text: `Replied in ${t} (late)`, hint: "Answered, but after the 4-working-hour target." };
  }
  if (c.sla === "overdue") return { tone: "overdue", text: `Waiting ${t} — reply now`, hint: "Over a full working day without a reply. Reply now." };
  if (c.sla === "late") return { tone: "late", text: `Waiting ${t} — reply today`, hint: "Past the 4-working-hour target. Reply today." };
  return { tone: "wait", text: `Waiting ${t}`, hint: "Reply within 4 working hours to be on time." };
}

export const CLOCK_EXPLAINER =
  "The reply clock counts working hours since the enquiry arrived (Pakistan Mon–Sat 9–6; Gulf countries Mon–Fri 9–6 local). Under 4 hours is on time; over a working day is late. It stops when someone logs the first reply.";
