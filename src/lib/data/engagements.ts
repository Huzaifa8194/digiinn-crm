import "server-only";
import { and, asc, desc, eq, inArray, like, or, type SQL } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import { can, type Role } from "@/lib/auth/rbac";
import { LIFECYCLES, NEEDS_GO, NEEDS_HANDOVER, NEEDS_QA, type EngType, type Line } from "@/lib/stages";
import { dayNum, isoOf, isoWeek, mondayOf, todayIso, bookedInWeek, weeklyLoad, d1 } from "./bench";

type Viewer = { id: string; role: Role };

/* ----------------------------------------------------------------------------
   Vocabulary
   ---------------------------------------------------------------------------- */

export const TYPE_LABEL: Record<EngType, string> = {
  pentest: "Pentest",
  redteam: "Red team",
  grc: "GRC audit",
  soc: "Managed SOC",
  licence: "Licence",
};
export const TYPE_LINE: Record<EngType, Line> = {
  pentest: "offensive",
  redteam: "offensive",
  grc: "grc",
  soc: "soc",
  licence: "product",
};

export const TABS = [
  { key: "all", label: "All", types: ["pentest", "redteam", "grc", "soc", "licence"] },
  { key: "offensive", label: "Pentest & red team", types: ["pentest", "redteam"] },
  { key: "grc", label: "GRC", types: ["grc"] },
  { key: "soc", label: "Managed SOC", types: ["soc"] },
  { key: "licence", label: "Licences", types: ["licence"] },
] as const satisfies readonly { key: string; label: string; types: readonly EngType[] }[];
export type TabKey = (typeof TABS)[number]["key"];

export const isOffensive = (t: EngType) => t === "pentest" || t === "redteam";
/** States after testing has started (Go / No-Go is history by then). */
export const pastTesting = (t: EngType, state: string) => {
  const life = LIFECYCLES[t].map((s) => s.state);
  return isOffensive(t) && life.indexOf(state) > life.indexOf("Testing live");
};

export const ASSET_TYPES = ["URL", "IP range", "Hosts", "Mobile app", "API", "AD domain", "Cloud account", "Other"] as const;
export const APPROACHES = ["Black box", "Grey box", "White box"] as const;

/* ----------------------------------------------------------------------------
   Access
   ---------------------------------------------------------------------------- */

/** SQL filter for engagements a viewer may see in full. Admin: everything. Delivery: lead or assigned. */
function deliveryScope(db: DB, userId: string): SQL {
  return or(
    eq(schema.engagements.leadUserId, userId),
    inArray(
      schema.engagements.id,
      db.select({ id: schema.assignments.engagementId }).from(schema.assignments).where(eq(schema.assignments.userId, userId)),
    ),
  )!;
}

/** Does this viewer lead or hold an assignment on the engagement (or is admin)? */
export async function canWorkOn(user: Viewer, engagementId: string): Promise<{ ok: boolean; isLead: boolean }> {
  const db = await getDb();
  const [e] = await db
    .select({ lead: schema.engagements.leadUserId })
    .from(schema.engagements)
    .where(eq(schema.engagements.id, engagementId))
    .limit(1);
  if (!e) return { ok: false, isLead: false };
  if (user.role === "admin") return { ok: true, isLead: true };
  if (user.role !== "delivery") return { ok: false, isLead: false };
  const rows = await db
    .select({ role: schema.assignments.role })
    .from(schema.assignments)
    .where(and(eq(schema.assignments.engagementId, engagementId), eq(schema.assignments.userId, user.id)));
  const isLead = e.lead === user.id || rows.some((r) => r.role === "lead");
  return { ok: isLead || rows.length > 0, isLead };
}

/* ----------------------------------------------------------------------------
   Gates
   ---------------------------------------------------------------------------- */

export type GoCheck = { key: string; label: string; done: boolean; value: string; missing: string[] };

type GoFields = Pick<
  typeof schema.engagements.$inferSelect,
  "authSigner" | "authDate" | "sourceIps" | "whitelistConfirmed" | "credsInVault" | "emergencyContactId"
