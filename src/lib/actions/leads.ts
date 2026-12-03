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
import { LINES, PIPELINES, PRODUCTS, type DealType } from "@/lib/stages";
import { STATUS_LABEL, type LeadStatus } from "@/lib/data/leads";
import { nextRef } from "@/lib/data/deals";

/** Thrown inside a transaction to roll back and show the person a plain message. */
class Refusal extends Error {}

async function gate() {
  const user = await requireUser();
  requireCan(user, "leads");
  return user;
}

const id = z.uuid();
const str = (max: number) => z.string().trim().max(max);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "Not a real date");
const optDate = z.union([z.literal(""), isoDate]).transform((s) => s || null);
const f = (form: FormData, k: string) => {
  const v = form.get(k);
  return typeof v === "string" ? v : "";
};

const OPEN: LeadStatus[] = ["new", "contacted", "qualified"];

function refresh(leadId: string) {
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/today");
}

async function isSeller(userId: string) {
  const db = await getDb();
  const [u] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), eq(schema.users.active, true), inArray(schema.users.role, ["sales", "admin"])))
    .limit(1);
  return !!u;
}

/** Moves a lead to a new status, logging the stage event. Returns the old status, or a refusal message. */
async function moveStatus(
  leadId: string,
  allowedFrom: LeadStatus[],
  to: LeadStatus | ((lead: { status: LeadStatus; firstTouchAt: Date | null }) => LeadStatus),
  byId: string,
  opts: { touch?: { kind: "email" | "call" | "meeting" | "note"; ball: "1" | "4" | null; note: string }; stampTouch?: boolean } = {},
): Promise<{ from: LeadStatus; to: LeadStatus } | { error: string }> {
  const db = await getDb();
  try {
    return await db.transaction(async (tx) => {
      const [lead] = await tx
        .select({ status: schema.leads.status, firstTouchAt: schema.leads.firstTouchAt })
        .from(schema.leads)
        .where(eq(schema.leads.id, leadId))
        .for("update")
        .limit(1);
      if (!lead) throw new Refusal("That lead no longer exists.");
      if (!allowedFrom.includes(lead.status)) throw new Refusal(`This lead is already ${STATUS_LABEL[lead.status].toLowerCase()}. Reload the page.`);
      const next = typeof to === "function" ? to(lead) : to;
      const now = new Date();
      await tx
        .update(schema.leads)
        .set({ status: next, ...(opts.stampTouch && !lead.firstTouchAt ? { firstTouchAt: now } : {}) })
        .where(eq(schema.leads.id, leadId));
      if (opts.touch) {
        await tx.insert(schema.touches).values({ leadId, kind: opts.touch.kind, ball: opts.touch.ball, note: opts.touch.note, at: now, userId: byId });
      }
      if (next !== lead.status) {
        await tx.insert(schema.stageEvents).values({ entityType: "lead", entityId: leadId, fromStage: lead.status, toStage: next, at: now, byId });
      }
      return { from: lead.status, to: next };
    });
  } catch (e) {
    if (e instanceof Refusal) return { error: e.message };
    throw e;
  }
}

export async function assignLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = z.object({ id, ownerId: z.union([z.literal(""), z.uuid()]) }).safeParse({ id: f(form, "id"), ownerId: f(form, "ownerId") });
  if (!p.success) return { error: "Pick someone from the list." };
  const ownerId = p.data.ownerId || null;
  if (ownerId && !(await isSeller(ownerId))) return { error: "Leads can only go to active sales people or admins." };
  const db = await getDb();
  const res = await db.update(schema.leads).set({ ownerId }).where(eq(schema.leads.id, p.data.id)).returning({ id: schema.leads.id });
  if (!res.length) return { error: "That lead no longer exists." };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.assign",
    entityType: "lead",
    entityId: p.data.id,
    fields: ["ownerId"],
    detail: ownerId ? "Owner set" : "Owner cleared",
    ...(await requestMeta()),
  });
  refresh(p.data.id);
  return { ok: ownerId ? "Owner saved." : "Lead is unassigned." };
}

