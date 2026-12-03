"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, max, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, LOST, PIPELINES, PRODUCTS, type DealType } from "@/lib/stages";
import { getRadar } from "@/lib/data/radar";
import { nextRef, type Tx } from "@/lib/data/deals";
import {
  CURRENCIES,
  DISCOUNT_LIMIT,
  TOUCH_KINDS,
  TRIGGER_KINDS,
  addDaysIso,
  addWorkingDays,
  engTypeForLine,
  packetChecks,
  todayIso,
  type Packet,
} from "@/app/(app)/deals/rules";

export type ActionState = { error?: string; ok?: string; href?: string; hrefLabel?: string } | undefined;

/* ---------- input helpers ---------- */

const get = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
const uuid = z.uuid();
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "Not a real date");
const optDate = z.union([z.literal(""), isoDate]).transform((v) => v || null);
const optText = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .transform((v) => v || null);
const money = z.coerce.number().finite().min(0).max(1e12);
const fx = z.coerce.number().finite().gt(0).max(100_000);

const firstIssue = (e: z.ZodError, labels: Record<string, string> = {}) => {
  const i = e.issues[0];
  const field = labels[String(i?.path[0] ?? "")] ?? String(i?.path[0] ?? "a field");
  return `Check ${field}: ${i?.message ?? "invalid value"}.`;
};

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  return e?.code === "23505" || e?.cause?.code === "23505" || /duplicate key/i.test(e?.message ?? "");
}

/** Runs a transaction that allocates a sequential ref; retries if two people grab the same number. */
async function withRef<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getDb();
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(fn);
    } catch (err) {
      if (attempt < 3 && isUniqueViolation(err)) continue;
      throw err;
    }
  }
}

async function loadDeal(id: string) {
  const db = await getDb();
  const [deal] = await db.select().from(schema.deals).where(eq(schema.deals.id, id)).limit(1);
  return deal ?? null;
}

function refresh(dealId?: string, layout = false) {
  if (dealId) revalidatePath(`/deals/${dealId}`);
  revalidatePath("/pipeline");
  revalidatePath("/radar");
  if (layout) revalidatePath("/", "layout");
}

const stagesOf = (t: DealType) => PIPELINES[t].map((s) => s.stage);

/* ---------- New deal ---------- */

const NewDealBase = z.object({
    accountMode: z.enum(["existing", "new"]),
    accountId: z.string(),
    newAccountName: z.string().trim().max(160),
    newAccountCity: z.string().trim().max(80),
    newAccountCountry: z.string().trim().max(80),
    title: z.string().trim().min(3, "Give the deal a title of at least 3 characters").max(160),
    type: z.enum(["service", "tender", "product", "partner"]),
    line: z.enum(["offensive", "grc", "soc", "infra", "appdata", "product"]),
    product: z.union([z.literal(""), z.enum(PRODUCTS)]),
    value: money,
    currency: z.enum(CURRENCIES),
    fxRate: fx,
    expectedClose: optDate,
    call: z.enum(["commit", "best", "pipeline"]),
    ownerId: uuid,
    partnerAccountId: z.union([z.literal(""), uuid]),
    triggerKind: z.union([z.literal(""), z.enum(TRIGGER_KINDS.map((t) => t.value) as [string, ...string[]])]),
    triggerFramework: optText(120),
    triggerDeadline: optDate,
    budgetHolder: optText(120),
    procurementRoute: optText(120),
    effortDays: z.union([z.literal(""), z.coerce.number().min(0).max(9999)]),
    tenderNumber: optText(80),
    tenderPrebid: optDate,
    tenderSubmission: optDate,
    tenderBondReturn: optDate,
    nextStep: z.string().trim().min(3, "Every deal needs a next step").max(200),
    nextStepDue: isoDate,
  });
const NewDeal = NewDealBase.superRefine((v, ctx) => {
    if (v.accountMode === "existing" && !uuid.safeParse(v.accountId).success)
      ctx.addIssue({ code: "custom", path: ["accountId"], message: "Pick an account, or choose New account" });
    if (v.accountMode === "new" && v.newAccountName.length < 2)
      ctx.addIssue({ code: "custom", path: ["newAccountName"], message: "Name the new account" });
    if (v.type === "product" && v.line !== "product") ctx.addIssue({ code: "custom", path: ["line"], message: "Product deals use the Products line" });
    if (v.line === "product" && !v.product) ctx.addIssue({ code: "custom", path: ["product"], message: "Pick which product" });
    if (v.type === "partner" && !v.partnerAccountId) ctx.addIssue({ code: "custom", path: ["partnerAccountId"], message: "Pick the registering partner" });
  });

