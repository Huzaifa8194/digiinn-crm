import "server-only";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, like, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { verifyAuditChain } from "../audit";
import { IDLE_MS } from "../auth/session";

/**
 * Security and access data: Security log (Watchtower) posture, the audit log, sessions, and the people list.
 * Admin-only callers (Watchtower, People & access) except getMyAccess, which is scoped to one user.
 */

const H = 3_600_000;
const D = 24 * H;

export const FAILED_ACTIONS = ["login.fail", "mfa.fail", "stepup.fail", "login.locked", "login.rate_limited"];
const FAILED_SIGNIN = ["login.fail", "mfa.fail"];

/** Escape LIKE wildcards in user input (Postgres' default escape character is backslash). */
const likeSafe = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);

/** "Mozilla/5.0 (Windows NT 10.0; …) Chrome/131 …" → "Chrome · Windows". */
export function shortUa(ua: string): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : /curl|wget|python|node/i.test(ua)
              ? "Script"
              : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

/** What kind of device a browser runs on, for a friendly icon. */
export type DeviceKind = "phone" | "tablet" | "desktop" | "script";
export function deviceKind(ua: string): DeviceKind {
  if (!ua) return "desktop";
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  if (/iPhone|Android|Mobile/.test(ua)) return "phone";
  if (/curl|wget|python|node/i.test(ua)) return "script";
  return "desktop";
}

/**
 * Activity-record action codes in plain words. Unknown codes fall back to a readable version of the code,
 * so new actions added elsewhere still show something sensible.
 */
