import "server-only";
import { and, eq, gte, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { readPrefs, type BarData, type BarPrefs } from "@/lib/bar";
import { quarterOf, type Chase } from "@/lib/data/scoreboard";
import { todayIso } from "@/app/(app)/deals/rules";

/** The person's saved bar, or their role's default. Never throws: a missing table just means defaults. */
export async function getBarPrefs(userId: string, role: string): Promise<BarPrefs> {
  try {
    const db = await getDb();
    const [row] = await db.select({ bar: schema.userPrefs.bar }).from(schema.userPrefs).where(eq(schema.userPrefs.userId, userId)).limit(1);
    return readPrefs(row?.bar, role);
  } catch (err) {
    console.error("bar prefs: couldn't load", err instanceof Error ? err.message : err);
    return readPrefs(undefined, role);
  }
}

/** Everything the tiles show, for one person, in one round of queries. */
export async function getBarData(
  user: { id: string; name: string },
  chase: Chase,
  counts: { newLeads: number; pendingHandovers: number },
): Promise<BarData> {
  const db = await getDb();
  const q = quarterOf();
  const today = todayIso();
  const mine = or(eq(schema.deals.ownerId, user.id), eq(schema.deals.closedById, user.id));
  const open = notInArray(schema.deals.stage, ["Won", "Lost"]);
  const pkr = sql<number>`coalesce(sum(${schema.deals.value} * ${schema.deals.fxRate}), 0)::float8`;

  const [[signed], [openRow], [due], [rem]] = await Promise.all([
    db
      .select({ v: pkr })
      .from(schema.deals)
      .where(and(mine, eq(schema.deals.stage, "Won"), gte(schema.deals.wonAt, q.start), lt(schema.deals.wonAt, q.end))),
    db
      .select({ n: sql<number>`count(*)::int`, v: pkr })
      .from(schema.deals)
      .where(and(eq(schema.deals.ownerId, user.id), open)),
    db
      .select({
        today: sql<number>`count(*) filter (where ${schema.deals.nextStepDue} = ${today})::int`,
        late: sql<number>`count(*) filter (where ${schema.deals.nextStepDue} < ${today})::int`,
      })
      .from(schema.deals)
      .where(and(eq(schema.deals.ownerId, user.id), open, lte(schema.deals.nextStepDue, today))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.notes)
      .where(and(eq(schema.notes.userId, user.id), eq(schema.notes.kind, "reminder"), isNull(schema.notes.doneAt), lte(schema.notes.remindAt, new Date())))
      .catch(() => [{ n: 0 }]),
  ]);

  return {
    firstName: user.name.trim().split(/\s+/)[0] || user.name,
    quarter: { label: chase.quarter.label, week: chase.quarter.week, weeks: chase.quarter.weeks, weeksLeft: chase.weeksLeft },
    team: { target: chase.target, scored: chase.scored, runRate: chase.runRate, requiredRate: chase.requiredRate, needed: chase.needed },
    mine: { signed: Number(signed?.v ?? 0), openCount: Number(openRow?.n ?? 0), openPkr: Number(openRow?.v ?? 0), dueToday: Number(due?.today ?? 0), late: Number(due?.late ?? 0) },
    newLeads: counts.newLeads,
    pendingHandovers: counts.pendingHandovers,
    remindersDue: Number(rem?.n ?? 0),
  };
}