const NEW_LABELS: Record<string, string> = {
  accountId: "the account",
  newAccountName: "the account name",
  title: "the deal title",
  line: "the service line",
  product: "the product",
  value: "the value",
  fxRate: "the FX rate",
  partnerAccountId: "the partner",
  nextStep: "the next step",
  nextStepDue: "the next step's due date",
  expectedClose: "the expected close",
};

export async function createDeal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = NewDeal.safeParse(Object.fromEntries(Object.keys(NewDealBase.shape).map((k) => [k, get(form, k)])));
  if (!parsed.success) return { error: firstIssue(parsed.error, NEW_LABELS) };
  const v = parsed.data;
  const db = await getDb();

  // The owner must be a live seller or admin; the account/partner must exist.
  const [owner] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.id, v.ownerId), eq(schema.users.active, true), inArray(schema.users.role, ["sales", "admin"])))
    .limit(1);
  if (!owner) return { error: "Pick an owner from sales or admin." };
  if (v.accountMode === "existing") {
    const [a] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.id, v.accountId)).limit(1);
    if (!a) return { error: "That account no longer exists. Pick another or create a new one." };
  }
  if (v.partnerAccountId) {
    const [p] = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, v.partnerAccountId), eq(schema.accounts.kind, "partner")))
      .limit(1);
    if (!p) return { error: "That partner isn't in the partner register." };
  }

  const stage = PIPELINES[v.type][0].stage;
  const { id, ref, accountId, newAccount } = await withRef(async (tx) => {
    let accountId = v.accountId;
    let newAccount = false;
    if (v.accountMode === "new") {
      const [a] = await tx
        .insert(schema.accounts)
        .values({
          name: v.newAccountName,
          city: v.newAccountCity,
          country: v.newAccountCountry || "Pakistan",
          kind: "prospect",
          salesOwnerId: v.ownerId,
        })
        .returning({ id: schema.accounts.id });
      accountId = a.id;
      newAccount = true;
    }
    const ref = await nextRef(tx, "DL");
    const [d] = await tx
      .insert(schema.deals)
      .values({
        ref,
        accountId,
        title: v.title,
        type: v.type,
        line: v.line,
        product: v.line === "product" ? v.product || null : null,
        stage,
        call: v.call,
        value: v.value.toFixed(2),
        currency: v.currency,
        fxRate: v.currency === "PKR" ? "1" : v.fxRate.toFixed(4),
        expectedClose: v.expectedClose,
        ownerId: v.ownerId,
        sourcedById: user.id,
        partnerAccountId: v.type === "partner" ? v.partnerAccountId || null : null,
        triggerKind: (v.triggerKind || null) as (typeof schema.deals.$inferInsert)["triggerKind"],
        triggerFramework: v.triggerFramework,
        triggerDeadline: v.triggerDeadline,
        budgetHolder: v.budgetHolder,
        procurementRoute: v.procurementRoute,
        effortDays: v.effortDays === "" ? null : String(v.effortDays),
        tenderNumber: v.type === "tender" ? v.tenderNumber : null,
        tenderPrebid: v.type === "tender" ? v.tenderPrebid : null,
        tenderSubmission: v.type === "tender" ? v.tenderSubmission : null,
        tenderBondReturn: v.type === "tender" ? v.tenderBondReturn : null,
        nextStep: v.nextStep,
        nextStepDue: v.nextStepDue,
      })
      .returning({ id: schema.deals.id });
    await tx.insert(schema.stageEvents).values({ entityType: "deal", entityId: d.id, accountId, fromStage: null, toStage: stage, byId: user.id });
    return { id: d.id, ref, accountId, newAccount };
  });

  const meta = await requestMeta();
  if (newAccount)
    await audit({ actorId: user.id, actorEmail: user.email, action: "account.create", entityType: "account", entityId: accountId, fields: ["name", "city", "country"], detail: "Created with a new deal", ...meta });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "deal.create",
    entityType: "deal",
    entityId: id,
    fields: ["title", "type", "line", "value", "currency", "fxRate", "call", "trigger", "nextStep"],
    detail: `${ref} opened at ${stage}`,
    ...meta,
  });
  refresh();
  redirect(`/deals/${id}`);
}

