import "server-only";
import { and, asc, desc, eq, inArray, like, or, type SQL } from "drizzle-orm";
import { getDb, schema, type DB } from "@/db";
import { can, type Role } from "@/lib/auth/rbac";
import { LIFECYCLES, NEEDS_GO, NEEDS_HANDOVER, NEEDS_QA, type EngType, type Line } from "@/lib/stages";
import { daysFrom } from "@/lib/format";
import { dayNum, isoOf, isoWeek, mondayOf, todayIso, bookedInWeek, weeklyLoad, d1 } from "./bench";

type Viewer = { id: string; role: Role };

/* ----------------------------------------------------------------------------
   Vocabulary
   ---------------------------------------------------------------------------- */

export const TYPE_LABEL: Record<EngType, string> = {
  pentest: "Security test",
  redteam: "Red team test",
  grc: "Audit (GRC)",
  soc: "Monitoring (SOC)",
  licence: "Licence",
};
export const TYPE_LINE: Record<EngType, Line> = {
  pentest: "offensive",
  redteam: "offensive",
  grc: "grc",
  soc: "soc",
  licence: "product",
};

/** Plain words for each kind of project, for people who don't know the trade names. */
export const TYPE_PLAIN: Record<EngType, string> = {
  pentest: "Security test (pentest): we try to break in, with permission, and report what we find.",
  redteam: "Red team: a longer, stealthier security test that acts like a real attacker.",
  grc: "Audit (GRC): we check the client's rules and paperwork against a security standard.",
  soc: "Monitoring (managed SOC): we watch the client's systems around the clock for attacks.",
  licence: "Licence: the client uses one of our software products for a set period.",
};

export const TABS = [
  { key: "all", label: "All projects", types: ["pentest", "redteam", "grc", "soc", "licence"] },
  { key: "offensive", label: "Security tests", types: ["pentest", "redteam"] },
  { key: "grc", label: "Audits", types: ["grc"] },
  { key: "soc", label: "Monitoring", types: ["soc"] },
  { key: "licence", label: "Licences", types: ["licence"] },
] as const satisfies readonly { key: string; label: string; types: readonly EngType[] }[];
export type TabKey = (typeof TABS)[number]["key"];

export const isOffensive = (t: EngType) => t === "pentest" || t === "redteam";

/* ----------------------------------------------------------------------------
   Plain-word journey: what each step means and what happens next
   ---------------------------------------------------------------------------- */

export type StepInfo = { label: string; what: string; next: string };

const OFFENSIVE_STEPS: Record<string, StepInfo> = {
  "Handover received": {
    label: "Project opened",
    what: "Sales handed the signed work to the delivery team.",
    next: "Agree with the client exactly which systems we will test.",
  },
  "Scope confirmed": {
    label: "What to test agreed",
    what: "The client agreed the list of systems we will test.",
    next: "Get the client to sign the rules of the test (what's allowed, when, and who to call).",
  },
  "RoE signed": {
    label: "Rules of the test signed",
    what: "The client signed the rules of the test.",
    next: "Book the testing dates and the people doing the work.",
  },
  Scheduled: {
    label: "Dates booked",
    what: "The testing dates and the testers are booked.",
    next: "Tick the four safety checks so testing is legal and safe.",
  },
  "Pre-flight": {
    label: "Safety checks",
    what: "We're making sure the four safety checks are done before anyone touches the client's systems.",
    next: "When all four checks are green, move the project to Testing now.",
  },
  "Testing live": {
    label: "Testing now",
    what: "Our testers are working on the client's systems right now.",
    next: "When testing ends, move it to Writing the report.",
  },
  Reporting: {
    label: "Writing the report",
    what: "Testing is over. We're writing up the problems we found.",
    next: "A second person checks the report for mistakes.",
  },
  QA: {
    label: "Checking the report",
    what: "A second person is reviewing the report before it goes to the client.",
    next: "Send the report (and its password by a different route). That's Report sent.",
  },
  Delivered: {
    label: "Report sent",
    what: "The client has the report. Their time to fix problems and ask for a re-check has started.",
    next: "Walk the client through the report in a short meeting.",
  },
  "Readout done": {
    label: "Report explained",
    what: "We walked the client through the report.",
    next: "Wait while the client fixes the problems, then re-check them.",
  },
  "Retest window": {
    label: "Waiting to re-check",
    what: "The client is fixing the problems. We re-check them inside the agreed window.",
    next: "Re-check the fixes and mark each problem fixed or not.",
  },
  Retested: {
    label: "Fixes re-checked",
    what: "We've re-checked the client's fixes.",
    next: "Close the project.",
  },
  Closed: {
    label: "Done",
    what: "All the work is finished.",
    next: "Nothing. Renewals will remind us when it's time to offer the next test.",
  },
};