/** Logs a reply to the visitor. The first one stops the response clock and moves New → Contacted. */
export async function touchLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = z
    .object({ id, channel: z.enum(["email", "call", "meeting"]), note: str(1000) })
    .safeParse({ id: f(form, "id"), channel: f(form, "channel"), note: f(form, "note") });
  if (!p.success) return { error: "Choose how you replied (email, call or meeting) and keep the note under 1,000 characters." };
  const r = await moveStatus(p.data.id, OPEN, (l) => (l.status === "new" ? "contacted" : l.status), user.id, {
    stampTouch: true,
    touch: { kind: p.data.channel, ball: p.data.channel === "meeting" ? "4" : "1", note: p.data.note },
  });
  if ("error" in r) return { error: r.error };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.touch",
    entityType: "lead",
    entityId: p.data.id,
    fields: r.from === "new" ? ["firstTouchAt", "status"] : ["touch"],
    detail: `${p.data.channel}${r.from === "new" ? " · New → Contacted" : ""}`,
    ...(await requestMeta()),
  });
  refresh(p.data.id);
  return { ok: r.from === "new" ? "Marked contacted. The response clock has stopped." : "Touch logged." };
}

export async function qualifyLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = id.safeParse(f(form, "id"));
  if (!p.success) return { error: "That lead couldn't be found." };
  const r = await moveStatus(p.data, ["new", "contacted"], "qualified", user.id, { stampTouch: true });
  if ("error" in r) return { error: r.error };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.status",
    entityType: "lead",
    entityId: p.data,
    fields: ["status"],
    detail: `${STATUS_LABEL[r.from]} → Qualified`,
    ...(await requestMeta()),
  });
  refresh(p.data);
  return { ok: "Qualified. Convert it to a deal when there is something to scope." };
}

export async function closeLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = z
    .object({ id, reason: z.string().trim().min(3, "short").max(300) })
    .safeParse({ id: f(form, "id"), reason: f(form, "reason") });
  if (!p.success) return { error: "Say in a few words why it's no fit (3–300 characters)." };
  const r = await moveStatus(p.data.id, OPEN, "closed", user.id, { touch: { kind: "note", ball: null, note: `Closed, no fit: ${p.data.reason}` } });
  if ("error" in r) return { error: r.error };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.status",
    entityType: "lead",
    entityId: p.data.id,
    fields: ["status", "closeReason"],
    detail: `${STATUS_LABEL[r.from]} → Closed`,
    ...(await requestMeta()),
  });
  refresh(p.data.id);
  return { ok: "Closed as no fit." };
}

export async function spamLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = id.safeParse(f(form, "id"));
  if (!p.success) return { error: "That lead couldn't be found." };
  const r = await moveStatus(p.data, [...OPEN, "closed"], "spam", user.id);
  if ("error" in r) return { error: r.error };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.status",
    entityType: "lead",
    entityId: p.data,
    fields: ["status"],
    detail: `${STATUS_LABEL[r.from]} → Spam`,
    ...(await requestMeta()),
  });
  refresh(p.data);
  return { ok: "Marked as spam. It no longer counts on the response clock." };
}

export async function reopenLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = id.safeParse(f(form, "id"));
  if (!p.success) return { error: "That lead couldn't be found." };
  const r = await moveStatus(p.data, ["closed", "spam"], (l) => (l.firstTouchAt ? "contacted" : "new"), user.id);
  if ("error" in r) return { error: r.error };
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "lead.status",
    entityType: "lead",
    entityId: p.data,
    fields: ["status"],
    detail: `${STATUS_LABEL[r.from]} → ${STATUS_LABEL[r.to]}`,
    ...(await requestMeta()),
  });
  refresh(p.data);
  return { ok: `Reopened as ${STATUS_LABEL[r.to].toLowerCase()}.` };
}

// ---------------------------------------------------------------------------------------------
// Convert to deal
// ---------------------------------------------------------------------------------------------

const DEAL_TYPES = ["service", "tender", "product", "partner"] as const;
const LINE_KEYS = Object.keys(LINES) as [keyof typeof LINES, ...(keyof typeof LINES)[]];
const CURRENCIES = ["PKR", "USD", "AED", "SAR"] as const;

const convertSchema = z
  .object({
    id,
    accountMode: z.enum(["existing", "new"]),
    accountId: z.union([z.literal(""), z.uuid()]),
    accountName: str(160),
    accountKind: z.enum(["prospect", "partner"]),
    accountCountry: str(80),
    accountCity: str(80),
    accountIndustry: str(80),
    accountWebsite: str(200),
    addContact: z.boolean(),
    contactName: str(120),
    contactTitle: str(120),
    contactEmail: z.union([z.literal(""), z.email().max(254)]),
    contactPhone: z.string().trim().max(40).regex(/^[0-9+()\-.\s]*$/, "phone"),
    title: z.string().trim().min(3).max(200),
    type: z.enum(DEAL_TYPES),
    line: z.enum(LINE_KEYS),
    product: z.union([z.literal(""), z.enum(PRODUCTS)]),
    value: z.coerce.number().min(0).max(1e12),
    currency: z.enum(CURRENCIES),
    fxRate: z.coerce.number().positive().max(100_000),
    ownerId: z.uuid(),
    nextStep: z.string().trim().min(3).max(300),
    nextStepDue: optDate,
  })
  .superRefine((v, ctx) => {
    if (v.accountMode === "existing" && !v.accountId) ctx.addIssue({ code: "custom", path: ["accountId"], message: "account" });
    if (v.accountMode === "new" && v.accountName.length < 2) ctx.addIssue({ code: "custom", path: ["accountName"], message: "accountName" });
  });

