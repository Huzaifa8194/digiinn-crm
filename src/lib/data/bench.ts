import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { TZ } from "@/lib/format";

/* ----------------------------------------------------------------------------
   Calendar maths on plain YYYY-MM-DD strings. A "day number" is whole days since
   1970-01-01 (UTC), so weeks and overlaps never drift with time zones.
   ---------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;

export const dayNum = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
export const isoOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** Today in Karachi as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 0 = Monday … 6 = Sunday. */
const weekday = (n: number) => (((n + 3) % 7) + 7) % 7; // 1970-01-01 was a Thursday

export const mondayOf = (n: number) => n - weekday(n);

/** ISO-8601 week number of a day number. */
export function isoWeek(n: number): number {
  const thursday = n - weekday(n) + 3;
  const d = new Date(thursday * DAY_MS);
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1) / DAY_MS;
  return Math.floor((thursday - jan1) / 7) + 1;
}

/** Working days (Mon–Fri) of the week starting `mon` that fall inside [start, end]. */
export function workdaysIn(mon: number, start: number, end: number): number {
  const a = Math.max(mon, start);
  const b = Math.min(mon + 4, end);
  return b >= a ? b - a + 1 : 0;
}

/** Days booked in one week by one assignment: days/week pro-rated by the Mon–Fri overlap. */
export function bookedInWeek(a: { startDate: string; endDate: string; daysPerWeek: string | number }, mon: number): number {
  const w = workdaysIn(mon, dayNum(a.startDate), dayNum(a.endDate));
  return w ? (Number(a.daysPerWeek) * w) / 5 : 0;
}

/** Rounds to the nearest half day for display. */
export const half = (n: number) => Math.round(n * 2) / 2;
export const d1 = (n: number) => half(n).toFixed(1);

/* ----------------------------------------------------------------------------
   Load per consultant per week (used by the Team schedule and by the clash warning)
   ---------------------------------------------------------------------------- */

export type WeekLoad = { week: number; mon: string; booked: number; capacity: number };

/**
 * Week-by-week booked days for one consultant across [from, to], from every assignment
 * they hold (any engagement). Returns only weeks that carry bookings.
 */
export async function weeklyLoad(userId: string, from: string, to: string): Promise<WeekLoad[]> {
  const db = await getDb();
  const [u] = await db.select({ capacity: schema.users.capacityDays }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!u) return [];
  const rows = await db
    .select({ startDate: schema.assignments.startDate, endDate: schema.assignments.endDate, daysPerWeek: schema.assignments.daysPerWeek })
    .from(schema.assignments)
    .where(and(eq(schema.assignments.userId, userId), gte(schema.assignments.endDate, from), lte(schema.assignments.startDate, to)));
  const out: WeekLoad[] = [];
  const last = mondayOf(dayNum(to));
  // Cap the walk at two years so a mistyped end date can't spin.
  for (let mon = mondayOf(dayNum(from)), i = 0; mon <= last && i < 104; mon += 7, i++) {
    const booked = rows.reduce((s, r) => s + bookedInWeek(r, mon), 0);
    if (booked > 0) out.push({ week: isoWeek(mon), mon: isoOf(mon), booked, capacity: Number(u.capacity) });
  }
  return out;
}

/* ----------------------------------------------------------------------------
   The Team schedule (the bench)
   ---------------------------------------------------------------------------- */

export type BenchWeek = { mon: string; label: string; week: number };
export type BenchWindow = { ref: string; title: string; left: number; width: number };
export type BenchCell = { booked: number; load: number; windows: BenchWindow[] };
export type BenchAssignment = {
  id: string;
  engagementId: string;
  ref: string;
  title: string;
  /** Client name; null when the viewer isn't on this project (the name is hidden). */
  account: string | null;
  type: string;
  role: string;
  startDate: string;
  endDate: string;
  daysPerWeek: number;
  canOpen: boolean;
};
export type BenchRow = {
  id: string;
  name: string;
  title: string;
  capacity: number;
  cells: BenchCell[];
  assignments: BenchAssignment[];
};
export type Bench = {
  weeks: BenchWeek[];
  rows: BenchRow[];
  summary: {
    capacity: number;
    bookedThis: number;
    bookedNext: number;
    /** Person-weeks over capacity across the 8 weeks. */
    overbooked: number;
    /** People with at least one overbooked week. */
    overPeople: number;
    idleThis: number;
    /** First names of people with nothing booked next week. */
    freeNext: string[];
  };
};

const WEEKS = 8;

