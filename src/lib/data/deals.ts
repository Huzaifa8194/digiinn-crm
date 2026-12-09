import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNotNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, schema, type DB } from "@/db";
import { PIPELINES, LOST, type Ball, type DealType, type Line } from "@/lib/stages";
import { daysFrom, toPkr } from "@/lib/format";
import type { Packet } from "@/app/(app)/deals/rules";

/* ---------- shared helpers ---------- */

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Exec = DB | Tx;

export const CLOSED_STAGES = ["Won", LOST];
export const isOpenStage = (stage: string) => !CLOSED_STAGES.includes(stage);

/** Next sequential ref: DL-0161, EN-0037. Reads the current maximum, so call inside the writing transaction. */
export async function nextRef(db: Exec, prefix: "DL" | "EN"): Promise<string> {
  const table = prefix === "DL" ? schema.deals : schema.engagements;
  const [row] = await db
    .select({ max: sql<number | null>`max(cast(substring(${table.ref} from ${`^${prefix}-([0-9]+)$`}) as integer))` })
    .from(table);
  const n = (row?.max ?? 0) + 1;
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);

/**
 * A deal has stalled when its last two balls are "W" or "." (gone quiet / no reply),
 * or its next step is more than 3 days overdue. Returns days stalled, or null.
 */
export function stalledDays(balls: { ball: Ball; at: Date }[], nextStepDue: string | null, open: boolean, now = new Date()): number | null {
  if (!open) return null;
  const quietBall = (b: Ball) => b === "W" || b === ".";
  const last2 = balls.slice(-2);
  const quiet = last2.length === 2 && last2.every((b) => quietBall(b.ball));
  const overdue = nextStepDue ? Math.max(0, -(daysFrom(nextStepDue, now) ?? 0)) : 0;
  if (!quiet && overdue <= 3) return null;
  let sinceProgress = 0;
  if (quiet) {
    const lastGood = [...balls].reverse().find((b) => !quietBall(b.ball));
    const from = lastGood?.at ?? balls[0].at;
    sinceProgress = Math.max(0, -(daysFrom(from, now) ?? 0));
  }
  return Math.max(sinceProgress, overdue);
}

/* ---------- Pipeline ---------- */

export const SORTS = ["account", "deal", "line", "value", "call", "stage", "trigger", "next", "owner"] as const;
export type SortKey = (typeof SORTS)[number];

export type PipelineFilter = {
  q?: string;
  type?: DealType;
  owner?: string;
  line?: Line;
  calls?: ("commit" | "best" | "pipeline")[];
  closed?: boolean;
  sort: SortKey;
  dir: "asc" | "desc";
};

export type PipelineRow = Awaited<ReturnType<typeof listPipeline>>["rows"][number];