const FIELD_HELP: Record<string, string> = {
  accountId: "Choose the existing account, or switch to creating a new prospect.",
  accountName: "Give the new account a name (at least 2 characters).",
  contactEmail: "The contact email isn't a valid address.",
  contactPhone: "Phone numbers can only use digits, spaces and + ( ) - .",
  title: "Give the deal a title (3–200 characters).",
  value: "Value must be a number, 0 or more.",
  fxRate: "FX rate must be a positive number (PKR per unit).",
  ownerId: "Choose who owns the deal.",
  nextStep: "Every deal needs a next step (3–300 characters).",
  nextStepDue: "The next-step date isn't a real date.",
  type: "Choose a deal type.",
  line: "Choose a service line.",
  product: "Choose a product from the list, or none.",
};

export async function convertLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await gate();
  const p = convertSchema.safeParse({
    id: f(form, "id"),
    accountMode: f(form, "accountMode") || "new",
    accountId: f(form, "accountId"),
    accountName: f(form, "accountName"),
    accountKind: f(form, "accountKind") || "prospect",
    accountCountry: f(form, "accountCountry"),
    accountCity: f(form, "accountCity"),
    accountIndustry: f(form, "accountIndustry"),
    accountWebsite: f(form, "accountWebsite"),
    addContact: form.get("addContact") === "on",
    contactName: f(form, "contactName"),
    contactTitle: f(form, "contactTitle"),
    contactEmail: f(form, "contactEmail").trim().toLowerCase(),
    contactPhone: f(form, "contactPhone"),
    title: f(form, "title"),
    type: f(form, "type"),
    line: f(form, "line"),
    product: f(form, "product"),
    value: f(form, "value") || "0",
    currency: f(form, "currency") || "PKR",
    fxRate: f(form, "currency") === "PKR" || !f(form, "currency") ? "1" : f(form, "fxRate"),
    ownerId: f(form, "ownerId"),
    nextStep: f(form, "nextStep"),
    nextStepDue: f(form, "nextStepDue"),
  });
  if (!p.success) {
    const key = String(p.error.issues[0]?.path[0] ?? "");
    return { error: FIELD_HELP[key] ?? "Some fields need another look." };
  }
  const v = p.data;
  if (!(await isSeller(v.ownerId))) return { error: "Deals can only be owned by active sales people or admins." };
  if (v.addContact && !v.contactName && !v.contactEmail) return { error: "Give the contact a name or an email, or untick “Add as a contact”." };

  const db = await getDb();
  const type: DealType = v.type;
  const firstStage = PIPELINES[type][0].stage;
  let out: { dealId: string; ref: string; accountId: string; accountCreated: boolean; contactId: string | null; from: LeadStatus };
  try {
    out = await db.transaction(async (tx) => {
      const [lead] = await tx
        .select({ status: schema.leads.status, kind: schema.leads.kind, firstTouchAt: schema.leads.firstTouchAt, ownerId: schema.leads.ownerId })
        .from(schema.leads)
        .where(eq(schema.leads.id, v.id))
        .for("update")
        .limit(1);
      if (!lead) throw new Refusal("That lead no longer exists.");
      if (!OPEN.includes(lead.status)) throw new Refusal(`This lead is ${STATUS_LABEL[lead.status].toLowerCase()} and can't be converted.`);

      // Account: the chosen one, or a new prospect (unless one with that name appeared meanwhile).
      let accountId: string;
      let accountCreated = false;
      if (v.accountMode === "existing") {
        const [a] = await tx.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.id, v.accountId)).limit(1);
        if (!a) throw new Refusal("That account no longer exists. Choose “Create a new prospect”.");
        accountId = a.id;
      } else {
        const [dupe] = await tx
          .select({ id: schema.accounts.id })
          .from(schema.accounts)
          .where(sql`lower(${schema.accounts.name}) = lower(${v.accountName})`)
          .limit(1);
        if (dupe) throw new Refusal(`An account called “${v.accountName}” already exists. Reload and choose it instead.`);
        const [a] = await tx
          .insert(schema.accounts)
          .values({
            name: v.accountName,
            kind: v.accountKind,
            country: v.accountCountry || "Pakistan",
            city: v.accountCity,
            industry: v.accountIndustry,
            website: v.accountWebsite,
            salesOwnerId: v.ownerId,
          })
          .returning({ id: schema.accounts.id });
        accountId = a.id;
        accountCreated = true;
      }

      // Contact: reuse one with the same email on this account, never duplicate it.
      let contactId: string | null = null;
      if (v.addContact) {
        const existing = v.contactEmail
          ? (
              await tx
                .select({ id: schema.contacts.id })
                .from(schema.contacts)
                .where(and(eq(schema.contacts.accountId, accountId), sql`lower(${schema.contacts.email}) = ${v.contactEmail}`))
                .limit(1)
            )[0]
          : undefined;
        if (!existing) {
          const [c] = await tx
            .insert(schema.contacts)
            .values({
              accountId,
              name: v.contactName || v.contactEmail,
              title: v.contactTitle,
              email: v.contactEmail,
              phone: v.contactPhone,
              roles: [],
            })
            .returning({ id: schema.contacts.id });
          contactId = c.id;
        }
      }

      // Deal ref: next DL-number, serialised so two conversions can't pick the same one.
      await tx.execute(sql`select pg_advisory_xact_lock(4242361)`);
      const ref = await nextRef(tx, "DL");
      const now = new Date();
      const [deal] = await tx
        .insert(schema.deals)
        .values({
          ref,
          accountId,
          title: v.title,
          type,
          line: v.line,
          product: v.product || null,
          stage: firstStage,
          call: "pipeline",
          value: String(v.value),
          currency: v.currency,
          fxRate: String(v.currency === "PKR" ? 1 : v.fxRate),
          ownerId: v.ownerId,
          sourcedById: lead.ownerId ?? user.id,
          nextStep: v.nextStep,
          nextStepDue: v.nextStepDue,
          handover: "none",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.deals.id });

      await tx
        .update(schema.leads)
        .set({ status: "converted", dealId: deal.id, firstTouchAt: lead.firstTouchAt ?? now, ownerId: lead.ownerId ?? v.ownerId })
        .where(eq(schema.leads.id, v.id));
      // The lead's touches follow it onto the account and the deal.
      await tx.update(schema.touches).set({ accountId, dealId: deal.id }).where(eq(schema.touches.leadId, v.id));
      await tx.insert(schema.touches).values({ accountId, dealId: deal.id, leadId: v.id, kind: "note", ball: null, note: "Converted from a website lead", at: now, userId: user.id });
      await tx.insert(schema.stageEvents).values([
        { entityType: "lead", entityId: v.id, accountId, fromStage: lead.status, toStage: "converted", at: now, byId: user.id },
        { entityType: "deal", entityId: deal.id, accountId, fromStage: null, toStage: firstStage, at: now, byId: user.id },
      ]);
      return { dealId: deal.id, ref, accountId, accountCreated, contactId, from: lead.status };
    });
  } catch (e) {
    if (e instanceof Refusal) return { error: e.message };
    if (typeof e === "object" && e && "code" in e && (e as { code?: string }).code === "23505") {
      return { error: "Someone created a deal at the same moment. Press Convert again." };
    }
    throw e;
  }

  const meta = await requestMeta();
  const base = { actorId: user.id, actorEmail: user.email, ...meta };
  if (out.accountCreated) {
    await audit({ ...base, action: "account.create", entityType: "account", entityId: out.accountId, fields: ["name", "kind", "country", "city", "industry", "website", "salesOwnerId"], detail: "From website lead" });
  }
  if (out.contactId) {
    await audit({ ...base, action: "contact.create", entityType: "contact", entityId: out.contactId, fields: ["name", "title", "email", "phone"], detail: "From website lead" });
  }
  await audit({ ...base, action: "deal.create", entityType: "deal", entityId: out.dealId, fields: ["title", "type", "line", "value", "currency", "stage", "ownerId", "nextStep"], detail: `${out.ref} · ${firstStage}` });
  await audit({ ...base, action: "lead.convert", entityType: "lead", entityId: v.id, fields: ["status", "dealId"], detail: `${STATUS_LABEL[out.from]} → Converted · ${out.ref}` });

  refresh(v.id);
  revalidatePath("/pipeline");
  revalidatePath("/accounts");
  revalidatePath(`/accounts/${out.accountId}`);
  redirect(`/deals/${out.dealId}`);
}