/* ---------- Stage ---------- */

export async function changeStage(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z
    .object({ dealId: uuid, stage: z.string().max(60), lostReason: z.string().trim().max(300) })
    .safeParse({ dealId: get(form, "dealId"), stage: get(form, "stage"), lostReason: get(form, "lostReason") });
  if (!parsed.success) return { error: "Pick a stage." };
  const { dealId, stage, lostReason } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (stage !== LOST && !stagesOf(deal.type).includes(stage)) return { error: "That stage isn't part of this pipeline." };
  if (stage === deal.stage) return { error: `The deal is already at ${stage}.` };
  if (deal.handover === "accepted") return { error: "Delivery has accepted this win; the engagement carries it from here." };
  if (stage === LOST && lostReason.length < 5) return { error: "Say why the deal was lost (at least 5 characters) so the Leak report can learn from it." };

  const now = new Date();
  const toWon = stage === "Won";
  const fromWon = deal.stage === "Won";
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.deals)
      .set({
        stage,
        updatedAt: now,
        lostReason: stage === LOST ? lostReason : null,
        ...(toWon
          ? { wonAt: now, closedById: user.id, handover: "pending" as const, handoverDue: addWorkingDays(now, 3) }
          : fromWon
            ? { wonAt: null, closedById: null, handover: "none" as const, handoverDue: null }
            : {}),
      })
      .where(eq(schema.deals.id, dealId));
    if (toWon) {
      await tx.insert(schema.handovers).values({ dealId, data: {} }).onConflictDoNothing();
      // The live proposal is the one the client signed.
      const [live] = await tx
        .select({ id: schema.proposals.id })
        .from(schema.proposals)
        .where(and(eq(schema.proposals.dealId, dealId), eq(schema.proposals.status, "sent")))
        .orderBy(desc(schema.proposals.version))
        .limit(1);
      if (live) await tx.update(schema.proposals).set({ status: "accepted" }).where(eq(schema.proposals.id, live.id));
    }
    await tx.insert(schema.stageEvents).values({ entityType: "deal", entityId: dealId, accountId: deal.accountId, fromStage: deal.stage, toStage: stage, byId: user.id });
    await tx.insert(schema.touches).values({
      accountId: deal.accountId,
      dealId,
      kind: "stage",
      ball: null,
      note: `${deal.stage} → ${stage}${stage === LOST ? `: ${lostReason}` : ""}`,
      userId: user.id,
      at: now,
    });
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "deal.stage",
    entityType: "deal",
    entityId: dealId,
    fields: toWon ? ["stage", "wonAt", "closedById", "handover", "handoverDue"] : stage === LOST ? ["stage", "lostReason"] : ["stage"],
    detail: `${deal.stage} → ${stage}`,
    ...(await requestMeta()),
  });
  refresh(dealId, true);
  return { ok: toWon ? "Won. Fill in the handover packet below and submit it; Delivery has 3 working days to accept." : `Moved to ${stage}.` };
}

/* ---------- Call ---------- */

export async function changeCall(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z.object({ dealId: uuid, call: z.enum(["commit", "best", "pipeline"]) }).safeParse({ dealId: get(form, "dealId"), call: get(form, "call") });
  if (!parsed.success) return { error: "Pick Commit, Best case or Pipeline." };
  const { dealId, call } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.call === call) return undefined;
  const db = await getDb();
  await db.update(schema.deals).set({ call, updatedAt: new Date() }).where(eq(schema.deals.id, dealId));
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.call", entityType: "deal", entityId: dealId, fields: ["call"], detail: `${deal.call} → ${call}`, ...(await requestMeta()) });
  refresh(dealId);
  return { ok: "Call updated." };
}

/* ---------- Next step ---------- */

