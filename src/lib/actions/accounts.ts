"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/audit";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import type { FormState } from "@/lib/auth/actions";
import { CONTACT_ROLES, canSeeAccount } from "@/lib/data/accounts";

const f = (form: FormData, k: string) => {
  const v = form.get(k);
  return typeof v === "string" ? v : "";
};
const str = (max: number) => z.string().trim().max(max);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")));
const optDate = z.union([z.literal(""), isoDate]).transform((s) => s || null);
const optId = z.union([z.literal(""), z.uuid()]).transform((s) => s || null);
const website = z
  .string()
  .trim()
  .max(200)
  .regex(/^[^\s<>"']*$/, "website");

const isSalesSide = (role: string) => role === "admin" || role === "sales";

async function gate() {
  const user = await requireUser();
  requireCan(user, "accounts");
  return user;
}

async function activeUser(id: string, roles?: ("admin" | "sales" | "delivery")[]) {
  const db = await getDb();
  const [u] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.id, id), eq(schema.users.active, true), roles ? inArray(schema.users.role, roles) : undefined))
    .limit(1);
  return !!u;
}

function refresh(accountId?: string) {
  revalidatePath("/accounts");
  if (accountId) revalidatePath(`/accounts/${accountId}`);
  revalidatePath("/today");
}

const HELP: Record<string, string> = {
  name: "Give the account a name (2–160 characters).",
  kind: "Choose client, prospect or partner.",
  website: "The website can't contain spaces or quotes.",
  ownerId: "Choose an account manager from the list.",
  salesOwnerId: "Choose a sales owner from the list.",
  nextStepDue: "The next-step date isn't a real date.",
  renewalDate: "The renewal date isn't a real date.",
  nextAuditDate: "The audit date isn't a real date.",
  nextStep: "Keep the next step under 300 characters.",
};
const firstHelp = (e: z.ZodError) => HELP[String(e.issues[0]?.path[0] ?? "")] ?? "Some fields need another look.";

// ---------------------------------------------------------------------------------------------

const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  kind: z.enum(["client", "prospect", "partner"]),
  industry: str(80),
  city: str(80),
  country: str(80),
  website,
  ownerId: optId,
  salesOwnerId: optId,
});

export async function createAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales and admins can add accounts." };
  const p = createSchema.safeParse({
    name: f(form, "name"),
    kind: f(form, "kind"),
    industry: f(form, "industry"),
    city: f(form, "city"),
    country: f(form, "country"),
    website: f(form, "website"),
    ownerId: f(form, "ownerId"),
    salesOwnerId: f(form, "salesOwnerId"),
  });
  if (!p.success) return { error: firstHelp(p.error) };
  const v = p.data;
  if (v.ownerId && !(await activeUser(v.ownerId))) return { error: HELP.ownerId };
  if (v.salesOwnerId && !(await activeUser(v.salesOwnerId, ["sales", "admin"]))) return { error: HELP.salesOwnerId };
  const db = await getDb();
  const [dupe] = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(sql`lower(${schema.accounts.name}) = lower(${v.name})`)
    .limit(1);
  if (dupe) return { error: `An account called “${v.name}” already exists. Search for it on Accounts instead.` };
  const [row] = await db
    .insert(schema.accounts)
    .values({ ...v, country: v.country || "Pakistan" })
    .returning({ id: schema.accounts.id });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.create",
    entityType: "account",
    entityId: row.id,
    fields: Object.entries(v)
      .filter(([, x]) => x)
      .map(([k]) => k),
    detail: v.kind,
    ...(await requestMeta()),
  });
  refresh(row.id);
  redirect(`/accounts/${row.id}`);
}

// ---------------------------------------------------------------------------------------------

const updateSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(2).max(160),
  kind: z.enum(["client", "prospect", "partner"]),
  industry: str(80),
  city: str(80),
  country: str(80),
  website,
  ownerId: optId,
  salesOwnerId: optId,
  nextStep: str(300),
  nextStepDue: optDate,
  renewalDate: optDate,
  nextAuditFramework: str(80).transform((s) => s || null),
  nextAuditDate: optDate,
  partnerTier: str(40).transform((s) => s || null),
  partnerTerritory: str(120).transform((s) => s || null),
});