>;
type StopContact = { id: string; name: string; phone: string } | null;

/** The four Go / No-Go checks, each with what's recorded and what's missing. */
export function goChecks(e: GoFields, contact: StopContact): GoCheck[] {
  const authMissing = [
    !e.authSigner?.trim() && "Authorisation signer not recorded",
    !e.authDate && "Authorisation date not recorded",
  ].filter(Boolean) as string[];
  const ipMissing = [
    !e.sourceIps?.trim() && "Source IPs not recorded",
    !e.whitelistConfirmed && "Client hasn't confirmed the whitelist",
  ].filter(Boolean) as string[];
  const vaultMissing = e.credsInVault?.trim() ? [] : ["Vault reference for test credentials not recorded"];
  const stopMissing = !e.emergencyContactId || !contact
    ? ["Emergency stop contact not chosen"]
    : !contact.phone.trim()
      ? [`${contact.name} has no phone number on the account`]
      : [];
  return [
    {
      key: "auth",
      label: "Written authorisation",
      done: !authMissing.length,
      value: [e.authSigner, e.authDate].filter(Boolean).join(" · "),
      missing: authMissing,
    },
    {
      key: "ips",
      label: "Source IPs whitelisted",
      done: !ipMissing.length,
      value: e.sourceIps ? `${e.sourceIps}${e.whitelistConfirmed ? " · confirmed by client" : ""}` : "",
      missing: ipMissing,
    },
    { key: "vault", label: "Test credentials held in vault", done: !vaultMissing.length, value: e.credsInVault ?? "", missing: vaultMissing },
    {
      key: "stop",
      label: "Emergency stop contact",
      done: !stopMissing.length,
      value: contact ? `${contact.name}${contact.phone ? " · " + contact.phone : ""}` : "",
      missing: stopMissing,
    },
  ];
}

type QaFields = Pick<typeof schema.engagements.$inferSelect, "qaReviewer" | "signoffDate" | "passwordSeparate" | "reportRef">;

export function qaChecks(e: QaFields): GoCheck[] {
  return [
    { key: "qa", label: "QA reviewer", done: !!e.qaReviewer?.trim(), value: e.qaReviewer ?? "", missing: e.qaReviewer?.trim() ? [] : ["QA reviewer not named"] },
    { key: "signoff", label: "Sign-off date", done: !!e.signoffDate, value: e.signoffDate ?? "", missing: e.signoffDate ? [] : ["Sign-off date not recorded"] },
    {
      key: "pw",
      label: "Report password sent separately",
      done: e.passwordSeparate,
      value: e.passwordSeparate ? "Yes, by a separate channel" : "",
      missing: e.passwordSeparate ? [] : ["Report password not marked as sent separately"],
    },
    { key: "ref", label: "Report reference", done: !!e.reportRef?.trim(), value: e.reportRef ?? "", missing: e.reportRef?.trim() ? [] : ["Report reference not recorded"] },
  ];
}

/** Everything that stops an engagement entering `to`. Empty = allowed. */
export function gateMissing(
  e: GoFields & QaFields & { type: EngType; dealId: string | null },
  to: string,
  ctx: { handover: string | null; contact: StopContact },
): string[] {
  const out: string[] = [];
  if (NEEDS_HANDOVER.has(to) && e.dealId && ctx.handover !== "accepted") {
    out.push(
      ctx.handover === "rejected"
        ? "Handover packet was rejected; sales must resubmit it and delivery accept it"
        : "Handover packet not accepted by delivery yet",
    );
  }
  if (NEEDS_GO.has(to)) goChecks(e, ctx.contact).forEach((c) => out.push(...c.missing));
  if (NEEDS_QA.has(to)) qaChecks(e).forEach((c) => out.push(...c.missing));
  return out;
}

/* ----------------------------------------------------------------------------
   List
   ---------------------------------------------------------------------------- */

