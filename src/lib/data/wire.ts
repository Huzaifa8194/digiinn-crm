import "server-only";
import { inArray, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { THREAD, THREAD_LABEL, dealThread, engThread, LOST, type DealType, type EngType, type Line } from "../stages";
import { toPkr } from "../format";
import { quarterOf } from "./scoreboard";

/**
 * The Wire's payload: the whole quarter's history, sent once. The client re-scores it for any date.
 * Never carries contact details, findings or Go / No-Go data: only stage history, value and touch dates.
 */

/** One stage event: [epoch ms, thread index (−1 = lost), the record's own stage or state name]. */
export type WireEvent = [number, number, string];

export type WireRecord = {
  /** "d" = deal, "e" = engagement. */
  k: "d" | "e";
  /** Deal value in PKR (frozen FX); 0 for engagements. */
  v: number;
  ev: WireEvent[];
  /** Deals: epoch ms the deal was won, or null. */
  won: number | null;
  /** Deals: epoch ms the handover cleared the gate; null while pending / rejected / not won. */
  ho: number | null;
  /** Deals: index (in the same strand's recs) of the engagement delivering it, or −1. */
  eng: number;
};

export type WireStrand = {
  id: string;
  name: string;
  line: Line;
  ownerId: string | null;
  owner: string;
  nextStep: string;
  /** Renewal date as epoch ms (Karachi noon), or null. */
  renewal: number | null;
  recs: WireRecord[];
  /** Touch times (epoch ms), ascending. */
  touches: number[];
  /** Largest value this strand carries across the quarter, for a stable thickness scale. */
  peak: number;
};

export type WireData = {
  quarter: string;
  /** Karachi midnight that starts the quarter. */
  start: number;
  now: number;
  /** Whole days from quarter start to today (the scrubber's max). */
  days: number;
  strands: WireStrand[];
  owners: { id: string; name: string }[];
};

const ENG_LINE: Record<EngType, Line> = { pentest: "offensive", redteam: "offensive", grc: "grc", soc: "soc", licence: "product" };
const THREAD_BY_NAME = new Map<string, number>(THREAD.map((t, i) => [t, i]));

const kDate = (d: string) => new Date(d + "T12:00:00+05:00").getTime();

function karachiDayIndex(ms: number): number {
  // Karachi is UTC+5 all year (no DST), so a fixed offset is exact.
  return Math.floor((ms + 5 * 3_600_000) / 86_400_000);
}

export async function getWire(now = new Date()): Promise<WireData> {
  const db = await getDb();
  const q = quarterOf(now);

  const [accounts, deals, engagements, events, touches, handovers, users] = await Promise.all([
    db
      .select({
        id: schema.accounts.id,
        name: schema.accounts.name,
        ownerId: schema.accounts.ownerId,
        salesOwnerId: schema.accounts.salesOwnerId,
        nextStep: schema.accounts.nextStep,
        renewalDate: schema.accounts.renewalDate,
      })
      .from(schema.accounts),
    db
      .select({
        id: schema.deals.id,
        accountId: schema.deals.accountId,
        type: schema.deals.type,
        line: schema.deals.line,
        stage: schema.deals.stage,
        value: schema.deals.value,
        fx: schema.deals.fxRate,
        wonAt: schema.deals.wonAt,
        handover: schema.deals.handover,
        nextStep: schema.deals.nextStep,
        createdAt: schema.deals.createdAt,
        updatedAt: schema.deals.updatedAt,
      })
      .from(schema.deals),
    db
      .select({
        id: schema.engagements.id,
        accountId: schema.engagements.accountId,
        dealId: schema.engagements.dealId,
        type: schema.engagements.type,
        state: schema.engagements.state,
        createdAt: schema.engagements.createdAt,
      })
      .from(schema.engagements),
    db
      .select({
        entityType: schema.stageEvents.entityType,
        entityId: schema.stageEvents.entityId,
        toStage: schema.stageEvents.toStage,
        at: schema.stageEvents.at,
      })
      .from(schema.stageEvents)
      .where(inArray(schema.stageEvents.entityType, ["deal", "engagement", "account"])),
    db
      .select({ accountId: schema.touches.accountId, dealId: schema.touches.dealId, at: schema.touches.at })
      .from(schema.touches),
    db
      .select({ dealId: schema.handovers.dealId, decidedAt: schema.handovers.decidedAt })
      .from(schema.handovers)
      .where(isNotNull(schema.handovers.decidedAt)),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users),
  ]);

  const userName = new Map(users.map((u) => [u.id, u.name]));
  const decided = new Map(handovers.map((h) => [h.dealId, h.decidedAt!.getTime()]));

  const evBy = new Map<string, { to: string; at: number }[]>();
  for (const e of events) {
    const list = evBy.get(e.entityId) ?? [];
    list.push({ to: e.toStage, at: e.at.getTime() });
    evBy.set(e.entityId, list);
  }
  for (const list of evBy.values()) list.sort((a, b) => a.at - b.at);

  type Build = { recs: WireRecord[]; dealIdx: Map<string, number>; lineValue: Map<Line, number>; touches: number[]; nextStep: string; nextAt: number };
  const byAcct = new Map<string, Build>();
  const bucket = (id: string) => {
    let b = byAcct.get(id);
    if (!b) {
      b = { recs: [], dealIdx: new Map(), lineValue: new Map(), touches: [], nextStep: "", nextAt: 0 };
      byAcct.set(id, b);
    }
    return b;
  };

  const dealAcct = new Map<string, string>();
  for (const d of deals) {
    dealAcct.set(d.id, d.accountId);
    const b = bucket(d.accountId);
    const type = d.type as DealType;
    const pkr = toPkr(d.value, d.fx);
    const raw = evBy.get(d.id);
    // A deal recorded without history still shows: it entered its current stage when it was created.
    const ev: WireEvent[] = (raw?.length ? raw : [{ to: d.stage, at: d.createdAt.getTime() }]).map((e) => [
      e.at,
      e.to === LOST ? -1 : THREAD.indexOf(dealThread(type, e.to)),
      e.to,
    ]);
    const wonEv = ev.find((e) => e[2] === "Won");
    const won = d.wonAt?.getTime() ?? wonEv?.[0] ?? null;
    let ho: number | null = null;
    if (won !== null && d.stage !== LOST) {
      if (d.handover === "accepted") ho = decided.get(d.id) ?? won;
      else if (d.handover === "none") ho = won; // won before the gate existed, or no handover needed
    }
    b.dealIdx.set(d.id, b.recs.length);
    b.recs.push({ k: "d", v: pkr, ev, won, ho, eng: -1 });
    b.lineValue.set(d.line, (b.lineValue.get(d.line) ?? 0) + pkr);
    const last = d.updatedAt.getTime();
    if (d.stage !== LOST && d.nextStep && last >= b.nextAt) {
      b.nextStep = d.nextStep;
      b.nextAt = last;
    }
  }

  for (const e of engagements) {
    const b = bucket(e.accountId);
    const type = e.type as EngType;
    const raw = evBy.get(e.id);
    const ev: WireEvent[] = (raw?.length ? raw : [{ to: e.state, at: e.createdAt.getTime() }]).map((x) => [
      x.at,
      THREAD.indexOf(engThread(type, x.to)),
      x.to,
    ]);
    const idx = b.recs.length;
    b.recs.push({ k: "e", v: 0, ev, won: null, ho: null, eng: -1 });
    if (e.dealId) {
      const di = b.dealIdx.get(e.dealId);
      if (di !== undefined) b.recs[di].eng = idx;
    }
    if (!b.lineValue.size) b.lineValue.set(ENG_LINE[type], 0);
  }

  // Account-level stage events (e.g. a renewal opened on the account itself).
  for (const e of events) {
    if (e.entityType !== "account") continue;
    const ti = THREAD_BY_NAME.get(e.toStage.toLowerCase()) ?? THREAD.findIndex((t) => THREAD_LABEL[t] === e.toStage);
    if (ti < 0) continue;
    bucket(e.entityId).recs.push({ k: "e", v: 0, ev: [[e.at.getTime(), ti, e.toStage]], won: null, ho: null, eng: -1 });
  }

  for (const t of touches) {
    const acct = t.accountId ?? (t.dealId ? dealAcct.get(t.dealId) : undefined);
    if (!acct) continue;
    byAcct.get(acct)?.touches.push(t.at.getTime());
  }

  const strands: WireStrand[] = [];
  const ownerSet = new Map<string, string>();
  for (const a of accounts) {
    const b = byAcct.get(a.id);
    if (!b || !b.recs.length) continue;
    // Dominant service line = the line carrying the most deal value; engagements decide when there are no deals.
    let line: Line = "offensive";
    let best = -1;
    for (const [l, v] of b.lineValue) {
      if (v > best) {
        best = v;
        line = l;
      }
    }
    const ownerId = a.ownerId ?? a.salesOwnerId ?? null;
    const owner = ownerId ? (userName.get(ownerId) ?? "Unassigned") : "Unassigned";
    if (ownerId) ownerSet.set(ownerId, owner);
    const peak = b.recs.reduce((s, r) => s + (r.k === "d" && !r.ev.some((e) => e[1] < 0) ? r.v : 0), 0);
    strands.push({
      id: a.id,
      name: a.name,
      line,
      ownerId,
      owner,
      nextStep: a.nextStep || b.nextStep,
      renewal: a.renewalDate ? kDate(a.renewalDate) : null,
      recs: b.recs,
      touches: b.touches.sort((x, y) => x - y),
      peak,
    });
  }

  const start = q.start.getTime();
  return {
    quarter: q.label,
    start,
    now: now.getTime(),
    days: Math.max(0, karachiDayIndex(now.getTime()) - karachiDayIndex(start)),
    strands,
    owners: [...ownerSet].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)),
  };
}

