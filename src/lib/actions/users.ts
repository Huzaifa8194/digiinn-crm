"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, count, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { num } from "@/lib/numbers";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/audit";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { newRecoveryCodes } from "@/lib/auth/totp";
import { clear } from "@/lib/ratelimit";

/**
 * People & access, sessions and the user's own account.
 * Every action re-checks the session, the role and (where it changes access) a fresh step-up.
 * Audit entries record field names only: never passwords, secrets or codes.
 */

export type PeopleState =
  | {
      error?: string;
      ok?: string;
      /** One plain line: what happens next. Shown under the toast. */
      next?: string;
      /** A temporary password, returned once for the admin to hand over. Never stored or logged in plain text. */
      temp?: { name: string; email: string; password: string };
      /** Fresh recovery codes, shown once. */
      codes?: string[];
    }
  | undefined;

/** Result of a simple action: a plain sentence for the toast, and what happens next. */
export type SimpleState = { error?: string; ok?: string; next?: string } | undefined;

const ROLES = ["admin", "sales", "delivery"] as const;
const ROLE_WORD = { admin: "an admin", sales: "Sales", delivery: "Delivery" } as const;

function stepUp(next: string, why: string): never {
  redirect(`/step-up?next=${encodeURIComponent(next)}&why=${encodeURIComponent(why)}`);
}

async function admin(next: string, why: string) {
  const user = await requireUser();
  requireCan(user, "users");
  if (!user.stepUpFresh) stepUp(next, why);
  return user;
}

/** 16 characters from an alphabet without look-alikes (no 0/O, 1/l/I). */
function tempPassword(email: string): string {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  for (;;) {
    let pw = "";
    for (let i = 0; i < 16; i++) pw += A[randomInt(A.length)];
    // Guarantee a mix so it reads as a password, and passes the shared policy.
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && !passwordProblem(pw, email)) return pw;
  }
}

async function otherActiveAdmins(excludeId: string): Promise<number> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.users)
    .where(and(eq(schema.users.role, "admin"), eq(schema.users.active, true), ne(schema.users.id, excludeId)));
  return n;
}

/* ---------------------------------------------------------------------------
   Create a person
   --------------------------------------------------------------------------- */

const CreateSchema = z.object({
  name: z.string().trim().min(2, "Enter their full name.").max(120, "Keep the name under 120 characters."),
  email: z.email("Enter a valid work email.").max(254),
  role: z.enum(ROLES, "Pick a role."),
  title: z.string().trim().max(120, "Keep the title under 120 characters."),
  capacityDays: num(z.number("Capacity is days per week, like 5 or 4.5.")
    .min(0, "Capacity can't be negative.")
    .max(7, "Capacity is at most 7 days a week.")
    .refine((n) => Number.isInteger(n * 2), "Use whole or half days, like 4.5.")),
});

export async function createUserAction(_: PeopleState, form: FormData): Promise<PeopleState> {
  const me = await admin("/users?new=1", "Adding a person");
  const parsed = CreateSchema.safeParse({
    name: form.get("name") ?? "",
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    role: form.get("role"),
    title: form.get("title") ?? "",
    capacityDays: form.get("capacityDays") || 5,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Something in the form isn't right. Check each box and try again." };
  const v = parsed.data;

  const db = await getDb();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, v.email)).limit(1);
  if (exists) return { error: `${v.email} already has an account. Find them in the list and press Manage, then Reset access, instead.` };

  const password = tempPassword(v.email);
  let id: string;
  try {
    const [row] = await db
      .insert(schema.users)
      .values({
        name: v.name,
        email: v.email,
        role: v.role,
        title: v.title,
        capacityDays: String(v.capacityDays),
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
        totpEnabled: false,
      })
      .returning({ id: schema.users.id });
    id = row.id;
  } catch {
    return { error: "That person couldn't be saved. Someone may have just added the same email; reload the page and check the list." };
  }

  await audit({
    actorId: me.id,
    actorEmail: me.email,
    action: "user.create",
    entityType: "user",
    entityId: id,
    fields: ["name", "email", "role", "title", "capacityDays", "passwordHash", "mustChangePassword"],
    detail: `Created as ${v.role}`,
    ...(await requestMeta()),
  });
  revalidatePath("/users");
  revalidatePath("/watchtower");
  return {
    ok: `${v.name}'s account is ready.`,
    next: "What happens next: give them the temporary password in person or by phone. At first sign-in they choose their own password and set up phone sign-in.",
    temp: { name: v.name, email: v.email, password },
  };
}

/* ---------------------------------------------------------------------------
   Manage a person: role, active, unlock, reset access
   --------------------------------------------------------------------------- */