export type EngRow = {
  id: string;
  ref: string;
  account: string;
  accountId: string;
  title: string;
  type: EngType;
  state: string;
  windowStart: string | null;
  windowEnd: string | null;
  // delivery/admin only below
  lead?: string | null;
  reportDue?: string | null;
  deliveredAt?: string | null;
  contractEnd?: string | null;
  goLive?: string | null;
  goDone?: number;
  critHigh?: number;
  critical?: number;
  oldestDays?: number | null;
};

export type EngList = { rows: EngRow[]; counts: Record<TabKey, number>; detail: boolean; scopedToMe: boolean };

/** Days a finding has been exposed (today − reported). */
export const exposureDays = (reportedAt: string, today = todayIso()) => Math.max(0, dayNum(today) - dayNum(reportedAt));

export async function listEngagements(user: Viewer, opts: { tab: TabKey; mine: boolean }): Promise<EngList> {
  const db = await getDb();
  const detail = can(user.role, "engagementDetail");
  const conds: SQL[] = [];

  if (user.role === "delivery") conds.push(deliveryScope(db, user.id));
  else if (opts.mine && user.role === "admin") conds.push(deliveryScope(db, user.id));
  else if (opts.mine && user.role === "sales") {
    conds.push(
      or(
        inArray(
          schema.engagements.dealId,
          db
            .select({ id: schema.deals.id })
            .from(schema.deals)
            .where(or(eq(schema.deals.ownerId, user.id), eq(schema.deals.sourcedById, user.id), eq(schema.deals.closedById, user.id))),
        ),
        inArray(schema.engagements.accountId, db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.salesOwnerId, user.id))),
      )!,
    );
  }

  const base = await db
    .select({
      id: schema.engagements.id,
      ref: schema.engagements.ref,
      account: schema.accounts.name,
      accountId: schema.accounts.id,
      title: schema.engagements.title,
      type: schema.engagements.type,
      state: schema.engagements.state,
      windowStart: schema.engagements.windowStart,
      windowEnd: schema.engagements.windowEnd,
      lead: schema.users.name,
      reportDue: schema.engagements.reportDue,
      deliveredAt: schema.engagements.deliveredAt,
      contractEnd: schema.engagements.contractEnd,
      goLive: schema.engagements.goLive,
      authSigner: schema.engagements.authSigner,
      authDate: schema.engagements.authDate,
      sourceIps: schema.engagements.sourceIps,
      whitelistConfirmed: schema.engagements.whitelistConfirmed,
      credsInVault: schema.engagements.credsInVault,
      emergencyContactId: schema.engagements.emergencyContactId,
      stopName: schema.contacts.name,
      stopPhone: schema.contacts.phone,
    })
    .from(schema.engagements)
    .innerJoin(schema.accounts, eq(schema.accounts.id, schema.engagements.accountId))
    .leftJoin(schema.users, eq(schema.users.id, schema.engagements.leadUserId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.engagements.emergencyContactId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.engagements.ref));

  const counts = Object.fromEntries(TABS.map((t) => [t.key, base.filter((r) => (t.types as readonly string[]).includes(r.type)).length])) as Record<
    TabKey,
    number
  >;
  const tabTypes = TABS.find((t) => t.key === opts.tab)!.types as readonly string[];
  const inTab = base.filter((r) => tabTypes.includes(r.type));

  // Findings summary only for roles with the findings capability.
  const sevByEng = new Map<string, { critHigh: number; critical: number; oldest: number | null }>();
  if (can(user.role, "findings") && inTab.length) {
    const today = todayIso();
    const fs = await db
      .select({ engagementId: schema.findings.engagementId, severity: schema.findings.severity, reportedAt: schema.findings.reportedAt })
      .from(schema.findings)
      .where(
        and(
          inArray(schema.findings.engagementId, inTab.map((r) => r.id)),
          inArray(schema.findings.status, ["open", "retest_failed"]),
          inArray(schema.findings.severity, ["critical", "high"]),
        ),
      );
    for (const f of fs) {
      const cur = sevByEng.get(f.engagementId) ?? { critHigh: 0, critical: 0, oldest: null };
      cur.critHigh++;
      if (f.severity === "critical") cur.critical++;
      const d = exposureDays(f.reportedAt, today);
      cur.oldest = Math.max(cur.oldest ?? 0, d);
      sevByEng.set(f.engagementId, cur);
    }
  }

  const rows: EngRow[] = inTab.map((r) => {
    const status: EngRow = {
      id: r.id,
      ref: r.ref,
      account: r.account,
      accountId: r.accountId,
      title: r.title,
      type: r.type,
      state: r.state,
      windowStart: r.windowStart,
      windowEnd: r.windowEnd,
    };
    if (!detail) return status; // sales: status columns only, nothing else leaves the server
    const contact = r.emergencyContactId && r.stopName ? { id: r.emergencyContactId, name: r.stopName, phone: r.stopPhone ?? "" } : null;
    const sev = sevByEng.get(r.id);
    return {
      ...status,
      lead: r.lead,
      reportDue: r.reportDue,
      deliveredAt: r.deliveredAt,
      contractEnd: r.contractEnd,
      goLive: r.goLive,
      goDone: isOffensive(r.type) ? goChecks(r, contact).filter((c) => c.done).length : undefined,
      critHigh: sev?.critHigh ?? 0,
      critical: sev?.critical ?? 0,
      oldestDays: sev?.oldest ?? null,
    };
  });

  return { rows, counts, detail, scopedToMe: user.role === "delivery" || opts.mine };
}

