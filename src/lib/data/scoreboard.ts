import "server-only";
import { and, eq, gte, lt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { toPkr, TZ } from "../format";

/** Quarterly bookings targets in PKR. Edit here until targets get their own admin screen. */
export const TARGETS: Record<string, number> = {
  "2026-Q4": 48_000_000,
  "2027-Q1": 52_000_000,
};

const WEEK = 7 * 86_400_000;

export function quarterOf(now = new Date()) {
  const k = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const q = Math.floor(k.getMonth() / 3);
  const y = k.getFullYear();
  // Quarter bounds at Karachi midnight (UTC+5).
  const start = new Date(Date.UTC(y, q * 3, 1, -5));
  const end = new Date(Date.UTC(y, q * 3 + 3, 1, -5));
  const weeks = Math.round((end.getTime() - start.getTime()) / WEEK);
  const week = Math.min(weeks, Math.floor((now.getTime() - start.getTime()) / WEEK) + 1);
  return { key: `${y}-Q${q + 1}`, label: `Q${q + 1}`, start, end, weeks, week };
}

export type Chase = Awaited<ReturnType<typeof getChase>>;

/** The quarter chase shown in the score strip: target, scored, run rate, required rate, the worm. */
export async function getChase(now = new Date()) {
  const db = await getDb();
  const q = quarterOf(now);
  const target = TARGETS[q.key] ?? 0;
  const won = await db
    .select({ value: schema.deals.value, fx: schema.deals.fxRate, at: schema.deals.wonAt })
    .from(schema.deals)
    .where(and(eq(schema.deals.stage, "Won"), gte(schema.deals.wonAt, q.start), lt(schema.deals.wonAt, q.end)));

  const scored = won.reduce((s, d) => s + toPkr(d.value, d.fx), 0);
  const fourWeeksAgo = now.getTime() - 4 * WEEK;
  const last4 = won.filter((d) => d.at && d.at.getTime() >= fourWeeksAgo).reduce((s, d) => s + toPkr(d.value, d.fx), 0);
  const runRate = last4 / 4;
  const weeksLeft = Math.max(0, q.weeks - q.week + 1);
  const needed = Math.max(0, target - scored);
  const requiredRate = weeksLeft > 0 ? needed / weeksLeft : needed;

  // Cumulative scored at the end of each elapsed week.
  const worm: number[] = [];
  for (let w = 1; w <= q.week; w++) {
    const cut = q.start.getTime() + w * WEEK;
    worm.push(won.filter((d) => d.at && d.at.getTime() < cut).reduce((s, d) => s + toPkr(d.value, d.fx), 0));
  }
  return { quarter: q, target, scored, runRate, requiredRate, weeksLeft, needed, worm };
}
