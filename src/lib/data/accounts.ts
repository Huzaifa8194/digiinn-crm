import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNotNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/db";
import type { Role } from "@/lib/auth/rbac";
import { can } from "@/lib/auth/rbac";
import { THREAD, dealThread, engThread, type Ball, type DealType, type EngType, type ThreadStage } from "@/lib/stages";
import { toPkr } from "@/lib/format";
import { likeTerm, STATUS_LABEL, TOUCH_LABEL, type LeadStatus } from "./leads";

export type Viewer = { id: string; role: Role };
export type AccountKind = "client" | "prospect" | "partner";
export const ACCOUNT_KINDS: AccountKind[] = ["client", "prospect", "partner"];
export const KIND_NAME: Record<AccountKind, string> = { client: "Client", prospect: "Prospect", partner: "Partner" };
export const KIND_TITLE: Record<AccountKind, string> = {
  client: "Client: a company we've done paid work for.",
  prospect: "Prospect: a company that might buy from us, with no signed work yet.",
  partner: "Partner: a company that sells or recommends our work to others.",
};

export const CONTACT_ROLES = ["technical", "emergency", "report_recipient", "approver", "auth_signer", "procurement", "ciso"] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];
/** Plain names for what a person at the client does for us. */
export const ROLE_LABEL: Record<ContactRole, string> = {
  technical: "Technical",
  emergency: "Emergency 24/7",
  report_recipient: "Gets reports",
  approver: "Approves",
  auth_signer: "Signs permission",
  procurement: "Buying",
  ciso: "Security head",
};
export const ROLE_HINT: Record<ContactRole, string> = {
  technical: "Our testers' day-to-day technical contact.",
  emergency: "Who we call, day or night, if testing causes a problem.",
  report_recipient: "Receives the final report. Reports are confidential, so keep this list short.",
  approver: "Approves proposals, scope or changes on the client's side.",
  auth_signer: "Signs the written permission that makes security testing legal. No signature, no testing.",
  procurement: "Handles purchase orders, invoices and contracts.",
  ciso: "The client's head of information security (CISO).",
};

/** Health in words: how the client feels about working with us. Colour is never shown alone. */
export const HEALTH_WORD = { green: "Happy", amber: "Needs attention", red: "Unhappy" } as const;
export const HEALTH_HINT = {
  green: "No worries: the client is happy and things are on track.",
  amber: "Something is slipping (a late reply, a complaint, a delayed payment). Keep an eye on it.",
  red: "The client is upset or might leave. Act now and tell the account manager.",
} as const;

/** The client's journey, in plain words, for the "Where this client is" stepper. */
export const THREAD_PLAIN: Record<ThreadStage, string> = {
  signal: "First contact",
  qualify: "Checking fit",
  scope: "Proposal",
  won: "Signed",
  engage: "Work underway",
  report: "Report sent",
  retest: "Re-check",
  renew: "Renewal",
};

const CLOSED = ["Won", "Lost"];

/** Engagement ids the viewer works on: assigned through `assignments`, or the engagement lead. */
async function myEngagementIds(userId: string) {
  const db = await getDb();
  return db
    .select({ id: schema.engagements.id })
    .from(schema.engagements)
    .where(
      or(
        eq(schema.engagements.leadUserId, userId),
        inArray(schema.engagements.id, db.select({ id: schema.assignments.engagementId }).from(schema.assignments).where(eq(schema.assignments.userId, userId))),
      ),
    );
}

/** Delivery sees only accounts they manage or have engagements on; sales and admin see all. */
async function scopeFor(viewer: Viewer): Promise<SQL | undefined> {
  if (viewer.role !== "delivery") return undefined;
  const db = await getDb();
  const engAccounts = db
    .select({ id: schema.engagements.accountId })
    .from(schema.engagements)
    .where(
      or(
        eq(schema.engagements.leadUserId, viewer.id),
        inArray(schema.engagements.id, db.select({ id: schema.assignments.engagementId }).from(schema.assignments).where(eq(schema.assignments.userId, viewer.id))),
      ),
    );
  return or(eq(schema.accounts.ownerId, viewer.id), inArray(schema.accounts.id, engAccounts));
}