const ACTION_WORDS: Record<string, string> = {
  "login.ok": "Signed in",
  "login.password_ok": "Password accepted, waiting for phone code",
  "login.fail": "Wrong password",
  "login.locked": "Tried to sign in while locked out",
  "login.rate_limited": "Too many tries, slowed down",
  logout: "Signed out",
  "mfa.enrolled": "Set up phone sign-in",
  "mfa.fail": "Wrong phone code",
  "mfa.recovery_regenerated": "Made new backup codes",
  "stepup.ok": "Confirmed it's them",
  "stepup.fail": "Wrong code when confirming it's them",
  "password.changed": "Changed their password",
  "session.end": "Signed one device out",
  "session.end_all": "Signed someone out everywhere",
  "session.end_others": "Signed out their other devices",
  "user.create": "Added a person",
  "user.role": "Changed someone's role",
  "user.deactivate": "Switched off someone's account",
  "user.reactivate": "Switched someone's account back on",
  "user.unlock": "Unlocked someone's sign-in",
  "user.reset_access": "Reset someone's access",
  "export.audit_log": "Downloaded the activity record",
  "findings.view": "Looked at security problems found",
  "finding.add": "Recorded a security problem",
  "finding.status": "Updated a security problem",
  "lead.intake": "New enquiry arrived",
  "lead.intake_rejected": "Website enquiry blocked (spam or invalid)",
  "lead.status": "Changed an enquiry's status",
  "lead.assign": "Gave an enquiry to someone",
  "lead.touch": "Noted contact on an enquiry",
  "lead.convert": "Turned an enquiry into a deal",
  "deal.create": "Created a deal",
  "deal.stage": "Moved a deal to another step",
  "deal.call": "Changed a deal's confidence",
  "deal.next_step": "Set a deal's next step",
  "deal.touch": "Noted contact on a deal",
  "deal.handover.accept": "Accepted a handover",
  "deal.handover.reject": "Sent a handover back",
  "proposal.approve": "Approved a proposal",
  "account.create": "Added a client",
  "account.update": "Updated a client",
  "account.touch": "Noted contact with a client",
  "account.next_step": "Set a client's next step",
  "account.health": "Changed a client's health",
  "contact.create": "Added a person at a client",
  "engagement.create": "Started a project",
  "engagement.denied": "Was refused access to a project",
  "assignment.add": "Added someone to a project",
  "assignment.remove": "Took someone off a project",
};
export function plainAction(action: string): string {
  if (ACTION_WORDS[action]) return ACTION_WORDS[action];
  if (action.startsWith("gate.override")) return "Skipped a safety check (override)";
  const words = action.replace(/[._]/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/* ---------------------------------------------------------------------------
   Posture figures
   --------------------------------------------------------------------------- */

export async function getPosture(now = new Date()) {
  const db = await getDb();
  const t = now.getTime();
  const al = schema.auditLog;
  const [users, [f24], [f7], [exp30], [ovr30], [sess], [entries], broken] = await Promise.all([
    db
      .select({ active: schema.users.active, totp: schema.users.totpEnabled, lockedUntil: schema.users.lockedUntil })
      .from(schema.users),
    db.select({ n: count() }).from(al).where(and(inArray(al.action, FAILED_SIGNIN), gte(al.at, new Date(t - D)))),
    db.select({ n: count() }).from(al).where(and(inArray(al.action, FAILED_SIGNIN), gte(al.at, new Date(t - 7 * D)))),
    db.select({ n: count() }).from(al).where(and(like(al.action, "export.%"), gte(al.at, new Date(t - 30 * D)))),
    db.select({ n: count() }).from(al).where(and(like(al.action, "gate.override%"), gte(al.at, new Date(t - 30 * D)))),
    db
      .select({ n: count() })
      .from(schema.sessions)
      .where(and(gt(schema.sessions.expiresAt, now), gt(schema.sessions.lastSeenAt, new Date(t - IDLE_MS)), eq(schema.sessions.mfaPassed, true))),
    db.select({ n: count() }).from(al),
    verifyAuditChain(),
  ]);
  const active = users.filter((u) => u.active);
  return {
    activeUsers: active.length,
    enrolled: active.filter((u) => u.totp).length,
    failed24h: f24.n,
    failed7d: f7.n,
    locked: users.filter((u) => u.lockedUntil && u.lockedUntil > now).length,
    sessions: sess.n,
    exports30d: exp30.n,
    overrides30d: ovr30.n,
    chain: { entries: entries.n, brokenAt: broken },
  };
}

/* ---------------------------------------------------------------------------
   Panels
   --------------------------------------------------------------------------- */

export async function getFailedLogins(limit = 20) {
  const db = await getDb();
  const al = schema.auditLog;
  return db
    .select({ id: al.id, at: al.at, action: al.action, email: al.actorEmail, ip: al.ip, detail: al.detail })
    .from(al)
    .where(inArray(al.action, FAILED_ACTIONS))
    .orderBy(desc(al.id))
    .limit(limit);
}

export async function getActiveSessions(now = new Date()) {
  const db = await getDb();
  const s = schema.sessions;
  const rows = await db
    .select({
      id: s.id,
      userId: s.userId,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.users.role,
      ip: s.ip,
      userAgent: s.userAgent,
      mfaPassed: s.mfaPassed,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
    })
    .from(s)
    .innerJoin(schema.users, eq(schema.users.id, s.userId))
    .where(and(gt(s.expiresAt, now), gt(s.lastSeenAt, new Date(now.getTime() - IDLE_MS))))
    .orderBy(asc(schema.users.name), desc(s.lastSeenAt));
  return rows.map((r) => ({ ...r, device: shortUa(r.userAgent), kind: deviceKind(r.userAgent) }));
}

/** findings.view entries by someone neither assigned to nor leading that engagement. */
export async function getOutOfTeamFindingsViews(limit = 25) {
  const db = await getDb();
  const al = schema.auditLog;
  const e = schema.engagements;
  return db
    .select({
      id: al.id,
      at: al.at,
      email: al.actorEmail,
      name: schema.users.name,
      role: schema.users.role,
      ip: al.ip,
      engagementId: e.id,
      ref: e.ref,
      title: e.title,
      account: schema.accounts.name,
    })
    .from(al)
    .leftJoin(schema.users, eq(schema.users.id, al.actorId))
    .leftJoin(e, sql`${e.id}::text = ${al.entityId}`)
    .leftJoin(schema.accounts, eq(schema.accounts.id, e.accountId))
    .where(
      and(
        eq(al.action, "findings.view"),
        sql`${e.leadUserId} is distinct from ${al.actorId}`,
        sql`not exists (select 1 from ${schema.assignments} where ${schema.assignments.engagementId}::text = ${al.entityId} and ${schema.assignments.userId} = ${al.actorId})`,
      ),
    )
    .orderBy(desc(al.id))
    .limit(limit);
}

export async function getOverrides(limit = 20) {
  const db = await getDb();
  const al = schema.auditLog;
  return db
    .select({ id: al.id, at: al.at, email: al.actorEmail, entityType: al.entityType, entityId: al.entityId, detail: al.detail, action: al.action })
    .from(al)
    .where(like(al.action, "gate.override%"))
    .orderBy(desc(al.id))
    .limit(limit);
}

/* ---------------------------------------------------------------------------
   Audit log: filters shared by the page and the CSV export route
   --------------------------------------------------------------------------- */

export const AUDIT_PAGE = 50;
export const EXPORT_CAP = 10_000;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const FilterSchema = z.object({
  action: z.string().trim().max(60).regex(/^[a-z0-9_.]*$/i).catch(""),
  actor: z.string().trim().max(120).catch(""),
  from: day.optional().catch(undefined),
  to: day.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});
export type AuditFilters = z.infer<typeof FilterSchema>;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

export function parseAuditFilters(p: Params): AuditFilters {
  const get = (k: string) => {
    const v = p instanceof URLSearchParams ? p.get(k) : p[k];
    return (Array.isArray(v) ? v[0] : v) ?? undefined;
  };
  return FilterSchema.parse({
    action: get("action") ?? "",
    actor: get("actor") ?? "",
    from: get("from") || undefined,
    to: get("to") || undefined,
    page: get("page") ?? 1,
  });
}

/** Query string for the same filters (page omitted unless given). */
export function auditQuery(f: AuditFilters, extra: Record<string, string | number> = {}): string {
  const q = new URLSearchParams();
  if (f.action) q.set("action", f.action);
  if (f.actor) q.set("actor", f.actor);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
  return q.toString();
}

function auditWhere(f: AuditFilters): SQL | undefined {
  const al = schema.auditLog;
  const parts: SQL[] = [];
  if (f.action) parts.push(like(al.action, likeSafe(f.action.toLowerCase()) + "%"));
  if (f.actor) parts.push(ilike(al.actorEmail, "%" + likeSafe(f.actor) + "%"));
  if (f.from) parts.push(gte(al.at, new Date(`${f.from}T00:00:00+05:00`)));
  if (f.to) parts.push(lt(al.at, new Date(new Date(`${f.to}T00:00:00+05:00`).getTime() + D)));
  return parts.length ? and(...parts) : undefined;
}

export async function queryAudit(f: AuditFilters) {
  const db = await getDb();
  const al = schema.auditLog;
  const where = auditWhere(f);
  const [[{ n }], rows] = await Promise.all([
    db.select({ n: count() }).from(al).where(where),
    db
      .select()
      .from(al)
      .where(where)
      .orderBy(desc(al.id))
      .limit(AUDIT_PAGE)
      .offset((f.page - 1) * AUDIT_PAGE),
  ]);
  return { total: n, rows, pages: Math.max(1, Math.ceil(n / AUDIT_PAGE)) };
}

export async function auditForExport(f: AuditFilters) {
  const db = await getDb();
  const al = schema.auditLog;
  return db.select().from(al).where(auditWhere(f)).orderBy(desc(al.id)).limit(EXPORT_CAP);
}

export async function auditActions(): Promise<string[]> {
  const db = await getDb();
  const rows = await db
    .selectDistinct({ action: schema.auditLog.action })
    .from(schema.auditLog)
    .orderBy(asc(schema.auditLog.action))
    .limit(200);
  return rows.map((r) => r.action);
}

/* ---------------------------------------------------------------------------
   People & access (admin) and the signed-in user's own sessions
   --------------------------------------------------------------------------- */

export async function getPeople() {
  const db = await getDb();
  const u = schema.users;
  return db
    .select({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      title: u.title,
      totpEnabled: u.totpEnabled,
      active: u.active,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt,
      lockedUntil: u.lockedUntil,
      failedLogins: u.failedLogins,
      capacityDays: u.capacityDays,
      createdAt: u.createdAt,
    })
    .from(u)
    .orderBy(desc(u.active), asc(u.name));
}

/** One user's live sessions; never anyone else's. */
export async function getMySessions(userId: string, now = new Date()) {
  const db = await getDb();
  const s = schema.sessions;
  const rows = await db
    .select({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt })
    .from(s)
    .where(and(eq(s.userId, userId), gt(s.expiresAt, now), gt(s.lastSeenAt, new Date(now.getTime() - IDLE_MS))))
    .orderBy(desc(s.lastSeenAt));
  return rows.map((r) => ({ ...r, device: shortUa(r.userAgent), kind: deviceKind(r.userAgent) }));
}