export async function getBench(viewer: { id: string; role: string }): Promise<Bench> {
  const db = await getDb();
  const first = mondayOf(dayNum(todayIso()));
  const weeks: BenchWeek[] = Array.from({ length: WEEKS }, (_, i) => {
    const mon = first + i * 7;
    return { mon: isoOf(mon), week: isoWeek(mon), label: `W${isoWeek(mon)}` };
  });
  const fromIso = isoOf(first);
  const toIso = isoOf(first + WEEKS * 7 - 3); // Friday of the last week

  const people = await db
    .select({ id: schema.users.id, name: schema.users.name, title: schema.users.title, capacity: schema.users.capacityDays })
    .from(schema.users)
    .where(and(eq(schema.users.role, "delivery"), eq(schema.users.active, true)))
    .orderBy(asc(schema.users.name));

  const ids = people.map((p) => p.id);
  const rows = ids.length
    ? await db
        .select({
          id: schema.assignments.id,
          userId: schema.assignments.userId,
          role: schema.assignments.role,
          startDate: schema.assignments.startDate,
          endDate: schema.assignments.endDate,
          daysPerWeek: schema.assignments.daysPerWeek,
          engagementId: schema.engagements.id,
          ref: schema.engagements.ref,
          title: schema.engagements.title,
          type: schema.engagements.type,
          leadUserId: schema.engagements.leadUserId,
          windowStart: schema.engagements.windowStart,
          windowEnd: schema.engagements.windowEnd,
          account: schema.accounts.name,
        })
        .from(schema.assignments)
        .innerJoin(schema.engagements, eq(schema.engagements.id, schema.assignments.engagementId))
        .innerJoin(schema.accounts, eq(schema.accounts.id, schema.engagements.accountId))
        .where(and(inArray(schema.assignments.userId, ids), gte(schema.assignments.endDate, fromIso), lte(schema.assignments.startDate, toIso)))
        .orderBy(asc(schema.assignments.startDate))
    : [];

  // Which engagements may the viewer open? Admin: all. Delivery: ones they lead or are on.
  const mine = new Set<string>();
  if (viewer.role !== "admin") {
    const own = await db
      .select({ id: schema.assignments.engagementId })
      .from(schema.assignments)
      .where(eq(schema.assignments.userId, viewer.id));
    own.forEach((r) => mine.add(r.id));
    rows.forEach((r) => r.leadUserId === viewer.id && mine.add(r.engagementId));
  }
  // Non-admins see client names and project titles only for projects they lead or are on; the rest
  // keep their ref and booked days but read "Client project". Done here so hidden names never reach the browser.
  const named = (engagementId: string) => viewer.role === "admin" || mine.has(engagementId);
  const HIDDEN_TITLE = "Client project";

  const benchRows: BenchRow[] = people.map((p) => {
    const capacity = Number(p.capacity);
    const theirs = rows.filter((r) => r.userId === p.id);
    const cells: BenchCell[] = weeks.map((w) => {
      const mon = dayNum(w.mon);
      const booked = theirs.reduce((s, r) => s + bookedInWeek(r, mon), 0);
      const windows: BenchWindow[] = [];
      const seen = new Set<string>();
      for (const r of theirs) {
        if ((r.type !== "pentest" && r.type !== "redteam") || !r.windowStart || !r.windowEnd || seen.has(r.engagementId)) continue;
        const s = Math.max(mon, dayNum(r.windowStart));
        const e = Math.min(mon + 4, dayNum(r.windowEnd));
        if (e < s) continue;
        seen.add(r.engagementId);
        windows.push({ ref: r.ref, title: named(r.engagementId) ? r.title : HIDDEN_TITLE, left: ((s - mon) / 5) * 100, width: ((e - s + 1) / 5) * 100 });
      }
      return { booked, load: capacity > 0 ? booked / capacity : booked > 0 ? 99 : 0, windows };
    });
    return {
      id: p.id,
      name: p.name,
      title: p.title,
      capacity,
      cells,
      assignments: theirs.map((r) => ({
        id: r.id,
        engagementId: r.engagementId,
        ref: r.ref,
        title: named(r.engagementId) ? r.title : HIDDEN_TITLE,
        account: named(r.engagementId) ? r.account : null,
        type: r.type,
        role: r.role,
        startDate: r.startDate,
        endDate: r.endDate,
        daysPerWeek: Number(r.daysPerWeek),
        canOpen: named(r.engagementId),
      })),
    };
  });

  const capacity = benchRows.reduce((s, r) => s + r.capacity, 0);
  const bookedThis = benchRows.reduce((s, r) => s + r.cells[0].booked, 0);
  const bookedNext = benchRows.reduce((s, r) => s + r.cells[1].booked, 0);
  const overbooked = benchRows.reduce((s, r) => s + r.cells.filter((c) => c.booked > r.capacity + 1e-9).length, 0);
  const idleThis = benchRows.filter((r) => r.cells[0].booked === 0).length;
  const overPeople = benchRows.filter((r) => r.cells.some((c) => c.booked > r.capacity + 1e-9)).length;
  const freeNext = benchRows.filter((r) => r.cells[1].booked === 0).map((r) => r.name.split(" ")[0]);

  return { weeks, rows: benchRows, summary: { capacity, bookedThis, bookedNext, overbooked, overPeople, idleThis, freeNext } };
}
