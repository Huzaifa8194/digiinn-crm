"use server";

import { redirect } from "next/navigation";
import { and, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { audit } from "../audit";
import { hit, clear } from "../ratelimit";
import { breachCount, dummyHash, hashPassword, passwordProblem, verifyPassword } from "./password";
import { checkTotp, newRecoveryCodes, newTotpSecret, uriFromEnc, recoveryHash } from "./totp";
import { safeNext } from "./safe";
import { createSession, destroySession, getSession, markStepUp, requestMeta, upgradeSession } from "./session";

export type FormState = { error?: string; ok?: string; codes?: string[] } | undefined;

/**
 * Checks a TOTP code and burns its time-step so the same code can't be used twice.
 * The burn is one conditional UPDATE, so two simultaneous requests can't both use one code.
 */
async function acceptTotp(user: { id: string; email: string; totpSecretEnc: string | null; totpLastStep: number }, code: string) {
  if (!user.totpSecretEnc) return false;
  const step = checkTotp(user.totpSecretEnc, code, user.email);
  if (step === null || step <= user.totpLastStep) return false;
  const db = await getDb();
  const won = await db
    .update(schema.users)
    .set({ totpLastStep: step })
    .where(and(eq(schema.users.id, user.id), lt(schema.users.totpLastStep, step)))
    .returning({ id: schema.users.id });
  return won.length === 1;
}

/** Spends a backup code atomically (jsonb array minus that hash). Returns codes left, or null. */
async function spendRecoveryCode(userId: string, code: string): Promise<number | null> {
  const h = recoveryHash(code);
  const db = await getDb();
  const res = await db.execute<{ left: number }>(sql`
    update users set recovery_codes = recovery_codes - ${h}::text
    where id = ${userId} and recovery_codes @> ${JSON.stringify([h])}::jsonb
    returning jsonb_array_length(recovery_codes) as left`);
  const rows = (res as unknown as { rows: { left: number }[] }).rows;
  return rows.length ? Number(rows[0].left) : null;
}

/** Wrong second-factor codes count toward an account lock; at 5 the half-signed-in session ends. */
const MFA_LOCK_AFTER = 5;
async function recordMfaFailure(userId: string, email: string, action: "mfa.fail" | "stepup.fail") {
  const db = await getDb();
  const [row] = await db
    .update(schema.users)
    .set({ failedLogins: sql`${schema.users.failedLogins} + 1` })
    .where(eq(schema.users.id, userId))
    .returning({ fails: schema.users.failedLogins });
  const fails = row?.fails ?? 0;
  await audit({ action, actorId: userId, actorEmail: email, detail: `code failure ${fails}`, ...(await requestMeta()) });
  if (fails >= MFA_LOCK_AFTER) {
    const lockMin = Math.min(60, 2 ** (fails - MFA_LOCK_AFTER) * 5); // 5, 10, 20, 40, 60 minutes
    await db.update(schema.users).set({ lockedUntil: new Date(Date.now() + lockMin * 60_000) }).where(eq(schema.users.id, userId));
    await db.execute(sql`delete from sessions where user_id = ${userId}`);
    await audit({ action: "login.locked_mfa", actorId: userId, actorEmail: email, detail: `locked ${lockMin} min after ${fails} wrong codes`, ...(await requestMeta()) });
    return true;
  }
  return false;
}

const GENERIC = "That email and password don't match an active account.";

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
    .safeParse({ email: String(form.get("email") ?? "").trim().toLowerCase(), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your work email and password." };
  const { email, password } = parsed.data;
  const meta = await requestMeta();

  // Three limits (OWASP ASVS V6.3): per device, per account from this device (strict), and per
  // account overall (loose). Wrong passwords never lock the account itself, so nobody can lock
  // a colleague out just by typing their email wrongly on purpose.
  const ok3 =
    (await hit(`login:ip:${meta.ip}`, 30, 15 * 60)) &&
    (await hit(`login:acct-ip:${email}:${meta.ip}`, 8, 15 * 60)) &&
    (await hit(`login:acct:${email}`, 60, 60 * 60));
  if (!ok3) {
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
  // Always run the hash, even for a locked or deactivated account, so timing reveals nothing.
  const passwordOk = await verifyPassword(user.passwordHash, password);
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    // Locked only after repeated wrong phone codes (someone has the password). Same message as a wrong password.
    await audit({ action: "login.locked", actorId: user.id, actorEmail: email, ...meta });
    return { error: GENERIC };
  }
  if (!user.active || !passwordOk) {
    await audit({ action: "login.fail", actorId: user.id, actorEmail: email, detail: user.active ? "wrong password" : "inactive", ...meta });
    return { error: GENERIC };
  }

  await clear(`login:acct-ip:${email}:${meta.ip}`);
  // Not enrolled yet: drop any half-finished setup secret, so a secret someone saw earlier can't be reused.
  if (!user.totpEnabled && user.totpSecretEnc) {
    await db.update(schema.users).set({ totpSecretEnc: null }).where(eq(schema.users.id, user.id));
  }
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
    const left = await spendRecoveryCode(s.userId, code);
    if (left !== null) {
      passed = true;
      via = `recovery code (${left} left)`;
    }
  }
  if (!passed) {
    const locked = await recordMfaFailure(s.userId, s.user.email, "mfa.fail");
    if (locked) {
      await destroySession();
      redirect("/login");
    }
    return { error: "That code didn't work. Codes change every 30 seconds." };
  }
  await clear(`totp:${s.userId}`);
  await upgradeSession({ codeJustChecked: true });
  await db.update(schema.users).set({ lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, s.userId));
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
  await upgradeSession({ codeJustChecked: true });
  await audit({ action: "mfa.enrolled", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  return { ok: "Two-factor is on.", codes: rc.plain };
}

export async function stepUpAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s || !s.mfaPassed) redirect("/login");
  if (!(await hit(`totp:${s.userId}`, 6, 5 * 60))) return { error: "Too many codes tried. Wait 5 minutes." };
  if (!(await acceptTotp(s.user, String(form.get("code") ?? "")))) {
    const locked = await recordMfaFailure(s.userId, s.user.email, "stepup.fail");
    if (locked) {
      await destroySession();
      redirect("/login");
    }
    return { error: "That code didn't work." };
  }
  await markStepUp();
  await audit({ action: "stepup.ok", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  // Only a same-site path: never "//evil", "/\\evil" or an encoded variant (open-redirect guard).
  redirect(safeNext(form.get("next"), "/"));
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await getSession();
  if (!s || !s.mfaPassed) redirect("/login");
  if (!(await hit(`pwchange:${s.userId}`, 5, 15 * 60))) return { error: "Too many tries. Wait 15 minutes and try again." };
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (!(await verifyPassword(s.user.passwordHash, current))) {
    await audit({ action: "password.change_fail", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
    return { error: "Your current password is wrong." };
  }
  const problem = passwordProblem(next, s.user.email);
  if (problem) return { error: problem };
  if (next !== String(form.get("confirm") ?? "")) return { error: "The two new passwords differ." };
  if (next === current) return { error: "Choose a password you haven't used here before." };
  // NIST 800-63B: refuse passwords that appear in known data breaches (k-anonymity check).
  const seen = await breachCount(next);
  if (seen && seen > 0)
    return { error: `That password has appeared in ${seen.toLocaleString("en")} data breaches, so attackers try it first. Please choose a different one.` };
  const db = await getDb();
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(next), mustChangePassword: false })
    .where(eq(schema.users.id, s.userId));
  // Sign out every other device.
  await db.execute(sql`delete from sessions where user_id = ${s.userId} and id <> ${s.id}`);
  // New session id after a credential change (OWASP Session Management).
  await upgradeSession();
  await audit({ action: "password.changed", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  return { ok: "Password changed. Other devices were signed out." };
}

export async function logoutAction(): Promise<void> {
  const s = await getSession();
  if (s) await audit({ action: "logout", actorId: s.userId, actorEmail: s.user.email, ...(await requestMeta()) });
  await destroySession();
  // ?bye=1 makes the proxy send Clear-Site-Data so the browser drops any cached pages.
  redirect("/login?bye=1");
}