const STEPS_BY_KIND: Record<"offensive" | "grc" | "soc" | "licence", Record<string, StepInfo>> = {
  offensive: OFFENSIVE_STEPS,
  grc: {
    Kickoff: { label: "Kick-off", what: "First meeting with the client to plan the audit.", next: "Ask the client for their documents and evidence." },
    "Evidence requested": {
      label: "Documents requested",
      what: "We've asked the client for their policies, records and evidence.",
      next: "Compare what they have with what the standard asks for.",
    },
    "Gap assessment": { label: "Finding the gaps", what: "We're comparing the client against the standard.", next: "Visit the client and check things in person." },
    Fieldwork: { label: "Checking on site", what: "We're checking things in person at the client.", next: "Write up the gaps we found." },
    "Draft findings": { label: "Draft results", what: "We've written up the gaps we found.", next: "Help the client fix the gaps." },
    "Remediation support": { label: "Helping them fix", what: "We're helping the client close the gaps.", next: "Write the final report." },
    "Final report": { label: "Final report", what: "The final report is written.", next: "Wait for the yearly check-up." },
    "Surveillance due": { label: "Yearly check-up due", what: "The standard asks for a yearly check-up, and it's due.", next: "Run the check-up, then close the project." },
    Closed: { label: "Done", what: "All the work is finished.", next: "Nothing. Renewals will remind us about the next audit." },
  },
  soc: {
    Onboarding: { label: "Getting started", what: "We're setting up the monitoring service for the client.", next: "Connect the client's systems so we can see their activity." },
    "Log integration": { label: "Connecting systems", what: "We're connecting the client's systems to our monitoring.", next: "Tune the alerts so we only raise real problems." },
    Tuning: { label: "Tuning alerts", what: "We're adjusting alerts so the client isn't flooded with false alarms.", next: "Watch extra closely for the first weeks." },
    Hypercare: { label: "Extra care period", what: "We're watching extra closely while the service settles in.", next: "Move to normal, steady monitoring." },
    "Steady state": { label: "Running smoothly", what: "The service is running normally.", next: "Keep watching. Renewals will flag when the contract is ending." },
    "At risk": { label: "At risk", what: "Something isn't right with this client or service.", next: "The lead talks to the client and fixes what's wrong." },
    "Renewal due": { label: "Renewal due", what: "The contract is ending soon.", next: "Offer the client the next contract." },
    Renewed: { label: "Renewed", what: "The client signed up again.", next: "Nothing. The service carries on." },
  },
  licence: {
    Ordered: { label: "Ordered", what: "The client ordered the product.", next: "Set the product up for the client." },
    Provisioned: { label: "Set up", what: "The product is set up for the client.", next: "Send the client their licence." },
    "Licence issued": { label: "Licence issued", what: "The client has their licence.", next: "Check the client is actually using it." },
    "Adoption check": { label: "Checking they use it", what: "We're checking the client is using the product.", next: "Mark it as in use." },
    Active: { label: "In use", what: "The client is using the product.", next: "Renewals will flag when the licence is close to ending." },
    Expiring: { label: "Ending soon", what: "The licence ends soon.", next: "Offer the client a renewal." },
    Renewed: { label: "Renewed", what: "The client renewed the licence.", next: "Nothing. The licence carries on." },
  },
};

