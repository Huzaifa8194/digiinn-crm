import "server-only";
import { and, asc, eq, gte, inArray, isNull, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Role } from "@/lib/auth/rbac";
import { can } from "@/lib/auth/rbac";
import { addWorkingDays, karachiDate, REGIONS, workingMs } from "@/app/(app)/leads/_ui/clock";
import type { Ball } from "@/lib/stages";
import { oversBy } from "./accounts";

const CLOSED = ["Won", "Lost"];
const DAY = 86_400_000;

/** Monday and Sunday (YYYY-MM-DD) of the Karachi week containing `now`. */
export function weekBounds(now: Date) {
  const today = karachiDate(now);
  const d = new Date(today + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  const mon = new Date(d.getTime() - back * DAY);
  const sun = new Date(mon.getTime() + 6 * DAY);
  return { mon: mon.toISOString().slice(0, 10), sun: sun.toISOString().slice(0, 10) };
}

export type NextStepItem = {
  key: string;
  entity: "deal" | "account";
  id: string;
  ref: string | null;
  title: string;
  account: string;
  nextStep: string;
  due: string;
  balls: Ball[];
};

export async function getToday(user: { id: string; role: Role }, now = new Date()) {
  const db = await getDb();
  const today = karachiDate(now);
  const in30 = karachiDate(now, 30);
  const back30 = karachiDate(now, -30);
  const { mon, sun } = weekBounds(now);
  const D = schema.deals;
  const A = schema.accounts;
  const L = schema.leads;
  const salesSide = can(user.role, "leads");

  const [dealSteps, accountSteps, leads, unassigned, handovers, week, renewals] = await Promise.all([
    db
      .select({ id: D.id, ref: D.ref, title: D.title, account: A.name, nextStep: D.nextStep, due: D.nextStepDue })
      .from(D)
      .innerJoin(A, eq(A.id, D.accountId))
      .where(and(eq(D.ownerId, user.id), notInArray(D.stage, CLOSED), lte(D.nextStepDue, today), ne(D.nextStep, "")))
      .orderBy(asc(D.nextStepDue)),
    db
      .select({ id: A.id, title: A.name, nextStep: A.nextStep, due: A.nextStepDue })
      .from(A)
      .where(and(or(eq(A.ownerId, user.id), eq(A.salesOwnerId, user.id)), lte(A.nextStepDue, today), ne(A.nextStep, "")))
      .orderBy(asc(A.nextStepDue)),
    salesSide
      ? db
          .select({
            id: L.id,
            kind: L.kind,
            name: L.name,
            email: L.email,
            company: L.company,
            country: L.country,
            interest: L.interest,
            product: L.product,
            status: L.status,
            receivedAt: L.receivedAt,
            firstTouchAt: L.firstTouchAt,
          })
          .from(L)
          .where(and(eq(L.ownerId, user.id), isNull(L.firstTouchAt), inArray(L.status, ["new", "contacted", "qualified"])))
          .orderBy(asc(L.receivedAt))
      : Promise.resolve([]),
    salesSide
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(L)
          .where(and(isNull(L.ownerId), isNull(L.firstTouchAt), eq(L.status, "new")))
          .then((r) => Number(r[0]?.n ?? 0))
      : Promise.resolve(0),
    db
      .select({
        id: D.id,
        ref: D.ref,
        title: D.title,
        account: A.name,
        wonAt: D.wonAt,
        handoverDue: D.handoverDue,
        ownerName: schema.users.name,
        submittedAt: schema.handovers.submittedAt,
      })
      .from(D)
      .innerJoin(A, eq(A.id, D.accountId))
      .leftJoin(schema.users, eq(schema.users.id, D.ownerId))
      .leftJoin(schema.handovers, eq(schema.handovers.dealId, D.id))
      .where(and(eq(D.handover, "pending"), user.role === "sales" ? eq(D.ownerId, user.id) : user.role === "delivery" || user.role === "admin" ? undefined : sql`false`))
      .orderBy(asc(D.handoverDue)),
    db
      .select({
        engagementId: schema.engagements.id,
        ref: schema.engagements.ref,
        title: schema.engagements.title,
        state: schema.engagements.state,
        account: A.name,
        windowStart: schema.engagements.windowStart,
        windowEnd: schema.engagements.windowEnd,
        role: schema.assignments.role,
        start: schema.assignments.startDate,
        end: schema.assignments.endDate,
        daysPerWeek: schema.assignments.daysPerWeek,
      })
      .from(schema.assignments)
      .innerJoin(schema.engagements, eq(schema.engagements.id, schema.assignments.engagementId))
      .innerJoin(A, eq(A.id, schema.engagements.accountId))
      .where(and(eq(schema.assignments.userId, user.id), lte(schema.assignments.startDate, sun), gte(schema.assignments.endDate, mon)))
      .orderBy(asc(schema.assignments.startDate)),
    db
      .select({ id: A.id, name: A.name, kind: A.kind, renewalDate: A.renewalDate, health: A.health, healthNote: A.healthNote, nextStep: A.nextStep })
      .from(A)
      .where(and(or(eq(A.ownerId, user.id), eq(A.salesOwnerId, user.id)), gte(A.renewalDate, back30), lte(A.renewalDate, in30)))
      .orderBy(asc(A.renewalDate)),
  ]);

  const [dealOvers, accountOvers] = await Promise.all([
    oversBy("deal", dealSteps.map((d) => d.id)),
    oversBy("account", accountSteps.map((a) => a.id)),
  ]);

  const steps: NextStepItem[] = [
    ...dealSteps.map((d) => ({
      key: "d" + d.id,
      entity: "deal" as const,
      id: d.id,
      ref: d.ref,
      title: d.title,
      account: d.account,
      nextStep: d.nextStep,
      due: d.due!,
      balls: dealOvers.get(d.id) ?? [],
    })),
    ...accountSteps.map((a) => ({
      key: "a" + a.id,
      entity: "account" as const,
      id: a.id,
      ref: null,
      title: a.title,
      account: a.title,
      nextStep: a.nextStep,
      due: a.due!,
      balls: accountOvers.get(a.id) ?? [],
    })),
  ].sort((x, y) => x.due.localeCompare(y.due));

  // Handover clock: 3 working days (Pakistan week) from the win, unless the deal carries its own due time.
  const handoverRows = handovers.map((h) => {
    const due = h.handoverDue ?? (h.wonAt ? addWorkingDays(h.wonAt, 3, REGIONS.pk) : null);
    const leftMs = due ? workingMs(now, due, REGIONS.pk) : null;
    const overdue = !!due && due.getTime() < now.getTime();
    return { ...h, due, leftMs, overdue };
  });

  return {
    today,
    overdue: steps.filter((s) => s.due < today),
    dueToday: steps.filter((s) => s.due === today),
    leads,
    unassigned,
    handovers: handoverRows,
    week: { mon, sun, rows: week },
    renewals,
  };
}