export async function updateNextStep(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z
    .object({ dealId: uuid, nextStep: z.string().trim().min(3).max(200), nextStepDue: isoDate })
    .safeParse({ dealId: get(form, "dealId"), nextStep: get(form, "nextStep"), nextStepDue: get(form, "nextStepDue") });
  if (!parsed.success) return { error: "Write the next step (3–200 characters) and give it a due date." };
  const { dealId, nextStep, nextStepDue } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  const db = await getDb();
  await db.update(schema.deals).set({ nextStep, nextStepDue, updatedAt: new Date() }).where(eq(schema.deals.id, dealId));
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.next_step", entityType: "deal", entityId: dealId, fields: ["nextStep", "nextStepDue"], ...(await requestMeta()) });
  refresh(dealId);
  return { ok: "Next step saved." };
}

/* ---------- Touch ---------- */

export async function logTouch(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z
    .object({
      dealId: uuid,
      kind: z.enum(TOUCH_KINDS.map((t) => t.value) as [string, ...string[]]),
      ball: z.enum([".", "1", "2", "4", "6", "W"]),
      note: z.string().trim().max(500),
    })
    .safeParse({ dealId: get(form, "dealId"), kind: get(form, "kind"), ball: get(form, "ball"), note: get(form, "note") });
  if (!parsed.success) return { error: "Pick what happened and how it went; notes are up to 500 characters." };
  const { dealId, kind, ball, note } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  const db = await getDb();
  await db.insert(schema.touches).values({
    accountId: deal.accountId,
    dealId,
    kind: kind as (typeof schema.touches.$inferInsert)["kind"],
    ball,
    note,
    userId: user.id,
  });
  await db.update(schema.deals).set({ updatedAt: new Date() }).where(eq(schema.deals.id, dealId));
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.touch", entityType: "deal", entityId: dealId, fields: ["kind", "ball", "note"], ...(await requestMeta()) });
  refresh(dealId);
  return { ok: "Touch logged. It's the newest ball in THIS OVER." };
}

/* ---------- Proposals ---------- */

export async function createProposal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const head = z
    .object({
      dealId: uuid,
      currency: z.enum(CURRENCIES),
      fxRate: fx,
      discountPct: z.coerce.number().finite().min(0).max(100),
      validUntil: optDate,
    })
    .safeParse({
      dealId: get(form, "dealId"),
      currency: get(form, "currency"),
      fxRate: get(form, "fxRate"),
      discountPct: get(form, "discountPct") || "0",
      validUntil: get(form, "validUntil"),
    });
  if (!head.success) return { error: firstIssue(head.error, { fxRate: "the FX rate", discountPct: "the discount", validUntil: "the validity date" }) };

  const items = form.getAll("item").map((x) => (typeof x === "string" ? x.trim() : ""));
  const days = form.getAll("days").map((x) => (typeof x === "string" ? x.trim() : ""));
  const amounts = form.getAll("amount").map((x) => (typeof x === "string" ? x.trim() : ""));
  if (items.length > 30) return { error: "Keep a proposal to 30 lines or fewer." };
  const Line = z.object({
    item: z.string().min(1).max(160),
    days: z.union([z.literal(""), z.coerce.number().min(0).max(999)]),
    amount: money,
  });
  const lines: { item: string; days?: number; amount: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!items[i] && !days[i] && !amounts[i]) continue;
    const l = Line.safeParse({ item: items[i], days: days[i] ?? "", amount: amounts[i] || "x" });
    if (!l.success) return { error: `Line ${i + 1}: give it a description and an amount (days are optional).` };
    lines.push({ item: l.data.item, ...(l.data.days === "" ? {} : { days: l.data.days }), amount: l.data.amount });
  }
  if (!lines.length) return { error: "Add at least one line item with an amount." };

  const { dealId, currency, discountPct, validUntil } = head.data;
  const fxRate = currency === "PKR" ? 1 : head.data.fxRate;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage === "Won" || deal.stage === LOST) return { error: "Proposals are for open deals. This one is closed." };

  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const total = Math.round(subtotal * (1 - discountPct / 100) * 100) / 100;
  const overLimit = discountPct > DISCOUNT_LIMIT;
  const isAdmin = user.role === "admin";
  const status = overLimit && !isAdmin ? "draft" : "sent";

  const db = await getDb();
  const version = await db.transaction(async (tx) => {
    const [{ v }] = await tx.select({ v: max(schema.proposals.version) }).from(schema.proposals).where(eq(schema.proposals.dealId, dealId));
    const version = (v ?? 0) + 1;
    if (status === "sent") {
      await tx
        .update(schema.proposals)
        .set({ status: "superseded" })
        .where(and(eq(schema.proposals.dealId, dealId), inArray(schema.proposals.status, ["sent", "draft"])));
    }
    await tx.insert(schema.proposals).values({
      dealId,
      version,
      currency,
      fxRate: fxRate.toFixed(4),
      lines,
      discountPct: discountPct.toFixed(2),
      total: total.toFixed(2),
      validUntil,
      approvedById: overLimit && isAdmin ? user.id : null,
      status,
    });
    if (status === "sent") {
      // FX is frozen on the proposal date: the deal now carries this proposal's value.
      await tx
        .update(schema.deals)
        .set({ value: total.toFixed(2), currency, fxRate: fxRate.toFixed(4), updatedAt: new Date() })
        .where(eq(schema.deals.id, dealId));
      await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId, kind: "proposal", ball: "2", note: `Proposal v${version} sent`, userId: user.id });
    }
    return version;
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: status === "draft" ? "proposal.draft" : "proposal.send",
    entityType: "deal",
    entityId: dealId,
    fields: ["lines", "discountPct", "total", "currency", "fxRate", "validUntil"],
    detail: `v${version}${overLimit ? `, discount above ${DISCOUNT_LIMIT}%` : ""}`,
    ...(await requestMeta()),
  });
  refresh(dealId);
  return status === "draft"
    ? { ok: `v${version} saved as a draft. A discount above ${DISCOUNT_LIMIT}% needs an admin to approve it before it goes out.` }
    : { ok: `v${version} recorded as sent. The deal value now follows it, at the FX rate frozen today.` };
}