/* ----------------------------------------------------------------------------
   Detail
   ---------------------------------------------------------------------------- */

/** Status-only view (sales, or delivery not on the team). No scope, RoE, Go/No-Go or findings. */
export async function getEngagementStatus(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({
      id: schema.engagements.id,
      ref: schema.engagements.ref,
      title: schema.engagements.title,
      type: schema.engagements.type,
      state: schema.engagements.state,
      windowStart: schema.engagements.windowStart,
      windowEnd: schema.engagements.windowEnd,
      reportDue: schema.engagements.reportDue,
      deliveredAt: schema.engagements.deliveredAt,
      contractEnd: schema.engagements.contractEnd,
      accountId: schema.accounts.id,
      account: schema.accounts.name,
      lead: schema.users.name,
      dealId: schema.deals.id,
      dealRef: schema.deals.ref,
      handover: schema.deals.handover,
    })
    .from(schema.engagements)
    .innerJoin(schema.accounts, eq(schema.accounts.id, schema.engagements.accountId))
    .leftJoin(schema.users, eq(schema.users.id, schema.engagements.leadUserId))
    .leftJoin(schema.deals, eq(schema.deals.id, schema.engagements.dealId))
    .where(eq(schema.engagements.id, id))
    .limit(1);
  return row ?? null;
}