export async function listPipeline(f: PipelineFilter, now = new Date()) {
  const db = await getDb();
  const d = schema.deals;
  const a = schema.accounts;
  const owner = alias(schema.users, "owner");

  const conds: SQL[] = [];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    conds.push(
      or(
        ilike(a.name, like),
        ilike(d.title, like),
        ilike(d.ref, like),
        ilike(d.product, like),
        ilike(d.triggerFramework, like),
        ilike(d.nextStep, like),
        ilike(a.city, like),
      )!,
    );
  }
  if (f.owner) conds.push(eq(d.ownerId, f.owner));
  if (f.line) conds.push(eq(d.line, f.line));
  if (f.calls?.length) conds.push(inArray(d.call, f.calls));
  if (!f.closed) {
    // Open deals, plus wins Delivery hasn't accepted yet: they still need someone to act.
    conds.push(or(notInArray(d.stage, CLOSED_STAGES), and(eq(d.stage, "Won"), inArray(d.handover, ["pending", "rejected"])))!);
  }

  const raw = await db
    .select({
      id: d.id,
      ref: d.ref,
      title: d.title,
      type: d.type,
      line: d.line,
      product: d.product,
      stage: d.stage,
      call: d.call,
      value: d.value,
      currency: d.currency,
      fxRate: d.fxRate,
      triggerKind: d.triggerKind,
      triggerFramework: d.triggerFramework,
      triggerDeadline: d.triggerDeadline,
      nextStep: d.nextStep,
      nextStepDue: d.nextStepDue,
      handover: d.handover,
      wonAt: d.wonAt,
      accountId: a.id,
      accountName: a.name,
      city: a.city,
      industry: a.industry,
      ownerId: owner.id,
      ownerName: owner.name,
    })
    .from(d)
    .innerJoin(a, eq(a.id, d.accountId))
    .leftJoin(owner, eq(owner.id, d.ownerId))
    .where(conds.length ? and(...conds) : undefined);

  const counts: Record<DealType | "all", number> = { all: raw.length, service: 0, tender: 0, product: 0, partner: 0 };
  for (const r of raw) counts[r.type]++;

  const scoped = f.type ? raw.filter((r) => r.type === f.type) : raw;
  const ids = scoped.map((r) => r.id);
  const touches = ids.length
    ? await db
        .select({ dealId: schema.touches.dealId, ball: schema.touches.ball, at: schema.touches.at })
        .from(schema.touches)
        .where(and(inArray(schema.touches.dealId, ids), isNotNull(schema.touches.ball)))
        .orderBy(asc(schema.touches.at))
    : [];
  const byDeal = new Map<string, { ball: Ball; at: Date }[]>();
  for (const t of touches) {
    if (!t.dealId || !t.ball) continue;
    const list = byDeal.get(t.dealId) ?? [];
    list.push({ ball: t.ball, at: t.at });
    byDeal.set(t.dealId, list);
  }

  const rows = scoped.map((r) => {
    const balls = byDeal.get(r.id) ?? [];
    const open = isOpenStage(r.stage);
    return {
      ...r,
      value: Number(r.value),
      pkr: toPkr(r.value, r.fxRate),
      open,
      balls: balls.slice(-6).map((b) => b.ball),
      stalled: stalledDays(balls, r.nextStepDue, open, now),
    };
  });

  const callRank = { commit: 0, best: 1, pipeline: 2 } as const;
  const stageRank = (t: DealType, s: string) => (s === LOST ? 99 : PIPELINES[t].findIndex((p) => p.stage === s));
  const dateKey = (s: string | null) => (s ? Date.parse(s) : Number.POSITIVE_INFINITY);
  const key = (r: (typeof rows)[number]): number | string => {
    switch (f.sort) {
      case "account":
        return r.accountName.toLowerCase();
      case "deal":
        return r.title.toLowerCase();
      case "line":
        return r.line;
      case "call":
        return callRank[r.call];
      case "stage":
        return stageRank(r.type, r.stage);
      case "trigger":
        return dateKey(r.triggerDeadline);
      case "next":
        return dateKey(r.nextStepDue);
      case "owner":
        return (r.ownerName ?? "~").toLowerCase();
      default:
        return r.pkr;
    }
  };
  const sign = f.dir === "asc" ? 1 : -1;
  rows.sort((x, y) => {
    const a1 = key(x);
    const b1 = key(y);
    if (a1 < b1) return -sign;
    if (a1 > b1) return sign;
    return y.pkr - x.pkr;
  });

  return { rows, counts };
}

/** People who can own a deal: active sales and admins. */
export async function listDealOwners() {
  const db = await getDb();
  return db
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(and(eq(schema.users.active, true), inArray(schema.users.role, ["sales", "admin"])))
    .orderBy(asc(schema.users.name));
}

/** Wins waiting on Delivery's 3-working-day clock. */
export async function listHandoverPending() {
  const db = await getDb();
  const d = schema.deals;
  return db
    .select({
      id: d.id,
      title: d.title,
      value: d.value,
      currency: d.currency,
      fxRate: d.fxRate,
      wonAt: d.wonAt,
      handoverDue: d.handoverDue,
      account: schema.accounts.name,
      submittedAt: schema.handovers.submittedAt,
    })
    .from(d)
    .innerJoin(schema.accounts, eq(schema.accounts.id, d.accountId))
    .leftJoin(schema.handovers, eq(schema.handovers.dealId, d.id))
    .where(and(eq(d.stage, "Won"), eq(d.handover, "pending")))
    .orderBy(asc(d.handoverDue));
}

/* ---------- One deal ---------- */

export type DealDetail = NonNullable<Awaited<ReturnType<typeof getDeal>>>;