export async function approveProposal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "override");
  const parsed = uuid.safeParse(get(form, "proposalId"));
  if (!parsed.success) return { error: "Unknown proposal." };
  const db = await getDb();
  const [p] = await db.select().from(schema.proposals).where(eq(schema.proposals.id, parsed.data)).limit(1);
  if (!p) return { error: "That proposal no longer exists." };
  if (p.status !== "draft") return { error: "Only drafts wait for approval." };
  const deal = await loadDeal(p.dealId);
  if (!deal) return { error: "This deal no longer exists." };
  await db.transaction(async (tx) => {
    await tx
      .update(schema.proposals)
      .set({ status: "superseded" })
      .where(and(eq(schema.proposals.dealId, p.dealId), ne(schema.proposals.id, p.id), inArray(schema.proposals.status, ["sent", "draft"])));
    await tx.update(schema.proposals).set({ status: "sent", approvedById: user.id }).where(eq(schema.proposals.id, p.id));
    await tx.update(schema.deals).set({ value: p.total, currency: p.currency as "PKR", fxRate: p.fxRate, updatedAt: new Date() }).where(eq(schema.deals.id, p.dealId));
    await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId: p.dealId, kind: "proposal", ball: "2", note: `Proposal v${p.version} approved and sent`, userId: user.id });
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "proposal.approve",
    entityType: "deal",
    entityId: p.dealId,
    fields: ["status", "approvedById"],
    detail: `v${p.version}, discount ${p.discountPct}%`,
    ...(await requestMeta()),
  });
  refresh(p.dealId);
  return { ok: `v${p.version} approved and recorded as sent.` };
}

/* ---------- Handover packet ---------- */

const PACKET_FIELDS = [
  "sowRef",
  "paymentTerms",
  "contractedStart",
  "hardDeadline",
  "deadlineWhy",
  "scopeSummary",
  "exclusions",
  "complianceDriver",
  "restrictions",
  "access",
  "authSigner",
  "retestsIncluded",
  "reportFormat",
  "readout",
  "salesPromises",
  "promisesConfirmed",
] as const;

const PacketInput = z.object({
  sowRef: z.string().trim().max(120),
  paymentTerms: z.string().trim().max(200),
  contractedStart: z.union([z.literal(""), isoDate]),
  hardDeadline: z.union([z.literal(""), isoDate]),
  deadlineWhy: z.string().trim().max(300),
  scopeSummary: z.string().trim().max(2000),
  exclusions: z.string().trim().max(1000),
  complianceDriver: z.string().trim().max(120),
  restrictions: z.string().trim().max(1000),
  access: z.string().trim().max(1000),
  authSigner: z.string().trim().max(120),
  retestsIncluded: z.union([z.literal(""), z.coerce.number().int().min(0).max(10)]),
  reportFormat: z.string().trim().max(200),
  readout: z.boolean(),
  salesPromises: z.string().trim().max(1500),
  promisesConfirmed: z.boolean(),
});