export async function getEngagementDetail(id: string) {
  const db = await getDb();
  const [e] = await db.select().from(schema.engagements).where(eq(schema.engagements.id, id)).limit(1);
  if (!e) return null;

  const [[account], deal, contacts, team, findings, history, lead, delivery] = await Promise.all([
    db
      .select({ id: schema.accounts.id, name: schema.accounts.name, health: schema.accounts.health, healthNote: schema.accounts.healthNote, renewalDate: schema.accounts.renewalDate })
      .from(schema.accounts)
      .where(eq(schema.accounts.id, e.accountId))
      .limit(1),
    e.dealId
      ? db
          .select({ id: schema.deals.id, ref: schema.deals.ref, handover: schema.deals.handover, partnerAccountId: schema.deals.partnerAccountId, product: schema.deals.product })
          .from(schema.deals)
          .where(eq(schema.deals.id, e.dealId))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db
      .select({ id: schema.contacts.id, name: schema.contacts.name, title: schema.contacts.title, phone: schema.contacts.phone, roles: schema.contacts.roles })
      .from(schema.contacts)
      .where(eq(schema.contacts.accountId, e.accountId))
      .orderBy(asc(schema.contacts.name)),
    db
      .select({
        id: schema.assignments.id,
        userId: schema.assignments.userId,
        name: schema.users.name,
        title: schema.users.title,
        capacity: schema.users.capacityDays,
        role: schema.assignments.role,
        startDate: schema.assignments.startDate,
        endDate: schema.assignments.endDate,
        daysPerWeek: schema.assignments.daysPerWeek,
      })
      .from(schema.assignments)
      .innerJoin(schema.users, eq(schema.users.id, schema.assignments.userId))
      .where(eq(schema.assignments.engagementId, id))
      .orderBy(asc(schema.assignments.startDate)),
    db.select().from(schema.findings).where(eq(schema.findings.engagementId, id)).orderBy(asc(schema.findings.code)),
    db
      .select({ id: schema.stageEvents.id, from: schema.stageEvents.fromStage, to: schema.stageEvents.toStage, at: schema.stageEvents.at, by: schema.users.name })
      .from(schema.stageEvents)
      .leftJoin(schema.users, eq(schema.users.id, schema.stageEvents.byId))
      .where(and(eq(schema.stageEvents.entityType, "engagement"), eq(schema.stageEvents.entityId, id)))
      .orderBy(desc(schema.stageEvents.at), desc(schema.stageEvents.id))
      .limit(10),
    e.leadUserId
      ? db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(eq(schema.users.id, e.leadUserId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db
      .select({ id: schema.users.id, name: schema.users.name, title: schema.users.title })
      .from(schema.users)
      .where(and(eq(schema.users.role, "delivery"), eq(schema.users.active, true)))
      .orderBy(asc(schema.users.name)),
  ]);

  const partner = deal?.partnerAccountId
    ? await db.select({ id: schema.accounts.id, name: schema.accounts.name }).from(schema.accounts).where(eq(schema.accounts.id, deal.partnerAccountId)).limit(1).then((r) => r[0] ?? null)
    : null;

  const contact = contacts.find((c) => c.id === e.emergencyContactId) ?? null;

  // Clash warning: any week in an assignment's span where the consultant is booked beyond capacity.
  const clashes: { assignmentId: string; name: string; week: number; booked: number; capacity: number }[] = [];
  for (const a of team) {
    const loads = await weeklyLoad(a.userId, a.startDate, a.endDate);
    const worst = loads.filter((l) => l.booked > l.capacity + 1e-9).sort((x, y) => y.booked - x.booked)[0];
    if (worst) clashes.push({ assignmentId: a.id, name: a.name, week: worst.week, booked: worst.booked, capacity: worst.capacity });
  }

  // This week's actuals: assignments overlapping Mon–Fri, pre-filled from the booking.
  const today = todayIso();
  const mon = mondayOf(dayNum(today));
  const week = isoWeek(mon);
  const actuals = team
    .map((a) => ({ assignmentId: a.id, name: a.name, booked: Math.round(bookedInWeek(a, mon) * 2) / 2 }))
    .filter((a) => a.booked > 0);
  const [lastActuals] = await db
    .select({ note: schema.touches.note, at: schema.touches.at, by: schema.users.name })
    .from(schema.touches)
    .leftJoin(schema.users, eq(schema.users.id, schema.touches.userId))
    .where(and(eq(schema.touches.engagementId, id), eq(schema.touches.kind, "note"), like(schema.touches.note, `Actuals W${week}:%`)))
    .orderBy(desc(schema.touches.at))
    .limit(1);

  return {
    e,
    account: account!,
    deal,
    partner,
    contacts,
    contact,
    team,
    clashes,
    findings,
    history,
    lead,
    delivery,
    week: { number: week, mon: isoOf(mon), fri: isoOf(mon + 4), today, actuals, last: lastActuals ?? null },
  };
}

export type EngDetail = NonNullable<Awaited<ReturnType<typeof getEngagementDetail>>>;

export const fmtDays = d1;
