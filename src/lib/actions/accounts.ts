"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/audit";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { CONTACT_ROLES, HEALTH_WORD, canSeeAccount } from "@/lib/data/accounts";

/** What every action returns: a plain sentence, and what happens next. */
type Result = { error?: string; ok?: string; next?: string };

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
  name: "Give the client a name (2 to 160 characters).",
  kind: "Choose whether this is a client, a prospect or a partner.",
  website: "The website can't contain spaces or quotes, e.g. example.com.pk",
  ownerId: "Choose the account manager from the list.",
  salesOwnerId: "Choose the sales person from the list.",
  nextStepDue: "The next-step date isn't a real date. Pick one from the calendar.",
  renewalDate: "The renewal date isn't a real date. Pick one from the calendar.",
  nextAuditDate: "The audit date isn't a real date. Pick one from the calendar.",
  nextStep: "Keep the next step under 300 characters.",
};
const firstHelp = (e: z.ZodError) => HELP[String(e.issues[0]?.path[0] ?? "")] ?? "Some answers need another look. Check the form and try again.";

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

export async function createAccountAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales people and admins can add clients. Ask your sales colleague to add it." };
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
  if (dupe) return { error: `A client called “${v.name}” already exists. Search for it on the Clients page instead.` };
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
  // The client's page shows a toast for this key.
  redirect(`/accounts/${row.id}?flash=client-created`);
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

export async function updateAccountAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales people and admins can change a client's details." };
  const p = updateSchema.safeParse(Object.fromEntries(Object.keys(updateSchema.shape).map((k) => [k, f(form, k)])));
  if (!p.success) return { error: firstHelp(p.error) };
  const { id, ...v } = p.data;
  if (v.ownerId && !(await activeUser(v.ownerId))) return { error: HELP.ownerId };
  if (v.salesOwnerId && !(await activeUser(v.salesOwnerId, ["sales", "admin"]))) return { error: HELP.salesOwnerId };
  const db = await getDb();
  const [old] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, id)).limit(1);
  if (!old) return { error: "This client no longer exists. Go back to Clients." };
  const [dupe] = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(and(sql`lower(${schema.accounts.name}) = lower(${v.name})`, sql`${schema.accounts.id} <> ${id}`))
    .limit(1);
  if (dupe) return { error: `Another client is already called “${v.name}”. Pick a different name.` };
  const changed = (Object.keys(v) as (keyof typeof v)[]).filter((k) => (old[k] ?? null) !== (v[k] ?? null));
  if (!changed.length) return { ok: "Nothing changed.", next: "Everything was already saved like this." };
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
  return {
    ok: "Client details saved.",
    next: changed.includes("kind")
      ? `It's now a ${v.kind}. Everyone sees the change straight away, and it's noted in the history.`
      : "Everyone sees the change straight away.",
  };
}

export async function updateNextStepAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  if (!isSalesSide(user.role)) return { error: "Only sales people and admins can set this client's next step." };
  const p = z
    .object({ id: z.uuid(), nextStep: z.string().trim().min(3).max(300), nextStepDue: optDate })
    .safeParse({ id: f(form, "id"), nextStep: f(form, "nextStep"), nextStepDue: f(form, "nextStepDue") });
  if (!p.success) return { error: "Write the next step (3 to 300 characters) and pick a real date, or leave the date empty." };
  const db = await getDb();
  const res = await db
    .update(schema.accounts)
    .set({ nextStep: p.data.nextStep, nextStepDue: p.data.nextStepDue })
    .where(eq(schema.accounts.id, p.data.id))
    .returning({ id: schema.accounts.id });
  if (!res.length) return { error: "This client no longer exists. Go back to Clients." };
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
  return {
    ok: "Next step saved.",
    next: p.data.nextStepDue
      ? "What happens next: it shows on the owner's Today page on the day it's due, and turns red if it slips."
      : "Tip: add a date so it appears on the owner's Today page when it's due.",
  };
}

export async function updateHealthAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  const p = z
    .object({ id: z.uuid(), health: z.enum(["green", "amber", "red"]), healthNote: str(300) })
    .safeParse({ id: f(form, "id"), health: f(form, "health"), healthNote: f(form, "healthNote") });
  if (!p.success) return { error: "Choose Happy, Needs attention or Unhappy, and keep the note under 300 characters." };
  const db = await getDb();
  const [acc] = await db
    .select({ ownerId: schema.accounts.ownerId, health: schema.accounts.health })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, p.data.id))
    .limit(1);
  if (!acc) return { error: "This client no longer exists. Go back to Clients." };
  // Sales and admins, or the account manager who owns this account.
  if (!isSalesSide(user.role) && acc.ownerId !== user.id) return { error: "Only this client's account manager, sales or an admin can change how the client is doing." };
  if (p.data.health !== "green" && p.data.healthNote.length < 5)
    return {
      error: `Say in a few words why the client ${p.data.health === "amber" ? "needs attention" : "is unhappy"}, so the next person knows (at least 5 characters).`,
    };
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
  return {
    ok: `Saved: the client is now “${HEALTH_WORD[p.data.health]}”.`,
    next:
      p.data.health === "green"
        ? "Everyone sees the client as happy. Nothing else to do."
        : "What happens next: the client card shows this to everyone, and it's flagged on Clients and Renewals until it's back to Happy.",
  };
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

