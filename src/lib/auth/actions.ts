"use server";

import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { audit } from "../audit";
import { hit, clear } from "../ratelimit";
import { dummyHash, hashPassword, passwordProblem, verifyPassword } from "./password";
import { checkTotp, newRecoveryCodes, newTotpSecret, uriFromEnc, consumeRecoveryCode } from "./totp";
import { createSession, destroySession, getSession, markStepUp, requestMeta, upgradeSession } from "./session";

export type FormState = { error?: string; ok?: string; codes?: string[] } | undefined;

/** Checks a TOTP code and burns its time-step so the same code can't be used twice. */
async function acceptTotp(user: { id: string; email: string; totpSecretEnc: string | null; totpLastStep: number }, code: string) {
  if (!user.totpSecretEnc) return false;
  const step = checkTotp(user.totpSecretEnc, code, user.email);
  if (step === null || step <= user.totpLastStep) return false;
  const db = await getDb();
  await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
  return true;
}

const LOCK_AFTER = 5;
const GENERIC = "That email and password don't match an active account.";

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ email: z.email().max(254), password: z.string().min(1).max(128) })
    .safeParse({ email: String(form.get("email") ?? "").trim().toLowerCase(), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your work email and password." };
  const { email, password } = parsed.data;
  const meta = await requestMeta();

  if (!(await hit(`login:ip:${meta.ip}`, 30, 15 * 60)) || !(await hit(`login:acct:${email}`, 10, 15 * 60))) {
    await audit({ action: "login.rate_limited", actorEmail: email, ...meta });
    return { error: "Too many attempts. Wait 15 minutes and try again." };
  }

  const db = await getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user) {
    await verifyPassword(await dummyHash(), password);
    await audit({ action: "login.fail", actorEmail: email, detail: "unknown email", ...meta });
    return { error: GENERIC };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await audit({ action: "login.locked", actorId: user.id, actorEmail: email, ...meta });
    return { error: "This account is locked for a few minutes after repeated failures." };
  }
  const ok = user.active && (await verifyPassword(user.passwordHash, password));
  if (!ok) {
    const fails = user.failedLogins + 1;
    // Exponential lockout after 5 failures: 1, 2, 4, 8 … minutes, capped at 1 hour.
    const lockMin = fails >= LOCK_AFTER ? Math.min(60, 2 ** (fails - LOCK_AFTER)) : 0;
    await db
      .update(schema.users)
      .set({ failedLogins: fails, lockedUntil: lockMin ? new Date(Date.now() + lockMin * 60_000) : null })
      .where(eq(schema.users.id, user.id));
    await audit({ action: "login.fail", actorId: user.id, actorEmail: email, detail: `failure ${fails}`, ...meta });
    return { error: GENERIC };
  }

  await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, user.id));
  await clear(`login:acct:${email}`);
  await createSession(user.id, false);
  await audit({ action: "login.password_ok", actorId: user.id, actorEmail: email, ...meta });
  redirect(user.totpEnabled ? "/login/verify" : "/enroll");
}

export async function verifyAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s) redirect("/login");
  const meta = await requestMeta();
  if (!(await hit(`totp:${s.userId}`, 6, 5 * 60))) return { error: "Too many codes tried. Wait 5 minutes." };
  const code = String(form.get("code") ?? "").trim();
  const db = await getDb();
  let passed = await acceptTotp(s.user, code);
  let via = "totp";
  if (!passed && code.includes("-")) {
    const left = consumeRecoveryCode(s.user.recoveryCodes, code);
    if (left) {
      await db.update(schema.users).set({ recoveryCodes: left }).where(eq(schema.users.id, s.userId));
      passed = true;
      via = `recovery code (${left.length} left)`;
    }
  }
  if (!passed) {
    await audit({ action: "mfa.fail", actorId: s.userId, actorEmail: s.user.email, ...meta });
    return { error: "That code didn't work. Codes change every 30 seconds." };
  }
  await clear(`totp:${s.userId}`);
  await upgradeSession();
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, s.userId));
  await audit({ action: "login.ok", actorId: s.userId, actorEmail: s.user.email, detail: via, ...meta });
  redirect(s.user.mustChangePassword ? "/account?change=1" : "/");
}

/** Creates (or re-reads) the pending secret for enrolment. Secret stays server-side, encrypted. */
export async function startEnrolment(): Promise<{ uri: string } | null> {
  const s = await getSession();
  if (!s || s.user.totpEnabled) return null;
  if (s.user.totpSecretEnc) return { uri: uriFromEnc(s.user.totpSecretEnc, s.user.email) };
  const db = await getDb();
  const fresh = newTotpSecret(s.user.email);
  await db.update(schema.users).set({ totpSecretEnc: fresh.enc }).where(eq(schema.users.id, s.userId));
  return { uri: fresh.uri };
}

export async function confirmEnrolment(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.user.totpEnabled) redirect("/");
  if (!(await hit(`totp:${s.userId}`, 6, 5 * 60))) return { error: "Too many codes tried. Wait 5 minutes." };
  const code = String(form.get("code") ?? "");
  if (!(await acceptTotp(s.user, code))) {
    return { error: "That code didn't match. Check the app shows Digiinn360 CRM and try the newest code." };
  }
  const db = await getDb();
  const rc = newRecoveryCodes();
  await db
    .update(schema.users)
    .set({ totpEnabled: true, recoveryCodes: rc.hashed })
    .where(eq(schema.users.id, s.userId));
  await upgradeSession();
  await audit({ action: "mfa.enrolled", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  return { ok: "Two-factor is on.", codes: rc.plain };
}

export async function stepUpAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s || !s.mfaPassed) redirect("/login");
  if (!(await hit(`totp:${s.userId}`, 6, 5 * 60))) return { error: "Too many codes tried. Wait 5 minutes." };
  if (!(await acceptTotp(s.user, String(form.get("code") ?? "")))) {
    await audit({ action: "stepup.fail", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
    return { error: "That code didn't work." };
  }
  await markStepUp();
  await audit({ action: "stepup.ok", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  const back = String(form.get("next") ?? "/");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/");
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s || !s.mfaPassed) redirect("/login");
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (!(await verifyPassword(s.user.passwordHash, current))) return { error: "Your current password is wrong." };
  const problem = passwordProblem(next, s.user.email);
  if (problem) return { error: problem };
  if (next !== String(form.get("confirm") ?? "")) return { error: "The two new passwords differ." };
  const db = await getDb();
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(next), mustChangePassword: false })
    .where(eq(schema.users.id, s.userId));
  // Sign out every other device.
  await db.execute(sql`delete from sessions where user_id = ${s.userId} and id <> ${s.id}`);
  await audit({ action: "password.changed", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  return { ok: "Password changed. Other devices were signed out." };
}

export async function logoutAction(): Promise<void> {
  const s = await getSession();
  if (s) await audit({ action: "logout", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  await destroySession();
  redirect("/login");
}