export async function updateAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales and admins can edit account details." };
  const p = updateSchema.safeParse(Object.fromEntries(Object.keys(updateSchema.shape).map((k) => [k, f(form, k)])));
  if (!p.success) return { error: firstHelp(p.error) };
  const { id, ...v } = p.data;
  if (v.ownerId && !(await activeUser(v.ownerId))) return { error: HELP.ownerId };
  if (v.salesOwnerId && !(await activeUser(v.salesOwnerId, ["sales", "admin"]))) return { error: HELP.salesOwnerId };
  const db = await getDb();
  const [old] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, id)).limit(1);
  if (!old) return { error: "That account no longer exists." };
  const [dupe] = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(and(sql`lower(${schema.accounts.name}) = lower(${v.name})`, sql`${schema.accounts.id} <> ${id}`))
    .limit(1);
  if (dupe) return { error: `Another account is already called “${v.name}”.` };
  const changed = (Object.keys(v) as (keyof typeof v)[]).filter((k) => (old[k] ?? null) !== (v[k] ?? null));
  if (!changed.length) return { ok: "Nothing changed." };
  await db.update(schema.accounts).set(v).where(eq(schema.accounts.id, id));
  if (changed.includes("kind")) {
    await db.insert(schema.stageEvents).values({ entityType: "account", entityId: id, accountId: id, fromStage: old.kind, toStage: v.kind, byId: user.id });
  }
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.update",
    entityType: "account",
    entityId: id,
    fields: changed,
    detail: changed.includes("kind") ? `${old.kind} → ${v.kind}` : "",
    ...(await requestMeta()),
  });
  refresh(id);
  return { ok: "Account saved." };
}

export async function updateNextStepAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales and admins can set the account's next step." };
  const p = z
    .object({ id: z.uuid(), nextStep: z.string().trim().min(3).max(300), nextStepDue: optDate })
    .safeParse({ id: f(form, "id"), nextStep: f(form, "nextStep"), nextStepDue: f(form, "nextStepDue") });
  if (!p.success) return { error: "Write the next step (3–300 characters) and pick a real date, or leave the date empty." };
  const db = await getDb();
  const res = await db
    .update(schema.accounts)
    .set({ nextStep: p.data.nextStep, nextStepDue: p.data.nextStepDue })
    .where(eq(schema.accounts.id, p.data.id))
    .returning({ id: schema.accounts.id });
  if (!res.length) return { error: "That account no longer exists." };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.next_step",
    entityType: "account",
    entityId: p.data.id,
    fields: ["nextStep", "nextStepDue"],
    ...(await requestMeta()),
  });
  refresh(p.data.id);
  return { ok: "Next step saved." };
}

export async function updateHealthAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = z
    .object({ id: z.uuid(), health: z.enum(["green", "amber", "red"]), healthNote: str(300) })
    .safeParse({ id: f(form, "id"), health: f(form, "health"), healthNote: f(form, "healthNote") });
  if (!p.success) return { error: "Choose green, amber or red, and keep the note under 300 characters." };
  const db = await getDb();
  const [acc] = await db
    .select({ ownerId: schema.accounts.ownerId, health: schema.accounts.health })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, p.data.id))
    .limit(1);
  if (!acc) return { error: "That account no longer exists." };
  // Sales and admins, or the account manager who owns this account.
  if (!isSalesSide(user.role) && acc.ownerId !== user.id) return { error: "Only the account manager, sales or an admin can set health." };
  if (p.data.health !== "green" && p.data.healthNote.length < 5) return { error: "Say why it's amber or red in a few words, so the next person knows." };
  await db.update(schema.accounts).set({ health: p.data.health, healthNote: p.data.healthNote }).where(eq(schema.accounts.id, p.data.id));
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.health",
    entityType: "account",
    entityId: p.data.id,
    fields: ["health", "healthNote"],
    detail: `${acc.health} → ${p.data.health}`,
    ...(await requestMeta()),
  });
  refresh(p.data.id);
  return { ok: "Health saved." };
}