function searchFor(q: string): SQL | undefined {
  if (!q) return undefined;
  const t = likeTerm(q);
  const A = schema.accounts;
  return or(ilike(A.name, t), ilike(A.city, t), ilike(A.country, t), ilike(A.industry, t));
}

/** Last six balls per key (account or deal), oldest → newest. */
export async function oversBy(col: "account" | "deal", ids: string[]): Promise<Map<string, Ball[]>> {
  const out = new Map<string, Ball[]>();
  if (!ids.length) return out;
  const db = await getDb();
  const T = schema.touches;
  const key = col === "account" ? T.accountId : T.dealId;
  const ranked = db
    .select({
      key: sql<string>`${key}`.as("k"),
      ball: T.ball,
      at: T.at,
      rn: sql<number>`row_number() over (partition by ${key} order by ${T.at} desc)`.as("rn"),
    })
    .from(T)
    .where(and(inArray(key, ids), isNotNull(T.ball)))
    .as("ranked");
  const rows = await db.select().from(ranked).where(lte(ranked.rn, 6)).orderBy(asc(ranked.at));
  for (const r of rows) {
    if (!r.ball) continue;
    const list = out.get(r.key) ?? [];
    list.push(r.ball as Ball);
    out.set(r.key, list);
  }
  return out;
}

export async function accountKindCounts(viewer: Viewer, q: string): Promise<Record<AccountKind | "all", number>> {
  const db = await getDb();
  const where = [await scopeFor(viewer), searchFor(q)].filter(Boolean) as SQL[];
  const rows = await db
    .select({ kind: schema.accounts.kind, n: sql<number>`count(*)::int` })
    .from(schema.accounts)
    .where(where.length ? and(...where) : undefined)
    .groupBy(schema.accounts.kind);
  const out = { client: 0, prospect: 0, partner: 0, all: 0 };
  for (const r of rows) {
    out[r.kind] = Number(r.n);
    out.all += Number(r.n);
  }
  return out;
}

export type AccountRow = Awaited<ReturnType<typeof listAccounts>>[number];

