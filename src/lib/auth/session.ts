import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { randomToken, sha256 } from "../crypto";

export const IDLE_MS = 30 * 60 * 1000; // 30 minutes idle
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000; // 12 hours absolute
export const STEP_UP_MS = 10 * 60 * 1000; // step-up TOTP valid for 10 minutes

/**
 * Over HTTPS (Vercel) the cookie is `__Host-` + Secure. Browsers refuse Secure cookies on plain
 * http://<LAN-IP>, so the office-network dev server uses a non-Secure name instead.
 */
export async function cookieName(): Promise<string> {
  return (await isHttps()) ? "__Host-dg_session" : "dg_session";
}

async function isHttps(): Promise<boolean> {
  if (process.env.NODE_ENV === "production" && process.env.CRM_ALLOW_HTTP !== "1") return true;
  const h = await headers();
  return h.get("x-forwarded-proto") === "https";
}

export async function requestMeta() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  return { ip, userAgent: (h.get("user-agent") ?? "").slice(0, 300) };
}

export async function createSession(userId: string, mfaPassed: boolean): Promise<void> {
  const db = await getDb();
  const token = randomToken();
  const now = Date.now();
  const meta = await requestMeta();
  await db.insert(schema.sessions).values({
    id: sha256(token),
    userId,
    mfaPassed,
    stepUpAt: mfaPassed ? new Date(now) : null,
    expiresAt: new Date(now + ABSOLUTE_MS),
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  const jar = await cookies();
  jar.set(await cookieName(), token, {
    httpOnly: true,
    secure: await isHttps(),
    sameSite: "strict",
    path: "/",
    maxAge: ABSOLUTE_MS / 1000,
  });
}

async function readToken(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(await cookieName())?.value;
}

export type SessionUser = typeof schema.users.$inferSelect;
export type Session = typeof schema.sessions.$inferSelect & { user: SessionUser };

/** Loads and slides the session. Cached per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = await readToken();
  if (!token || token.length > 100) return null;
  const db = await getDb();
  const id = sha256(token);
  const now = new Date();
  const [row] = await db
    .select()
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, id), gt(schema.sessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  const s = row.sessions;
  if (now.getTime() - s.lastSeenAt.getTime() > IDLE_MS || !row.users.active) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, id));
    return null;
  }
  if (now.getTime() - s.lastSeenAt.getTime() > 60_000) {
    await db.update(schema.sessions).set({ lastSeenAt: now }).where(eq(schema.sessions.id, id));
  }
  return { ...s, user: row.users };
});

export async function destroySession(): Promise<void> {
  const token = await readToken();
  if (token) {
    const db = await getDb();
    await db.delete(schema.sessions).where(eq(schema.sessions.id, sha256(token)));
  }
  (await cookies()).delete(await cookieName());
}

/** Rotate the token (on MFA pass / privilege change) so a pre-auth token can't be replayed. */
export async function upgradeSession(): Promise<void> {
  const s = await getSession();
  if (!s) return;
  const db = await getDb();
  await db.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
  await createSession(s.userId, true);
}

export async function markStepUp(): Promise<void> {
  const s = await getSession();
  if (!s) return;
  const db = await getDb();
  await db.update(schema.sessions).set({ stepUpAt: new Date() }).where(eq(schema.sessions.id, s.id));
}

export function hasFreshStepUp(s: Session): boolean {
  return !!s.stepUpAt && Date.now() - s.stepUpAt.getTime() < STEP_UP_MS;
}

/** For pages and actions: a fully signed-in user (password + TOTP), or redirect. */
export async function requireUser(): Promise<SessionUser & { sessionId: string; stepUpFresh: boolean }> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!s.user.totpEnabled) redirect("/enroll");
  if (!s.mfaPassed) redirect("/login/verify");
  // A temporary password (new account or admin reset) must be replaced before anything else.
  if (s.user.mustChangePassword) {
    const path = (await headers()).get("x-crm-path") ?? "";
    if (path !== "/account") redirect("/account?change=1");
  }
  return { ...s.user, sessionId: s.id, stepUpFresh: hasFreshStepUp(s) };
}