export async function saveHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const dealId = uuid.safeParse(get(form, "dealId"));
  if (!dealId.success) return { error: "Unknown deal." };
  const intent = get(form, "intent") === "submit" ? "submit" : "save";
  const raw: Record<string, unknown> = {};
  for (const k of PACKET_FIELDS) raw[k] = k === "readout" || k === "promisesConfirmed" ? form.get(k) === "on" : get(form, k);
  const parsed = PacketInput.safeParse(raw);
  if (!parsed.success)
    return { error: firstIssue(parsed.error, { contractedStart: "the contracted start", hardDeadline: "the hard deadline", retestsIncluded: "retests included" }) };
  const v = parsed.data;
  // Everything the scope sheet needs travels in the packet, but never credentials: Delivery collects those in the vault.
  if (/password|passwd|pwd\s*[:=]/i.test(`${v.access} ${v.restrictions}`))
    return { error: "Don't put passwords or credentials in the packet. Write “credentials to be shared via vault” instead." };

  const deal = await loadDeal(dealId.data);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won") return { error: "The handover packet opens when the deal is Won." };
  const db = await getDb();
  const [existing] = await db.select().from(schema.handovers).where(eq(schema.handovers.dealId, deal.id)).limit(1);
  if (deal.handover === "accepted") return { error: "Delivery has accepted this packet; it can't change now." };
  if (deal.handover === "pending" && existing?.submittedAt) return { error: "The packet is with Delivery. Ask them to reject it with a reason if something needs to change." };

  const data: Packet = {
    sowRef: v.sowRef || undefined,
    paymentTerms: v.paymentTerms || undefined,
    contractedStart: v.contractedStart || undefined,
    hardDeadline: v.hardDeadline || undefined,
    deadlineWhy: v.deadlineWhy || undefined,
    scopeSummary: v.scopeSummary || undefined,
    exclusions: v.exclusions || undefined,
    complianceDriver: v.complianceDriver || undefined,
    restrictions: v.restrictions || undefined,
    access: v.access || undefined,
    authSigner: v.authSigner || undefined,
    retestsIncluded: v.retestsIncluded === "" ? undefined : v.retestsIncluded,
    reportFormat: v.reportFormat || undefined,
    readout: v.readout,
    salesPromises: v.salesPromises || undefined,
    promisesConfirmed: v.promisesConfirmed,
  };
  if (intent === "submit") {
    const missing = packetChecks(data).filter((c) => !c.done);
    if (missing.length) return { error: `Before Delivery can take it, add: ${missing.map((m) => m.label.toLowerCase()).join(", ")}.` };
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    const submit = intent === "submit" ? { submittedById: user.id, submittedAt: now, decidedById: null, decidedAt: null, rejectReason: null } : {};
    await tx
      .insert(schema.handovers)
      .values({ dealId: deal.id, data, ...submit })
      .onConflictDoUpdate({ target: schema.handovers.dealId, set: { data, ...submit } });
    if (intent === "submit" && deal.handover === "rejected") {
      // Resubmitted after a rejection: Delivery gets a fresh 3-working-day clock.
      await tx.update(schema.deals).set({ handover: "pending", handoverDue: addWorkingDays(now, 3), updatedAt: now }).where(eq(schema.deals.id, deal.id));
    }
    if (intent === "submit") {
      await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId: deal.id, kind: "note", ball: null, note: "Handover packet submitted to Delivery", userId: user.id });
    }
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: intent === "submit" ? "deal.handover.submit" : "deal.handover.save",
    entityType: "deal",
    entityId: deal.id,
    fields: Object.keys(data).filter((k) => data[k as keyof Packet] !== undefined),
    ...(await requestMeta()),
  });
  refresh(deal.id, intent === "submit");
  return { ok: intent === "submit" ? "Packet submitted. Delivery has been given it to accept or reject." : "Draft saved. Submit it when the six checks are green." };
}