export async function listAccounts(viewer: Viewer, opts: { kind: AccountKind | "all"; q: string }) {
  const db = await getDb();
  const A = schema.accounts;
  const am = alias(schema.users, "am");
  const so = alias(schema.users, "so");
  const where = [await scopeFor(viewer), searchFor(opts.q), opts.kind === "all" ? undefined : eq(A.kind, opts.kind)].filter(Boolean) as SQL[];
  const rows = await db
    .select({
      id: A.id,
      name: A.name,
      kind: A.kind,
      industry: A.industry,
      city: A.city,
      country: A.country,
      health: A.health,
      healthNote: A.healthNote,
      renewalDate: A.renewalDate,
      nextAuditFramework: A.nextAuditFramework,
      nextAuditDate: A.nextAuditDate,
      ownerName: am.name,
      salesOwnerName: so.name,
    })
    .from(A)
    .leftJoin(am, eq(am.id, A.ownerId))
    .leftJoin(so, eq(so.id, A.salesOwnerId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(A.name))
    .limit(500);

  const ids = rows.map((r) => r.id);
  const [open, overs] = await Promise.all([
    ids.length
      ? db
          .select({ accountId: schema.deals.accountId, value: schema.deals.value, fx: schema.deals.fxRate })
          .from(schema.deals)
          .where(and(inArray(schema.deals.accountId, ids), notInArray(schema.deals.stage, CLOSED)))
      : Promise.resolve([] as { accountId: string; value: string; fx: string }[]),
    oversBy("account", ids),
  ]);
  const agg = new Map<string, { n: number; pkr: number }>();
  for (const d of open) {
    const a = agg.get(d.accountId) ?? { n: 0, pkr: 0 };
    a.n += 1;
    a.pkr += toPkr(d.value, d.fx);
    agg.set(d.accountId, a);
  }
  return rows.map((r) => ({ ...r, openDeals: agg.get(r.id)?.n ?? 0, openPkr: agg.get(r.id)?.pkr ?? 0, balls: overs.get(r.id) ?? [] }));
}

export async function canSeeAccount(viewer: Viewer, id: string): Promise<boolean> {
  const db = await getDb();
  const scope = await scopeFor(viewer);
  const [row] = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(scope ? and(eq(schema.accounts.id, id), scope) : eq(schema.accounts.id, id))
    .limit(1);
  return !!row;
}

/** Active people, for owner pickers. */
export async function activePeople() {
  const db = await getDb();
  return db
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(eq(schema.users.active, true))
    .orderBy(asc(schema.users.name));
}

export type AccountDetail = NonNullable<Awaited<ReturnType<typeof getAccountDetail>>>;

export async function getAccountDetail(viewer: Viewer, id: string) {
  if (!(await canSeeAccount(viewer, id))) return null;
  const db = await getDb();
  const A = schema.accounts;
  const am = alias(schema.users, "am");
  const so = alias(schema.users, "so");
  const [acc] = await db
    .select({ a: A, ownerName: am.name, salesOwnerName: so.name })
    .from(A)
    .leftJoin(am, eq(am.id, A.ownerId))
    .leftJoin(so, eq(so.id, A.salesOwnerId))
    .where(eq(A.id, id))
    .limit(1);
  if (!acc) return null;

  const D = schema.deals;
  const E = schema.engagements;
  const lu = alias(schema.users, "lu");
  const [deals, engagements, mine, partnerDeals] = await Promise.all([
    db
      .select({
        id: D.id,
        ref: D.ref,
        title: D.title,
        type: D.type,
        line: D.line,
        product: D.product,
        stage: D.stage,
        call: D.call,
        value: D.value,
        currency: D.currency,
        fxRate: D.fxRate,
        nextStep: D.nextStep,
        nextStepDue: D.nextStepDue,
        handover: D.handover,
        ownerName: schema.users.name,
      })
      .from(D)
      .leftJoin(schema.users, eq(schema.users.id, D.ownerId))
      .where(eq(D.accountId, id))
      .orderBy(desc(D.updatedAt)),
    db
      .select({
        id: E.id,
        ref: E.ref,
        title: E.title,
        type: E.type,
        state: E.state,
        windowStart: E.windowStart,
        windowEnd: E.windowEnd,
        leadName: lu.name,
      })
      .from(E)
      .leftJoin(lu, eq(lu.id, E.leadUserId))
      .where(eq(E.accountId, id))
      .orderBy(desc(E.createdAt)),
    viewer.role === "delivery" ? myEngagementIds(viewer.id) : Promise.resolve([] as { id: string }[]),
    acc.a.kind === "partner"
      ? db
          .select({ id: D.id, ref: D.ref, title: D.title, stage: D.stage, createdAt: D.createdAt, client: A.name })
          .from(D)
          .innerJoin(A, eq(A.id, D.accountId))
          .where(eq(D.partnerAccountId, id))
          .orderBy(desc(D.createdAt))
      : Promise.resolve([]),
  ]);

  const myEng = new Set(mine.map((m) => m.id));
  const engagedHere = engagements.some((e) => myEng.has(e.id));
  // Delivery: the account manager who owns the account, or anyone working on one of its engagements.
  const seeContacts =
    can(viewer.role, "contactsAll") || (viewer.role === "delivery" && (engagedHere || acc.a.ownerId === viewer.id));

  const openDeals = deals.filter((d) => !CLOSED.includes(d.stage));
  const [contacts, dealOvers, accountOvers, activity] = await Promise.all([
    seeContacts
      ? db.select().from(schema.contacts).where(eq(schema.contacts.accountId, id)).orderBy(asc(schema.contacts.name))
      : Promise.resolve(null),
    oversBy("deal", openDeals.map((d) => d.id)),
    oversBy("account", [id]),
    accountActivity(id, deals, engagements),
  ]);

  // Where the account's most advanced live record sits on the Signal → Renew thread.
  let furthest: { idx: number; label: string } | null = null;
  const consider = (t: ThreadStage, label: string) => {
    const idx = THREAD.indexOf(t);
    if (!furthest || idx > furthest.idx) furthest = { idx, label };
  };
  for (const d of deals) if (d.stage !== "Lost") consider(dealThread(d.type as DealType, d.stage), `deal ${d.ref} “${d.title}” is at “${d.stage}”`);
  for (const e of engagements) consider(engThread(e.type as EngType, e.state), `project ${e.ref} “${e.title}” is at “${e.state}”`);

  return {
    account: acc.a,
    ownerName: acc.ownerName,
    salesOwnerName: acc.salesOwnerName,
    openDeals: openDeals.map((d) => ({ ...d, balls: dealOvers.get(d.id) ?? [] })),
    closedDeals: deals.filter((d) => CLOSED.includes(d.stage)),
    engagements: engagements.map((e) => ({
      ...e,
      canOpen: viewer.role === "admin" || (viewer.role === "delivery" && myEng.has(e.id)),
    })),
    contacts,
    partnerDeals,
    activity,
    balls: accountOvers.get(id) ?? [],
    thread: furthest as { idx: number; label: string } | null,
  };
}

async function accountActivity(
  accountId: string,
  deals: { id: string; ref: string }[],
  engagements: { id: string; ref: string }[],
) {
  const db = await getDb();
  const [touches, events] = await Promise.all([
    db
      .select({ at: schema.touches.at, kind: schema.touches.kind, ball: schema.touches.ball, note: schema.touches.note, dealId: schema.touches.dealId, by: schema.users.name })
      .from(schema.touches)
      .leftJoin(schema.users, eq(schema.users.id, schema.touches.userId))
      .where(eq(schema.touches.accountId, accountId))
      .orderBy(desc(schema.touches.at))
      .limit(60),
    db
      .select({ at: schema.stageEvents.at, type: schema.stageEvents.entityType, entityId: schema.stageEvents.entityId, from: schema.stageEvents.fromStage, to: schema.stageEvents.toStage, by: schema.users.name })
      .from(schema.stageEvents)
      .leftJoin(schema.users, eq(schema.users.id, schema.stageEvents.byId))
      .where(eq(schema.stageEvents.accountId, accountId))
      .orderBy(desc(schema.stageEvents.at))
      .limit(60),
  ]);
  const refs = new Map<string, string>([...deals.map((d) => [d.id, d.ref] as const), ...engagements.map((e) => [e.id, e.ref] as const)]);
  type Item = { at: Date; kind: "touch" | "stage"; ball: Ball | null; title: string; ref: string | null; note: string; by: string | null };
  const items: Item[] = [
    ...touches.map((t) => ({
      at: t.at,
      kind: "touch" as const,
      ball: (t.ball as Ball | null) ?? null,
      title: TOUCH_LABEL[t.kind] ?? t.kind,
      ref: t.dealId ? (refs.get(t.dealId) ?? null) : null,
      note: t.note,
      by: t.by,
    })),
    ...events.map((e) => ({
      at: e.at,
      kind: "stage" as const,
      ball: null,
      title:
        e.type === "lead"
          ? `Website enquiry: ${STATUS_LABEL[e.to as LeadStatus] ?? e.to}`
          : e.type === "account"
            ? `Changed from ${e.from ?? "new"} to ${e.to}`
            : e.from
              ? `Moved from “${e.from}” to “${e.to}”`
              : `Started at “${e.to}”`,
      ref: refs.get(e.entityId) ?? null,
      note: "",
      by: e.by,
    })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 60);
}