export async function saveContactAction(_: unknown, form: FormData): Promise<Result> {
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
          ? "Give the person a name (2 to 120 characters)."
          : k === "email"
            ? "That email address isn't valid."
            : k === "phone"
              ? "Phone numbers can only use digits, spaces and + ( ) - ."
              : "Some answers need another look. Check the form and try again.",
    };
  }
  const { accountId, contactId, ...v } = p.data;
  const db = await getDb();
  const [acc] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.id, accountId)).limit(1);
  if (!acc) return { error: "This client no longer exists. Go back to Clients." };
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
    if (dupe) return { error: "Another person at this client already uses that email. Edit that person instead." };
  }
  let id = contactId;
  if (contactId) {
    const res = await db
      .update(schema.contacts)
      .set(v)
      .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.accountId, accountId)))
      .returning({ id: schema.contacts.id });
    if (!res.length) return { error: "This person was removed meanwhile. Reload the page." };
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
  return contactId
    ? { ok: `${v.name}'s details saved.`, next: "Their roles decide who we call in an emergency and who receives reports." }
    : {
        ok: `${v.name} added.`,
        next: v.roles.length ? "Their roles show as chips on the client page." : "Tip: tick their roles (Technical, Emergency 24/7…) so the project team knows who to call.",
      };
}

// ---------------------------------------------------------------------------------------------

export async function logAccountTouchAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  const p = z
    .object({
      accountId: z.uuid(),
      kind: z.enum(["email", "call", "meeting", "note"]),
      ball: z.union([z.literal(""), z.enum([".", "1", "2", "4", "6", "W"])]).transform((b) => b || null),
      note: z.string().trim().min(2).max(500),
    })
    .safeParse({ accountId: f(form, "accountId"), kind: f(form, "kind"), ball: f(form, "ball"), note: f(form, "note") });
  if (!p.success) return { error: "Choose what happened and write a short note (2 to 500 characters)." };
  // Re-check visibility: delivery may only touch accounts they manage or work on.
  if (!(await canSeeAccount({ id: user.id, role: user.role }, p.data.accountId))) return { error: "You don't have access to this client. Ask its account manager." };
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
  return {
    ok: "Contact noted.",
    next: p.data.ball ? "It's added to the history and to the recent-contact balls." : "It's added to the client's history.",
  };
}

// ---------------------------------------------------------------------------------------------
// Fixing mistakes: remove a person, delete a client added by mistake.

/** Remove a person from a client (left the company, added twice, wrong client). */
export async function deleteContactAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  requireCan(user, "contactsAll");
  const id = z.uuid().safeParse(f(form, "contactId"));
  if (!id.success) return { error: "We couldn't tell which person to remove. Reload the page and try again." };
  const db = await getDb();
  const [c] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, id.data)).limit(1);
  if (!c) return { error: "This person was already removed. Reload the page." };
  const [eng] = await db
    .select({ ref: schema.engagements.ref })
    .from(schema.engagements)
    .where(eq(schema.engagements.emergencyContactId, c.id))
    .limit(1);
  if (eng) return { error: `${c.name} is the emergency contact on project ${eng.ref}. Pick someone else there first, then remove them.` };
  await db.delete(schema.contacts).where(eq(schema.contacts.id, c.id));
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "contact.delete",
    entityType: "contact",
    entityId: c.id,
    fields: ["name", "title", "email", "phone", "roles"],
    detail: `account ${c.accountId}`,
    ...(await requestMeta()),
  });
  refresh(c.accountId);
  return { ok: `${c.name} removed.`, next: "They no longer show on this client or on its projects." };
}

/**
 * Delete a client added by mistake (a duplicate or a typo). Admins only, and only while nothing hangs off it:
 * a client with deals or projects keeps its history; change its details instead.
 */
export async function deleteAccountAction(_: unknown, form: FormData): Promise<Result> {
  const user = await gate();
  if (user.role !== "admin") return { error: "Only an admin can delete a client." };
  const id = z.uuid().safeParse(f(form, "id"));
  if (!id.success) return { error: "We couldn't tell which client this is. Reload the page and try again." };
  const db = await getDb();
  const [a] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, id.data)).limit(1);
  if (!a) return { error: "This client was already deleted." };
  const [deals] = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.deals)
    .where(sql`${schema.deals.accountId} = ${a.id} or ${schema.deals.partnerAccountId} = ${a.id}`);
  const [engs] = await db.select({ n: sql<number>`count(*)` }).from(schema.engagements).where(eq(schema.engagements.accountId, a.id));
  if (Number(deals?.n) > 0 || Number(engs?.n) > 0)
    return {
      error: `${a.name} has ${Number(deals?.n)} deal(s) and ${Number(engs?.n)} project(s), so it can't be deleted. Delete those deals first if they were mistakes too, or edit the client's details.`,
    };
  await db.transaction(async (tx) => {
    await tx.delete(schema.stageEvents).where(and(eq(schema.stageEvents.entityType, "account"), eq(schema.stageEvents.entityId, a.id)));
    await tx.delete(schema.accounts).where(eq(schema.accounts.id, a.id));
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "account.delete",
    entityType: "account",
    entityId: a.id,
    fields: ["name", "kind"],
    ...(await requestMeta()),
  });
  refresh();
  redirect("/accounts?flash=client-deleted");
}