export async function acceptHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "handoverDecide");
  const dealId = uuid.safeParse(get(form, "dealId"));
  if (!dealId.success) return { error: "Unknown deal." };
  const deal = await loadDeal(dealId.data);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won" || deal.handover !== "pending") return { error: "There's no handover waiting on this deal." };
  const db = await getDb();
  const [packet] = await db.select().from(schema.handovers).where(eq(schema.handovers.dealId, deal.id)).limit(1);
  if (!packet?.submittedAt) return { error: "Sales hasn't submitted the packet yet." };
  const data = (packet.data ?? {}) as Packet;
  if (packetChecks(data).some((c) => !c.done)) return { error: "The packet is incomplete. Reject it with a reason so sales can finish it." };

  const now = new Date();
  const type = engTypeForLine(deal.line);
  const firstState = LIFECYCLES[type][0].state;
  const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, deal.accountId)).limit(1);
  const becameClient = account && account.kind !== "client";

  const eng = await withRef(async (tx) => {
    const ref = await nextRef(tx, "EN");
    const [e] = await tx
      .insert(schema.engagements)
      .values({
        ref,
        dealId: deal.id,
        accountId: deal.accountId,
        type,
        title: deal.title,
        state: firstState,
        leadUserId: user.id,
        retestsIncluded: data.retestsIncluded ?? (type === "pentest" ? 1 : 0),
        authSigner: type === "pentest" ? data.authSigner ?? null : null,
      })
      .returning({ id: schema.engagements.id });
    await tx.update(schema.deals).set({ handover: "accepted", updatedAt: now }).where(eq(schema.deals.id, deal.id));
    await tx.update(schema.handovers).set({ decidedById: user.id, decidedAt: now, rejectReason: null }).where(eq(schema.handovers.dealId, deal.id));
    await tx
      .update(schema.accounts)
      .set({ kind: "client", ...(account?.ownerId ? {} : { ownerId: user.id }) })
      .where(eq(schema.accounts.id, deal.accountId));
    await tx.insert(schema.stageEvents).values({ entityType: "engagement", entityId: e.id, accountId: deal.accountId, fromStage: null, toStage: firstState, byId: user.id, at: now });
    if (becameClient)
      await tx.insert(schema.stageEvents).values({ entityType: "account", entityId: deal.accountId, accountId: deal.accountId, fromStage: account.kind, toStage: "client", byId: user.id, at: now });
    await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId: deal.id, engagementId: e.id, kind: "note", ball: null, note: `Handover accepted; ${ref} opened`, userId: user.id, at: now });
    return { id: e.id, ref };
  });

  const meta = await requestMeta();
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.handover.accept", entityType: "deal", entityId: deal.id, fields: ["handover", "decidedById", "decidedAt"], detail: `${deal.ref} → ${eng.ref}`, ...meta });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "engagement.create",
    entityType: "engagement",
    entityId: eng.id,
    fields: ["type", "state", "leadUserId", "retestsIncluded"],
    detail: `${eng.ref} from handover of ${deal.ref}`,
    ...meta,
  });
  if (becameClient || !account?.ownerId)
    await audit({ actorId: user.id, actorEmail: user.email, action: "account.update", entityType: "account", entityId: deal.accountId, fields: [...(becameClient ? ["kind"] : []), ...(account?.ownerId ? [] : ["ownerId"])], detail: "From accepted handover", ...meta });
  refresh(deal.id, true);
  revalidatePath("/engagements");
  redirect(`/engagements/${eng.id}`);
}

export async function rejectHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "handoverDecide");
  const parsed = z
    .object({ dealId: uuid, reason: z.string().trim().min(10).max(500) })
    .safeParse({ dealId: get(form, "dealId"), reason: get(form, "reason") });
  if (!parsed.success) return { error: "Say what's missing or wrong (10–500 characters) so sales can fix it." };
  const { dealId, reason } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won" || deal.handover !== "pending") return { error: "There's no handover waiting on this deal." };
  const db = await getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(schema.deals).set({ handover: "rejected", updatedAt: now }).where(eq(schema.deals.id, dealId));
    // Clearing submittedAt hands the packet back to sales for editing.
    await tx
      .update(schema.handovers)
      .set({ decidedById: user.id, decidedAt: now, rejectReason: reason, submittedAt: null })
      .where(eq(schema.handovers.dealId, dealId));
    await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId, kind: "note", ball: null, note: `Handover rejected by Delivery: ${reason}`, userId: user.id, at: now });
  });
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.handover.reject", entityType: "deal", entityId: dealId, fields: ["handover", "rejectReason"], ...(await requestMeta()) });
  refresh(dealId, true);
  return { ok: "Rejected. Sales sees your reason on the deal and in its timeline." };
}