// ---------------------------------------------------------------------------------------------

const contactSchema = z.object({
  accountId: z.uuid(),
  contactId: optId,
  name: z.string().trim().min(2).max(120),
  title: str(120),
  email: z.union([z.literal(""), z.email().max(254)]),
  phone: z.string().trim().max(40).regex(/^[0-9+()\-.\s]*$/),
  roles: z.array(z.enum(CONTACT_ROLES)).max(CONTACT_ROLES.length),
});

export async function saveContactAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  requireCan(user, "contactsAll");
  const p = contactSchema.safeParse({
    accountId: f(form, "accountId"),
    contactId: f(form, "contactId"),
    name: f(form, "name"),
    title: f(form, "title"),
    email: f(form, "email").trim().toLowerCase(),
    phone: f(form, "phone"),
    roles: [...new Set(form.getAll("roles").filter((r): r is string => typeof r === "string"))],
  });
  if (!p.success) {
    const k = String(p.error.issues[0]?.path[0] ?? "");
    return {
      error:
        k === "name"
          ? "Give the contact a name (2–120 characters)."
          : k === "email"
            ? "That email address isn't valid."
            : k === "phone"
              ? "Phone numbers can only use digits, spaces and + ( ) - ."
              : "Some fields need another look.",
    };
  }
  const { accountId, contactId, ...v } = p.data;
  const db = await getDb();
  const [acc] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.id, accountId)).limit(1);
  if (!acc) return { error: "That account no longer exists." };
  if (v.email) {
    const [dupe] = await db
      .select({ id: schema.contacts.id })
      .from(schema.contacts)
      .where(
        and(
          eq(schema.contacts.accountId, accountId),
          sql`lower(${schema.contacts.email}) = ${v.email}`,
          contactId ? sql`${schema.contacts.id} <> ${contactId}` : undefined,
        ),
      )
      .limit(1);
    if (dupe) return { error: "Another contact on this account already uses that email." };
  }
  let id = contactId;
  if (contactId) {
    const res = await db
      .update(schema.contacts)
      .set(v)
      .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.accountId, accountId)))
      .returning({ id: schema.contacts.id });
    if (!res.length) return { error: "That contact no longer exists." };
  } else {
    const [row] = await db.insert(schema.contacts).values({ ...v, accountId }).returning({ id: schema.contacts.id });
    id = row.id;
  }
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: contactId ? "contact.update" : "contact.create",
    entityType: "contact",
    entityId: id!,
    fields: ["name", "title", "email", "phone", "roles"],
    detail: `account ${accountId}`,
    ...(await requestMeta()),
  });
  refresh(accountId);
  return { ok: contactId ? "Contact saved." : "Contact added." };
}

// ---------------------------------------------------------------------------------------------

export async function logAccountTouchAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = z
    .object({
      accountId: z.uuid(),
      kind: z.enum(["email", "call", "meeting", "note"]),
      ball: z.union([z.literal(""), z.enum([".", "1", "2", "4", "6", "W"])]).transform((b) => b || null),
      note: z.string().trim().min(2).max(500),
    })
    .safeParse({ accountId: f(form, "accountId"), kind: f(form, "kind"), ball: f(form, "ball"), note: f(form, "note") });
  if (!p.success) return { error: "Choose what happened and write a short note (2–500 characters)." };
  // Re-check visibility: delivery may only touch accounts they manage or work on.
  if (!(await canSeeAccount({ id: user.id, role: user.role }, p.data.accountId))) return { error: "You don't have access to this account." };
  const db = await getDb();
  await db.insert(schema.touches).values({ accountId: p.data.accountId, kind: p.data.kind, ball: p.data.ball, note: p.data.note, userId: user.id });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.touch",
    entityType: "account",
    entityId: p.data.accountId,
    fields: ["touch"],
    detail: `${p.data.kind}${p.data.ball ? ` · ball ${p.data.ball}` : ""}`,
    ...(await requestMeta()),
  });
  refresh(p.data.accountId);
  return { ok: "Touch logged." };
}