export async function getDeal(id: string) {
  const db = await getDb();
  const d = schema.deals;
  const owner = alias(schema.users, "owner");
  const sourced = alias(schema.users, "sourced");
  const closed = alias(schema.users, "closed");
  const partner = alias(schema.accounts, "partner");

  const [row] = await db
    .select({
      deal: d,
      account: {
        id: schema.accounts.id,
        name: schema.accounts.name,
        city: schema.accounts.city,
        country: schema.accounts.country,
        industry: schema.accounts.industry,
        kind: schema.accounts.kind,
      },
      ownerName: owner.name,
      sourcedName: sourced.name,
      closedName: closed.name,
      partnerName: partner.name,
    })
    .from(d)
    .innerJoin(schema.accounts, eq(schema.accounts.id, d.accountId))
    .leftJoin(owner, eq(owner.id, d.ownerId))
    .leftJoin(sourced, eq(sourced.id, d.sourcedById))
    .leftJoin(closed, eq(closed.id, d.closedById))
    .leftJoin(partner, eq(partner.id, d.partnerAccountId))
    .where(eq(d.id, id))
    .limit(1);
  if (!row) return null;

  const touchUser = alias(schema.users, "touch_user");
  const approver = alias(schema.users, "approver");
  const eventUser = alias(schema.users, "event_user");
  const submitter = alias(schema.users, "submitter");
  const decider = alias(schema.users, "decider");

  const [touches, proposals, events, packetRows, engagement] = await Promise.all([
    db
      .select({
        id: schema.touches.id,
        kind: schema.touches.kind,
        ball: schema.touches.ball,
        note: schema.touches.note,
        at: schema.touches.at,
        userId: schema.touches.userId,
        userName: touchUser.name,
      })
      .from(schema.touches)
      .leftJoin(touchUser, eq(touchUser.id, schema.touches.userId))
      .where(eq(schema.touches.dealId, id))
      .orderBy(desc(schema.touches.at)),
    db
      .select({ p: schema.proposals, approverName: approver.name })
      .from(schema.proposals)
      .leftJoin(approver, eq(approver.id, schema.proposals.approvedById))
      .where(eq(schema.proposals.dealId, id))
      .orderBy(desc(schema.proposals.version)),
    db
      .select({
        id: schema.stageEvents.id,
        fromStage: schema.stageEvents.fromStage,
        toStage: schema.stageEvents.toStage,
        at: schema.stageEvents.at,
        byName: eventUser.name,
      })
      .from(schema.stageEvents)
      .leftJoin(eventUser, eq(eventUser.id, schema.stageEvents.byId))
      .where(and(eq(schema.stageEvents.entityType, "deal"), eq(schema.stageEvents.entityId, id)))
      .orderBy(desc(schema.stageEvents.at), desc(schema.stageEvents.id)),
    db
      .select({ h: schema.handovers, submittedName: submitter.name, decidedName: decider.name })
      .from(schema.handovers)
      .leftJoin(submitter, eq(submitter.id, schema.handovers.submittedById))
      .leftJoin(decider, eq(decider.id, schema.handovers.decidedById))
      .where(eq(schema.handovers.dealId, id))
      .limit(1),
    db
      .select({ id: schema.engagements.id, ref: schema.engagements.ref, state: schema.engagements.state, type: schema.engagements.type })
      .from(schema.engagements)
      .where(eq(schema.engagements.dealId, id))
      .limit(1),
  ]);

  const ballsAsc = touches
    .filter((t): t is typeof t & { ball: Ball } => !!t.ball)
    .map((t) => ({ ball: t.ball, at: t.at }))
    .reverse();
  const open = isOpenStage(row.deal.stage);
  const packet = packetRows[0];

  return {
    ...row,
    open,
    pkr: toPkr(row.deal.value, row.deal.fxRate),
    balls: ballsAsc.slice(-6).map((b) => b.ball),
    stalled: stalledDays(ballsAsc, row.deal.nextStepDue, open),
    touches,
    proposals: proposals.map((p) => ({ ...p.p, approverName: p.approverName })),
    events,
    packet: packet
      ? {
          ...packet.h,
          data: (packet.h.data ?? {}) as Packet,
          submittedName: packet.submittedName,
          decidedName: packet.decidedName,
        }
      : null,
    engagement: engagement[0] ?? null,
  };
}

/* ---------- New deal form ---------- */

export async function getDealFormOptions() {
  const db = await getDb();
  const [accounts, owners] = await Promise.all([
    db
      .select({ id: schema.accounts.id, name: schema.accounts.name, city: schema.accounts.city, kind: schema.accounts.kind })
      .from(schema.accounts)
      .orderBy(asc(schema.accounts.name)),
    listDealOwners(),
  ]);
  return { accounts, partners: accounts.filter((a) => a.kind === "partner"), owners };
}