/* ---------- Renewal radar → deal ---------- */

export async function openRenewalDeal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const key = get(form, "key");
  if (!/^(lic|con|ren|pen|aud|fnd|rtw):[0-9a-f-]{36}$/i.test(key)) return { error: "Unknown radar item." };
  // Re-derive the item on the server; the browser only names it. Derived with sales wording so the
  // reason copied into the deal (which sales will read) never carries finding counts or titles.
  const item = (await getRadar({ role: "sales" }, 120)).find((i) => i.key === key);
  if (!item) return { error: "That item has dropped off the radar. Refresh the page." };
  if (item.openDeal) return { error: `${item.openDeal.ref} is already open for this.`, href: `/deals/${item.openDeal.id}`, hrefLabel: `Open ${item.openDeal.ref}` };

  const db = await getDb();
  const [account] = await db
    .select({ id: schema.accounts.id, name: schema.accounts.name, salesOwnerId: schema.accounts.salesOwnerId })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, item.accountId))
    .limit(1);
  if (!account) return { error: "That account no longer exists." };

  // Carry the commercial basis forward from the deal that started this, or the account's latest win.
  let line = item.line;
  let product = item.product;
  let basis: { value: string; currency: "PKR" | "USD" | "AED" | "SAR"; fxRate: string } = { value: "0", currency: "PKR", fxRate: "1" };
  const source = item.sourceDealId ? await loadDeal(item.sourceDealId) : null;
  if (source) basis = { value: source.value, currency: source.currency, fxRate: source.fxRate };
  if (item.key.startsWith("ren:")) {
    const [lastWin] = await db
      .select({ line: schema.deals.line, product: schema.deals.product, value: schema.deals.value, currency: schema.deals.currency, fxRate: schema.deals.fxRate })
      .from(schema.deals)
      .where(and(eq(schema.deals.accountId, account.id), eq(schema.deals.stage, "Won")))
      .orderBy(desc(schema.deals.wonAt))
      .limit(1);
    if (lastWin) {
      line = lastWin.line;
      product = lastWin.product;
      basis = { value: lastWin.value, currency: lastWin.currency, fxRate: lastWin.fxRate };
    }
  }
  const type: DealType = line === "product" ? "product" : "service";
  const stage = PIPELINES[type][0].stage;
  const today = todayIso();
  const due = item.due > today ? (addDaysIso(today, 2) < item.due ? addDaysIso(today, 2) : item.due) : today;

  const created = await withRef(async (tx) => {
    const ref = await nextRef(tx, "DL");
    const [d] = await tx
      .insert(schema.deals)
      .values({
        ref,
        accountId: account.id,
        title: product && !item.dealTitle.includes(product) ? `${product} ${item.dealTitle}` : item.dealTitle,
        type,
        line,
        product: line === "product" ? product ?? null : null,
        stage,
        call: "pipeline",
        value: basis.value,
        currency: basis.currency,
        fxRate: basis.fxRate,
        expectedClose: item.due > today ? item.due : addDaysIso(today, 30),
        ownerId: account.salesOwnerId ?? user.id,
        sourcedById: user.id,
        triggerKind: "renewal",
        triggerFramework: item.reason.slice(0, 120),
        triggerDeadline: item.due,
        nextStep: `Call ${account.name} about: ${item.reason.toLowerCase()}`.slice(0, 200),
        nextStepDue: due,
      })
      .returning({ id: schema.deals.id });
    await tx.insert(schema.stageEvents).values({ entityType: "deal", entityId: d.id, accountId: account.id, fromStage: null, toStage: stage, byId: user.id });
    return { id: d.id, ref };
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "deal.create",
    entityType: "deal",
    entityId: created.id,
    fields: ["title", "type", "line", "trigger", "nextStep"],
    detail: `${created.ref} opened from the renewal radar (${item.kind})`,
    ...(await requestMeta()),
  });
  refresh();
  return { ok: `${created.ref} opened at ${stage}.`, href: `/deals/${created.id}`, hrefLabel: `Open ${created.ref}` };
}