const kindOf = (t: EngType) => (isOffensive(t) ? "offensive" : t);

/** Plain words for one step of a project's journey. Falls back to the state name. */
export function stepInfo(type: EngType, state: string): StepInfo {
  return STEPS_BY_KIND[kindOf(type)][state] ?? { label: state, what: "", next: "" };
}

/** "Step 6 of 13" numbers for a state. */
export function stepOf(type: EngType, state: string) {
  const life = LIFECYCLES[type].map((s) => s.state);
  return { n: Math.max(0, life.indexOf(state)) + 1, of: life.length };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* ----------------------------------------------------------------------------
   Status in words: one badge a newcomer can read at a glance
   ---------------------------------------------------------------------------- */

export type BadgeTone = "live" | "bad" | "warn" | "ok" | "info" | "done";
export type Badge = { tone: BadgeTone; text: string; hint: string };

/**
 * The single status line shown on a project card and page. `goDone` is only passed for
 * people allowed to see the safety checks; without it the badge never mentions them.
 */
export function statusBadge(r: {
  type: EngType;
  state: string;
  reportDue?: string | null;
  deliveredAt?: string | null;
  retestWindowDays?: number | null;
  contractEnd?: string | null;
  goDone?: number;
}): Badge {
  const step = stepInfo(r.type, r.state);
  if (r.state === "Testing live") return { tone: "live", text: "Testing now", hint: "Our testers are working on the client's systems right now." };
  if (r.state === "Closed") return { tone: "done", text: "Done", hint: "All the work on this project is finished." };
  if (r.state === "Renewed") return { tone: "done", text: "Renewed", hint: "The client signed up again." };
  if (r.state === "At risk") return { tone: "bad", text: "At risk", hint: "Something isn't right with this client or service. The lead is on it." };

  if (isOffensive(r.type)) {
    const life = LIFECYCLES[r.type].map((s) => s.state);
    const i = life.indexOf(r.state);
    if (r.state === "Scheduled" || r.state === "Pre-flight") {
      if (r.goDone === undefined) return { tone: "info", text: "Getting ready to test", hint: step.what };
      if (r.goDone < 4)
        return {
          tone: "warn",
          text: "Waiting for safety checks",
          hint: `${4 - r.goDone} of the 4 safety checks still to do before testing can start.`,
        };
      return { tone: "ok", text: "Ready to test", hint: "All four safety checks are green." };
    }
    if (r.state === "Reporting" || r.state === "QA") {
      const n = daysFrom(r.reportDue);
      if (n === null) return { tone: "info", text: step.label, hint: step.what };
      if (n < 0) return { tone: "bad", text: `Report late by ${plural(-n, "day")}`, hint: "The report should already be with the client." };
      if (n === 0) return { tone: "warn", text: "Report due today", hint: "The report must reach the client today." };
      return { tone: n <= 7 ? "warn" : "info", text: `Report due in ${plural(n, "day")}`, hint: step.what };
    }
    if (i >= life.indexOf("Delivered") && i < life.indexOf("Retested") && r.deliveredAt) {
      const closes = isoOf(dayNum(r.deliveredAt) + (r.retestWindowDays ?? 0));
      const n = daysFrom(closes) ?? 0;
      if (n < 0) return { tone: "warn", text: "Re-check window closed", hint: `The client's time to ask for a re-check ended ${plural(-n, "day")} ago.` };
      return {
        tone: n <= 14 ? "warn" : "info",
        text: `Re-check window closes in ${plural(n, "day")}`,
        hint: "The client can ask us to re-check their fixes until then.",
      };
    }
    if (r.state === "Retested") return { tone: "ok", text: "Fixes re-checked", hint: step.what };
    return { tone: "info", text: step.label, hint: step.what };
  }

  if (r.type === "soc" || r.type === "licence") {
    const n = daysFrom(r.contractEnd);
    if (n !== null && n < 0) return { tone: "bad", text: `Contract ended ${plural(-n, "day")} ago`, hint: "Renew it or close the service." };
    if (n !== null && n <= 90) return { tone: "warn", text: `Contract ends in ${plural(n, "day")}`, hint: "Time to offer the client a renewal." };
    if (r.state === "Steady state" || r.state === "Active") return { tone: "ok", text: step.label, hint: step.what };
    if (r.state === "Expiring" || r.state === "Renewal due") return { tone: "warn", text: step.label, hint: step.what };
    return { tone: "info", text: step.label, hint: step.what };
  }

  if (r.state === "Surveillance due") return { tone: "warn", text: step.label, hint: step.what };
  return { tone: "info", text: step.label, hint: step.what };
}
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

/** One safety check. `label` is the plain title; `why` says why it matters; `missing` lists what to do. */
export type GoCheck = { key: string; label: string; why: string; done: boolean; value: string; missing: string[] };

type GoFields = Pick<
  typeof schema.engagements.$inferSelect,
  "authSigner" | "authDate" | "sourceIps" | "whitelistConfirmed" | "credsInVault" | "emergencyContactId"
>;
type StopContact = { id: string; name: string; phone: string } | null;

/** The four "Ready to test?" safety checks, each with what's recorded and what's missing. */
export function goChecks(e: GoFields, contact: StopContact): GoCheck[] {
  const authMissing = [
    !e.authSigner?.trim() && "Write down who at the client signed the permission letter",
    !e.authDate && "Write down the date they signed it",
  ].filter(Boolean) as string[];
  const ipMissing = [
    !e.sourceIps?.trim() && "List the internet addresses our testers will use (source IPs)",
    !e.whitelistConfirmed && "Get the client to confirm in writing that they've approved those addresses",
  ].filter(Boolean) as string[];
  const vaultMissing = e.credsInVault?.trim() ? [] : ["Write down where the test logins are stored (the place, never the login itself)"];
  const stopMissing =
    !e.emergencyContactId || !contact
      ? ["Choose a person at the client to call if we must stop testing"]
      : !contact.phone.trim()
        ? [`Add a phone number for ${contact.name} on the client's page`]
        : [];
  return [
    {
      key: "auth",
      label: "Client signed permission to test",
      why: "Testing without written permission is illegal. This is our proof.",
      done: !authMissing.length,
      value: [e.authSigner, e.authDate].filter(Boolean).join(" · "),
      missing: authMissing,
    },
    {
      key: "ips",
      label: "Our computers' addresses are approved by the client",
      why: "So the client knows the test traffic is us, not a real attacker.",
      done: !ipMissing.length,
      value: e.sourceIps ? `${e.sourceIps}${e.whitelistConfirmed ? " · approved by the client" : ""}` : "",
      missing: ipMissing,
    },
    {
      key: "vault",
      label: "Test logins are stored safely",
      why: "Write only where they are kept. Never type a username or password into the CRM.",
      done: !vaultMissing.length,
      value: e.credsInVault ?? "",
      missing: vaultMissing,
    },
    {
      key: "stop",
      label: "Someone to call if we must stop",
      why: "If testing causes a problem, we ring this person straight away.",
      done: !stopMissing.length,
      value: contact ? `${contact.name}${contact.phone ? " · " + contact.phone : ""}` : "",
      missing: stopMissing,
    },
  ];
}

type QaFields = Pick<typeof schema.engagements.$inferSelect, "qaReviewer" | "signoffDate" | "passwordSeparate" | "reportRef">;

/** The four checks before a report can be marked as sent. */
export function qaChecks(e: QaFields): GoCheck[] {
  return [
    {
      key: "qa",
      label: "A second person checked the report",
      why: "Every report is reviewed by someone who didn't write it.",
      done: !!e.qaReviewer?.trim(),
      value: e.qaReviewer ?? "",
      missing: e.qaReviewer?.trim() ? [] : ["Write down who checked the report"],
    },
    {
      key: "signoff",
      label: "Report approved on a date",
      why: "The day the report was approved to go out.",
      done: !!e.signoffDate,
      value: e.signoffDate ?? "",
      missing: e.signoffDate ? [] : ["Write down the date the report was approved"],
    },
    {
      key: "pw",
      label: "Report password sent separately",
      why: "The report is locked. Its password goes by a different route (e.g. SMS) so one leak can't expose both.",
      done: e.passwordSeparate,
      value: e.passwordSeparate ? "Yes, by a separate route" : "",
      missing: e.passwordSeparate ? [] : ["Tick that the report password was sent by a different route"],
    },
    {
      key: "ref",
      label: "Where the report is kept",
      why: "A link or ID in the reporting tool. The report file itself never goes in the CRM.",
      done: !!e.reportRef?.trim(),
      value: e.reportRef ?? "",
      missing: e.reportRef?.trim() ? [] : ["Add the report's link or ID from the reporting tool"],
    },
  ];
}

/** Everything that stops a project entering `to`, in plain words. Empty = allowed. */
export function gateMissing(
  e: GoFields & QaFields & { type: EngType; dealId: string | null },
  to: string,
  ctx: { handover: string | null; contact: StopContact },
): string[] {
  const out: string[] = [];
  if (NEEDS_HANDOVER.has(to) && e.dealId && ctx.handover !== "accepted") {
    out.push(
      ctx.handover === "rejected"
        ? "The handover form was sent back. Sales must fix it and delivery must accept it"
        : "Delivery hasn't accepted the handover form from sales yet",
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
  /** Status in words. For sales it's built from the state and dates only, never the safety checks. */
  badge: Badge;
  step: { n: number; of: number; label: string };
  /** First names + initials of the people booked on it (staffing is status, not detail). */
  team: { name: string; lead: boolean }[];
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
      retestWindowDays: schema.engagements.retestWindowDays,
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

  // Who's booked on each project: names only.
  const teamByEng = new Map<string, { name: string; lead: boolean }[]>();
  if (inTab.length) {
    const ts = await db
      .select({ engagementId: schema.assignments.engagementId, name: schema.users.name, role: schema.assignments.role })
      .from(schema.assignments)
      .innerJoin(schema.users, eq(schema.users.id, schema.assignments.userId))
      .where(inArray(schema.assignments.engagementId, inTab.map((r) => r.id)))
      .orderBy(asc(schema.assignments.startDate));
    for (const t of ts) {
      const list = teamByEng.get(t.engagementId) ?? [];
      const at = list.findIndex((x) => x.name === t.name);
      if (at === -1) list.push({ name: t.name, lead: t.role === "lead" });
      else if (t.role === "lead") list[at].lead = true;
      teamByEng.set(t.engagementId, list);
    }
  }

  const rows: EngRow[] = inTab.map((r) => {
    const type = r.type as EngType;
    const st = stepOf(type, r.state);
    const dates = { reportDue: r.reportDue, deliveredAt: r.deliveredAt, retestWindowDays: r.retestWindowDays, contractEnd: r.contractEnd };
    const status: EngRow = {
      id: r.id,
      ref: r.ref,
      account: r.account,
      accountId: r.accountId,
      title: r.title,
      type,
      state: r.state,
      windowStart: r.windowStart,
      windowEnd: r.windowEnd,
      badge: statusBadge({ type, state: r.state, ...dates }),
      step: { ...st, label: stepInfo(type, r.state).label },
      team: teamByEng.get(r.id) ?? [],
    };
    if (!detail) return status; // sales: status only; checks and findings never leave the server
    const contact = r.emergencyContactId && r.stopName ? { id: r.emergencyContactId, name: r.stopName, phone: r.stopPhone ?? "" } : null;
    const sev = sevByEng.get(r.id);
    const goDone = isOffensive(type) ? goChecks(r, contact).filter((c) => c.done).length : undefined;
    return {
      ...status,
      badge: statusBadge({ type, state: r.state, ...dates, goDone }),
      lead: r.lead,
      reportDue: r.reportDue,
      deliveredAt: r.deliveredAt,
      contractEnd: r.contractEnd,
      goLive: r.goLive,
      goDone,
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
      retestWindowDays: schema.engagements.retestWindowDays,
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