const Id = z.uuid();
const ManageSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("role"), userId: Id, role: z.enum(ROLES) }),
  z.object({ op: z.literal("deactivate"), userId: Id }),
  z.object({ op: z.literal("reactivate"), userId: Id }),
  z.object({ op: z.literal("unlock"), userId: Id }),
  z.object({ op: z.literal("reset"), userId: Id, confirm: z.literal("on", "Tick the box to confirm the reset.") }),
]);

export async function manageUserAction(_: PeopleState, form: FormData): Promise<PeopleState> {
  const me = await admin("/users", "Changing someone's access");
  const parsed = ManageSchema.safeParse(Object.fromEntries(["op", "userId", "role", "confirm"].map((k) => [k, form.get(k) ?? undefined])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "That change wasn't understood. Reload the page and try again." };
  const v = parsed.data;

  const db = await getDb();
  const [target] = await db.select().from(schema.users).where(eq(schema.users.id, v.userId)).limit(1);
  if (!target) return { error: "That person no longer exists. Reload the page to see the current list." };
  const self = target.id === me.id;
  const meta = await requestMeta();
  const base = { actorId: me.id, actorEmail: me.email, entityType: "user", entityId: target.id, ...meta };

  switch (v.op) {
    case "role": {
      if (v.role === target.role) return { ok: `${target.name} is already ${ROLE_WORD[v.role]}.`, next: "Nothing changed." };
      if (self) return { error: "You can't change your own role. Ask another admin to do it." };
      if (target.role === "admin" && target.active && (await otherActiveAdmins(target.id)) === 0) {
        return { error: "This is the only active admin, so the CRM would have nobody to manage it. Make someone else an admin first." };
      }
      await db.update(schema.users).set({ role: v.role }).where(eq(schema.users.id, target.id));
      await audit({ ...base, action: "user.role", fields: ["role"], detail: `${target.role} → ${v.role}` });
      revalidatePath("/users");
      return {
        ok: `${target.name} is now ${ROLE_WORD[v.role]}.`,
        next: "What happens next: the next page they open shows only what this role can see. The change is in the activity record.",
      };
    }
    case "deactivate": {
      if (self) return { error: "You can't switch off your own account. Ask another admin to do it." };
      if (!target.active) return { ok: `${target.name} is already switched off.`, next: "Nothing changed." };
      if (target.role === "admin" && (await otherActiveAdmins(target.id)) === 0) {
        return { error: "This is the only active admin, so the CRM would have nobody to manage it. Make someone else an admin first." };
      }
      await db.update(schema.users).set({ active: false }).where(eq(schema.users.id, target.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
      await audit({ ...base, action: "user.deactivate", fields: ["active", "sessions"], detail: "Deactivated; all sessions ended" });
      revalidatePath("/users");
      revalidatePath("/watchtower");
      return {
        ok: `${target.name} is switched off and signed out everywhere.`,
        next: "What happens next: they can't sign in. Their deals, notes and projects stay as they are. You can turn them back on at any time.",
      };
    }
    case "reactivate": {
      if (target.active) return { ok: `${target.name} is already active.`, next: "Nothing changed." };
      await db.update(schema.users).set({ active: true, failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, target.id));
      await audit({ ...base, action: "user.reactivate", fields: ["active", "failedLogins", "lockedUntil"] });
      revalidatePath("/users");
      return {
        ok: `${target.name} can sign in again.`,
        next: "What happens next: they sign in with their usual password and phone code. Nothing else changed.",
      };
    }
    case "unlock": {
      await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, target.id));
      await clear(`login:acct:${target.email}`);
      await audit({ ...base, action: "user.unlock", fields: ["failedLogins", "lockedUntil"] });
      revalidatePath("/users");
      revalidatePath("/watchtower");
      return {
        ok: `${target.name} is unlocked.`,
        next: "What happens next: they can try their password again straight away. If they've forgotten it, use Reset access instead.",
      };
    }
    case "reset": {
      if (self) return { error: "You can't reset your own access here. Change your password on Your account, or ask another admin." };
      const password = tempPassword(target.email);
      await db
        .update(schema.users)
        .set({
          passwordHash: await hashPassword(password),
          mustChangePassword: true,
          totpSecretEnc: null,
          totpEnabled: false,
          totpLastStep: 0,
          recoveryCodes: [],
          failedLogins: 0,
          lockedUntil: null,
        })
        .where(eq(schema.users.id, target.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, target.id));
      await clear(`login:acct:${target.email}`);
      await audit({
        ...base,
        action: "user.reset_access",
        fields: ["passwordHash", "mustChangePassword", "totpSecretEnc", "totpEnabled", "recoveryCodes", "sessions"],
        detail: "Temporary password issued; two-factor cleared; all sessions ended",
      });
      revalidatePath("/users");
      revalidatePath("/watchtower");
      return {
        ok: `Access reset for ${target.name}.`,
        next: "What happens next: they're signed out everywhere. They sign in with the temporary password below, choose their own, then set up phone sign-in again.",
        temp: { name: target.name, email: target.email, password },
      };
    }
  }
}

/* ---------------------------------------------------------------------------
   Sessions (Watchtower, admin)
   --------------------------------------------------------------------------- */

const SessionId = z.string().regex(/^[a-f0-9]{64}$/);

export async function endSessionAction(_: SimpleState, form: FormData): Promise<SimpleState> {
  const me = await requireUser();
  requireCan(me, "watchtower");
  if (!me.stepUpFresh) stepUp("/watchtower#sessions", "Ending a session");
  const id = SessionId.safeParse(form.get("sessionId"));
  if (!id.success) return { error: "That sign-in had already ended. Reload the page to see who's signed in now." };
  if (id.data === me.sessionId) return { error: "That's the device you're using now. To sign out your other devices, go to Your account." };
  const db = await getDb();
  const [gone] = await db.delete(schema.sessions).where(eq(schema.sessions.id, id.data)).returning({ userId: schema.sessions.userId });
  if (!gone) return { error: "That sign-in had already ended. Reload the page to see who's signed in now." };
  await audit({
    actorId: me.id,
    actorEmail: me.email,
    action: "session.end",
    entityType: "user",
    entityId: gone.userId,
    fields: ["sessions"],
    detail: "One session ended by an admin",
    ...(await requestMeta()),
  });
  revalidatePath("/watchtower");
  return {
    ok: "That device is signed out.",
    next: "What happens next: the next time anyone uses it, the CRM asks for a password and a phone code again.",
  };
}

export async function signOutEverywhereAction(_: SimpleState, form: FormData): Promise<SimpleState> {
  const me = await requireUser();
  requireCan(me, "watchtower");
  if (!me.stepUpFresh) stepUp("/watchtower#sessions", "Signing someone out everywhere");
  const id = Id.safeParse(form.get("userId"));
  if (!id.success) return { error: "That person couldn't be found. Reload the page and try again." };
  if (id.data === me.id) return { error: "That's you. To sign out your other devices, go to Your account." };
  const db = await getDb();
  const gone = await db.delete(schema.sessions).where(eq(schema.sessions.userId, id.data)).returning({ id: schema.sessions.id });
  await audit({
    actorId: me.id,
    actorEmail: me.email,
    action: "session.end_all",
    entityType: "user",
    entityId: id.data,
    fields: ["sessions"],
    detail: `${gone.length} session${gone.length === 1 ? "" : "s"} ended by an admin`,
    ...(await requestMeta()),
  });
  revalidatePath("/watchtower");
  return {
    ok: gone.length === 1 ? "Signed out of 1 device." : `Signed out of ${gone.length} devices.`,
    next: "What happens next: they need their password and a phone code to get back in. Their work is untouched.",
  };
}

/* ---------------------------------------------------------------------------
   Your account
   --------------------------------------------------------------------------- */

export async function regenerateRecoveryCodesAction(_: PeopleState, _form: FormData): Promise<PeopleState> {
  void _form;
  const me = await requireUser();
  if (!me.stepUpFresh) stepUp("/account#backup-codes", "Making new backup codes");
  const db = await getDb();
  const rc = newRecoveryCodes();
  await db.update(schema.users).set({ recoveryCodes: rc.hashed }).where(eq(schema.users.id, me.id));
  await audit({
    actorId: me.id,
    actorEmail: me.email,
    action: "mfa.recovery_regenerated",
    entityType: "user",
    entityId: me.id,
    fields: ["recoveryCodes"],
    ...(await requestMeta()),
  });
  revalidatePath("/account");
  return {
    ok: "Your new backup codes are ready.",
    next: "What happens next: your old codes stopped working. Save these somewhere safe now; they won't be shown again.",
    codes: rc.plain,
  };
}

export async function signOutOtherDevicesAction(_: SimpleState, _form: FormData): Promise<SimpleState> {
  void _form;
  const me = await requireUser();
  const db = await getDb();
  const gone = await db
    .delete(schema.sessions)
    .where(and(eq(schema.sessions.userId, me.id), ne(schema.sessions.id, me.sessionId)))
    .returning({ id: schema.sessions.id });
  await audit({
    actorId: me.id,
    actorEmail: me.email,
    action: "session.end_others",
    entityType: "user",
    entityId: me.id,
    fields: ["sessions"],
    detail: `${gone.length} other session${gone.length === 1 ? "" : "s"} ended`,
    ...(await requestMeta()),
  });
  revalidatePath("/account");
  if (gone.length === 0) return { ok: "No other devices were signed in.", next: "Nothing changed. This device stays signed in." };
  return {
    ok: `Signed out of ${gone.length} other device${gone.length === 1 ? "" : "s"}.`,
    next: "What happens next: this device stays signed in. Anyone using the others must sign in again with your password and a phone code.",
  };
}
