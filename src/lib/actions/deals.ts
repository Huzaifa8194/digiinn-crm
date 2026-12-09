"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, max, ne } from "drizzle-orm";
import { z } from "zod";
import { num } from "@/lib/numbers";
import { getDb, schema } from "@/db";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, LOST, PIPELINES, PRODUCTS, type DealType } from "@/lib/stages";
import { getRadar } from "@/lib/data/radar";
import { getDealFormOptions, nextRef, type Tx } from "@/lib/data/deals";
import {
  CURRENCIES,
  DISCOUNT_LIMIT,
  TOUCH_KINDS,
  TRIGGER_KINDS,
  addDaysIso,
  addWorkingDays,
  CALLS,
  engTypeForLine,
  packetChecks,
  stepNext,
  todayIso,
  type Packet,
} from "@/app/(app)/deals/rules";

/**
 * Every action answers in plain words: `ok` says what happened, `next` says what happens now
 * (both shown in a toast); `error` says what's wrong and how to fix it.
 */
export type ActionState = { error?: string; ok?: string; next?: string; href?: string; hrefLabel?: string } | undefined;


/* ---------- input helpers ---------- */

const get = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
const uuid = z.uuid();
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "that isn't a real date");
const optDate = z.union([z.literal(""), isoDate]).transform((v) => v || null);
const optText = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .transform((v) => v || null);
const money = num(z.number().finite().min(0).max(1e12));
const fx = num(z.number().finite().gt(0).max(100_000));

const firstIssue = (e: z.ZodError, labels: Record<string, string> = {}) => {
  const i = e.issues[0];
  const field = labels[String(i?.path[0] ?? "")] ?? String(i?.path[0] ?? "a field");
  // Our own messages are written in plain words; zod's built-in ones aren't, so swap them for a plain line.
  const msg = i && (i.code === "custom" || /^[a-z]/.test(i.message)) ? i.message.charAt(0).toLowerCase() + i.message.slice(1) : "it's missing or doesn't look right";
  return `Check ${field}: ${msg}.`;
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

/** Thrown inside a handover transaction when the deal is no longer waiting, so nothing is written. */
class HandoverTaken extends Error {}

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
    title: z.string().trim().min(3, "give the deal a short name of at least 3 characters").max(160),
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
    effortDays: z.union([z.literal(""), num(z.number().min(0).max(9999))]),
    tenderNumber: optText(80),
    tenderPrebid: optDate,
    tenderSubmission: optDate,
    tenderBondReturn: optDate,
    nextStep: z.string().trim().min(3, "every deal needs a next step of at least 3 characters").max(200),
    nextStepDue: isoDate,
  });
const NewDeal = NewDealBase.superRefine((v, ctx) => {
    if (v.accountMode === "existing" && !uuid.safeParse(v.accountId).success)
      ctx.addIssue({ code: "custom", path: ["accountId"], message: "pick a client from the list, or choose New client" });
    if (v.accountMode === "new" && v.newAccountName.length < 2)
      ctx.addIssue({ code: "custom", path: ["newAccountName"], message: "write the new client's company name" });
    if (v.type === "product" && v.line !== "product") ctx.addIssue({ code: "custom", path: ["line"], message: "product deals use the Products service" });
    if (v.line === "product" && !v.product) ctx.addIssue({ code: "custom", path: ["product"], message: "pick which product" });
    if (v.type === "partner" && !v.partnerAccountId) ctx.addIssue({ code: "custom", path: ["partnerAccountId"], message: "pick the partner who registered it" });
  });

const NEW_LABELS: Record<string, string> = {
  accountId: "the client",
  newAccountName: "the client's name",
  title: "the deal name",
  line: "the service",
  product: "the product",
  value: "the price (a number, 0 if not known yet)",
  fxRate: "the exchange rate",
  partnerAccountId: "the partner",
  nextStep: "the next step",
  nextStepDue: "the next step's date",
  expectedClose: "the expected signing date",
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
  if (!owner) return { error: "Pick who owns this deal: someone in sales, or an admin." };
  if (v.accountMode === "existing") {
    const [a] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.id, v.accountId)).limit(1);
    if (!a) return { error: "That client is no longer in the CRM. Pick another, or choose New client." };
  }
  if (v.partnerAccountId) {
    const [p] = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, v.partnerAccountId), eq(schema.accounts.kind, "partner")))
      .limit(1);
    if (!p) return { error: "That partner isn't in our partner list. Pick another, or ask an admin to add them." };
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
  // A redirect can't carry a toast: the deal page shows it from this fixed key.
  redirect(`/deals/${id}?flash=deal-created`);
}

/* ---------- Stage ---------- */

export async function changeStage(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z
    .object({ dealId: uuid, stage: z.string().max(60), lostReason: z.string().trim().max(300) })
    .safeParse({ dealId: get(form, "dealId"), stage: get(form, "stage"), lostReason: get(form, "lostReason") });
  if (!parsed.success) return { error: "Pick a step from the list." };
  const { dealId, stage, lostReason } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists. Go back to Deals and refresh." };
  if (stage !== LOST && !stagesOf(deal.type).includes(stage)) return { error: "That step isn't one of this deal's steps. Pick one from the list." };
  if (stage === deal.stage) return { error: `The deal is already at ${stage}. Pick a different step.` };
  if (deal.handover === "accepted") return { error: "Delivery has accepted this win, so its step is locked. The project page carries it from here." };
  if (stage === LOST && lostReason.length < 5) return { error: "Say why the deal was lost (at least 5 characters), so the team can learn from it." };

  const now = new Date();
  const toWon = stage === "Won";
  const fromWon = deal.stage === "Won";
  const order = stagesOf(deal.type);
  const backwards = stage !== LOST && deal.stage !== LOST && order.indexOf(stage) < order.indexOf(deal.stage);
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
  if (toWon) return { ok: "Deal won!", next: "Now fill in the handover form so Delivery can start. It's open below." };
  if (stage === LOST)
    return { ok: "Marked as lost.", next: "It no longer counts toward the sales goal. If it comes back to life, move it to any step to reopen it." };
  if (deal.stage === LOST) return { ok: `Reopened at ${stage}.`, next: `Next: ${stepNext(stage)} Set a next step with a date.` };
  if (backwards)
    return {
      ok: `Moved back to ${stage}.`,
      next: fromWon ? "The handover form is cancelled for now. Update the next step so the team knows what changed." : "Update the next step so the team knows what changed.",
    };
  return { ok: `Moved to ${stage}.`, next: `Next: ${stepNext(stage)}` };
}

/* ---------- Call ---------- */

export async function changeCall(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z.object({ dealId: uuid, call: z.enum(["commit", "best", "pipeline"]) }).safeParse({ dealId: get(form, "dealId"), call: get(form, "call") });
  if (!parsed.success) return { error: "Pick how sure you are: Sure, Likely or Early." };
  const { dealId, call } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  const label = CALLS.find((c) => c.value === call)?.label ?? call;
  if (deal.call === call) return { ok: `Confidence is already ${label}.` };
  const db = await getDb();
  await db.update(schema.deals).set({ call, updatedAt: new Date() }).where(eq(schema.deals.id, dealId));
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.call", entityType: "deal", entityId: dealId, fields: ["call"], detail: `${deal.call} → ${call}`, ...(await requestMeta()) });
  refresh(dealId);
  return { ok: `Confidence set to ${label}.`, next: "The sales goal forecast now counts this deal as " + label.toLowerCase() + "." };
}

/* ---------- Next step ---------- */

export async function updateNextStep(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const parsed = z
    .object({ dealId: uuid, nextStep: z.string().trim().min(3).max(200), nextStepDue: isoDate })
    .safeParse({ dealId: get(form, "dealId"), nextStep: get(form, "nextStep"), nextStepDue: get(form, "nextStepDue") });
  if (!parsed.success) return { error: "Write the next step (3 to 200 characters) and pick a date for it." };
  const { dealId, nextStep, nextStepDue } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  const db = await getDb();
  await db.update(schema.deals).set({ nextStep, nextStepDue, updatedAt: new Date() }).where(eq(schema.deals.id, dealId));
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.next_step", entityType: "deal", entityId: dealId, fields: ["nextStep", "nextStepDue"], ...(await requestMeta()) });
  refresh(dealId);
  return { ok: "Next step saved.", next: "It shows on the owner's to-do list, and turns red here if the date passes." };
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
  if (!parsed.success) return { error: "Pick what happened and how it went. Notes can be up to 500 characters." };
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
  return { ok: "Contact logged.", next: "It's now the newest ball under Recent contact. If the plan changed, update the next step too." };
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
      discountPct: num(z.number().finite().min(0).max(100)),
      validUntil: optDate,
    })
    .safeParse({
      dealId: get(form, "dealId"),
      currency: get(form, "currency"),
      fxRate: get(form, "fxRate"),
      discountPct: get(form, "discountPct") || "0",
      validUntil: get(form, "validUntil"),
    });
  if (!head.success) return { error: firstIssue(head.error, { fxRate: "the exchange rate", discountPct: "the discount (0 to 100)", validUntil: "the 'valid until' date" }) };

  const items = form.getAll("item").map((x) => (typeof x === "string" ? x.trim() : ""));
  const days = form.getAll("days").map((x) => (typeof x === "string" ? x.trim() : ""));
  const amounts = form.getAll("amount").map((x) => (typeof x === "string" ? x.trim() : ""));
  if (items.length > 30) return { error: "A proposal can have up to 30 lines. Combine some lines and try again." };
  const Line = z.object({
    item: z.string().min(1).max(160),
    days: z.union([z.literal(""), num(z.number().min(0).max(999))]),
    amount: money,
  });
  const lines: { item: string; days?: number; amount: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!items[i] && !days[i] && !amounts[i]) continue;
    const l = Line.safeParse({ item: items[i], days: days[i] ?? "", amount: amounts[i] || "x" });
    if (!l.success) return { error: `Line ${i + 1}: write what it is and its price (days are optional).` };
    lines.push({ item: l.data.item, ...(l.data.days === "" ? {} : { days: l.data.days }), amount: l.data.amount });
  }
  if (!lines.length) return { error: "Add at least one line with what it is and its price." };

  const { dealId, currency, discountPct, validUntil } = head.data;
  const fxRate = currency === "PKR" ? 1 : head.data.fxRate;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage === "Won" || deal.stage === LOST) return { error: "This deal is already won or lost, so it can't get a new proposal." };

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
    ? {
        ok: `Proposal v${version} saved, waiting for approval.`,
        next: `Discounts above ${DISCOUNT_LIMIT}% need an admin's OK. They'll see an Approve button on this deal; until then the old price stands.`,
      }
    : { ok: `Proposal v${version} recorded as sent.`, next: "The deal's value now matches it. Next: agree a follow-up date with the client." };
}

export async function approveProposal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "override");
  const parsed = uuid.safeParse(get(form, "proposalId"));
  if (!parsed.success) return { error: "We couldn't tell which proposal to approve. Refresh the page and try again." };
  const db = await getDb();
  const [p] = await db.select().from(schema.proposals).where(eq(schema.proposals.id, parsed.data)).limit(1);
  if (!p) return { error: "That proposal no longer exists. Refresh the page." };
  if (p.status !== "draft") return { error: "This proposal isn't waiting for approval any more. Refresh the page." };
  const deal = await loadDeal(p.dealId);
  if (!deal) return { error: "This deal no longer exists." };
  // Approving a discount above the limit is admin-sensitive: it needs a fresh "Confirm it's you".
  if (!user.stepUpFresh)
    return {
      error: "Confirm it's you first: approving a discount above the limit needs a fresh sign-in check. Then press Approve again.",
      href: `/step-up?next=${encodeURIComponent(`/deals/${deal.id}`)}&why=approve-discount`,
      hrefLabel: "Confirm it's you",
    };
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
  return { ok: `Discount approved: v${p.version} is now the live proposal.`, next: "The deal's value now matches it. Sales can send it to the client." };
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
  retestsIncluded: z.union([z.literal(""), num(z.number().int().min(0).max(10))]),
  reportFormat: z.string().trim().max(200),
  readout: z.boolean(),
  salesPromises: z.string().trim().max(1500),
  promisesConfirmed: z.boolean(),
});

export async function saveHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const dealId = uuid.safeParse(get(form, "dealId"));
  if (!dealId.success) return { error: "We couldn't tell which deal this is. Refresh the page and try again." };
  const intent = get(form, "intent") === "submit" ? "submit" : "save";
  const raw: Record<string, unknown> = {};
  for (const k of PACKET_FIELDS) raw[k] = k === "readout" || k === "promisesConfirmed" ? form.get(k) === "on" : get(form, k);
  const parsed = PacketInput.safeParse(raw);
  if (!parsed.success)
    return { error: firstIssue(parsed.error, { contractedStart: "the agreed start date", hardDeadline: "the must-finish-by date", retestsIncluded: "free re-checks included (0 to 10)" }) };
  const v = parsed.data;
  // Everything the scope sheet needs travels in the packet, but never credentials: Delivery collects those in the vault.
  if (/password|passwd|pwd\s*[:=]/i.test(`${v.access} ${v.restrictions}`))
    return { error: "Please don't put passwords or logins in this form. Write “logins shared via the vault” instead." };

  const deal = await loadDeal(dealId.data);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won") return { error: "The handover form opens once the deal is Won." };
  const db = await getDb();
  const [existing] = await db.select().from(schema.handovers).where(eq(schema.handovers.dealId, deal.id)).limit(1);
  if (deal.handover === "accepted") return { error: "Delivery has already accepted this form, so it can't change now." };
  if (deal.handover === "pending" && existing?.submittedAt)
    return { error: "The form is with Delivery now. If something needs to change, ask them to send it back with a reason." };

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
    if (missing.length) return { error: `Before Delivery can take it, fill in: ${missing.map((m) => m.label.toLowerCase()).join(", ")}.` };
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
  if (intent === "submit")
    return { ok: "Handover form sent to Delivery.", next: "Delivery has 3 working days to accept it (which opens the project) or send it back with a reason." };
  const ready = packetChecks(data).filter((c) => c.done).length;
  return { ok: "Draft saved.", next: `${ready} of 6 must-haves ready. Send it to Delivery when all six are ticked.` };
}

export async function acceptHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "handoverDecide");
  const dealId = uuid.safeParse(get(form, "dealId"));
  if (!dealId.success) return { error: "We couldn't tell which deal this is. Refresh the page and try again." };
  const deal = await loadDeal(dealId.data);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won" || deal.handover !== "pending") return { error: "There's no handover waiting on this deal any more. Refresh the page." };
  const db = await getDb();
  const [packet] = await db.select().from(schema.handovers).where(eq(schema.handovers.dealId, deal.id)).limit(1);
  if (!packet?.submittedAt) return { error: "Sales hasn't sent the handover form yet. You can accept it once they do." };
  const data = (packet.data ?? {}) as Packet;
  if (packetChecks(data).some((c) => !c.done)) return { error: "The handover form is missing must-haves. Send it back with a reason so sales can finish it." };

  const now = new Date();
  const type = engTypeForLine(deal.line);
  const firstState = LIFECYCLES[type][0].state;
  const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, deal.accountId)).limit(1);
  const becameClient = account && account.kind !== "client";

  let eng: { id: string; ref: string };
  try {
    eng = await withRef(async (tx) => {
      // Claim the handover first, only if it is still waiting. Two people pressing Accept at once:
      // the second finds no pending row, so the transaction rolls back and no second project opens.
      const claimed = await tx
        .update(schema.deals)
        .set({ handover: "accepted", updatedAt: now })
        .where(and(eq(schema.deals.id, deal.id), eq(schema.deals.handover, "pending")))
        .returning({ id: schema.deals.id });
      if (claimed.length === 0) throw new HandoverTaken();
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
  } catch (err) {
    if (err instanceof HandoverTaken) {
      refresh(deal.id, true);
      return { error: "Someone else already accepted this handover." };
    }
    throw err;
  }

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
  // The project page shows the toast from this fixed key (see the flash map in the handover notes).
  redirect(`/engagements/${eng.id}?flash=handover-accepted`);
}

export async function rejectHandover(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "handoverDecide");
  const parsed = z
    .object({ dealId: uuid, reason: z.string().trim().min(10).max(500) })
    .safeParse({ dealId: get(form, "dealId"), reason: get(form, "reason") });
  if (!parsed.success) return { error: "Say what's missing or wrong (10 to 500 characters) so sales can fix it." };
  const { dealId, reason } = parsed.data;
  const deal = await loadDeal(dealId);
  if (!deal) return { error: "This deal no longer exists." };
  if (deal.stage !== "Won" || deal.handover !== "pending") return { error: "There's no handover waiting on this deal any more. Refresh the page." };
  const db = await getDb();
  const now = new Date();
  let taken = false;
  await db
    .transaction(async (tx) => {
      // Only a handover that is still waiting can be sent back (someone may have decided it meanwhile).
      const claimed = await tx
        .update(schema.deals)
        .set({ handover: "rejected", updatedAt: now })
        .where(and(eq(schema.deals.id, dealId), eq(schema.deals.handover, "pending")))
        .returning({ id: schema.deals.id });
      if (claimed.length === 0) throw new HandoverTaken();
      // Clearing submittedAt hands the packet back to sales for editing.
      await tx
        .update(schema.handovers)
        .set({ decidedById: user.id, decidedAt: now, rejectReason: reason, submittedAt: null })
        .where(eq(schema.handovers.dealId, dealId));
      await tx.insert(schema.touches).values({ accountId: deal.accountId, dealId, kind: "note", ball: null, note: `Handover rejected by Delivery: ${reason}`, userId: user.id, at: now });
    })
    .catch((err: unknown) => {
      if (err instanceof HandoverTaken) taken = true;
      else throw err;
    });
  if (taken) {
    refresh(dealId, true);
    return { error: "Someone else already decided this handover. Refresh the page to see where it stands." };
  }
  await audit({ actorId: user.id, actorEmail: user.email, action: "deal.handover.reject", entityType: "deal", entityId: dealId, fields: ["handover", "rejectReason"], ...(await requestMeta()) });
  refresh(dealId, true);
  return {
    ok: "Handover sent back to sales.",
    next: "Sales sees your reason on this deal. When they fix and resend the form, you get a fresh 3 working days to decide.",
  };
}

/* ---------- Renewal radar → deal ---------- */

export async function openRenewalDeal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const key = get(form, "key");
  if (!/^(lic|con|ren|pen|aud|fnd|rtw):[0-9a-f-]{36}$/i.test(key)) return { error: "We couldn't tell which renewal this is. Refresh the page and try again." };
  // Re-derive the item on the server as this user sees it (so sales can't open a deal from a findings or
  // retest-window item they aren't shown); the browser only names it. Neutral wording, so the reason
  // copied into the deal (which sales will read) never carries finding counts or titles.
  const item = (await getRadar(user, 120, { neutralWording: true })).find((i) => i.key === key);
  if (!item) return { error: "That renewal is no longer on the list (it may have been dealt with). Refresh the page." };
  if (item.openDeal)
    return { error: `A deal is already open for this: ${item.openDeal.ref}.`, href: `/deals/${item.openDeal.id}`, hrefLabel: `Open ${item.openDeal.ref}` };

  const db = await getDb();
  const [account] = await db
    .select({ id: schema.accounts.id, name: schema.accounts.name, salesOwnerId: schema.accounts.salesOwnerId })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, item.accountId))
    .limit(1);
  if (!account) return { error: "That client is no longer in the CRM. Refresh the page." };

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
    detail: `${created.ref} opened from Renewals (${item.kind})`,
    ...(await requestMeta()),
  });
  refresh();
  return {
    ok: `Renewal deal ${created.ref} opened for ${account.name}.`,
    next: `It's on the Deals board at the first step (${stage}), with Early confidence. Next: call the client; that's already set as its next step.`,
    href: `/deals/${created.id}`,
    hrefLabel: `Open ${created.ref}`,
  };
}

/* ---------- Fixing mistakes: edit details, delete a contact, delete the deal ---------- */

const optUuid = z.union([z.literal(""), uuid]).transform((v) => v || null);
const DealDetails = z.object({
  dealId: uuid,
  title: z.string().trim().min(3, "give the deal a short name of at least 3 characters").max(160),
  accountId: uuid,
  type: z.enum(["service", "tender", "product", "partner"]),
  line: z.enum(["offensive", "grc", "soc", "infra", "appdata", "product"]),
  product: z.union([z.literal(""), z.enum(PRODUCTS)]),
  partnerAccountId: optUuid,
  stage: z.string().trim().min(1).max(60),
  lostReason: z.string().trim().max(300),
  call: z.enum(["commit", "best", "pipeline"]),
  nextStep: z.string().trim().max(200),
  nextStepDue: optDate,
  expectedClose: optDate,
  value: money,
  currency: z.enum(CURRENCIES),
  fxRate: fx,
  effortDays: z.union([z.literal(""), num(z.number().min(0).max(9999))]),
  triggerKind: z.union([z.literal(""), z.enum(TRIGGER_KINDS.map((t) => t.value) as [string, ...string[]])]),
  triggerFramework: optText(120),
  triggerDeadline: optDate,
  budgetHolder: optText(120),
  procurementRoute: optText(120),
  ownerId: uuid,
  sourcedById: optUuid,
  closedById: optUuid,
  tenderNumber: optText(80),
  tenderPrebid: optDate,
  tenderSubmission: optDate,
  tenderBondReturn: optDate,
});

export type DealEditData = {
  deal: Record<string, string> & { id: string; ref: string; type: DealType };
  locked: boolean;
  canDelete: boolean;
  accounts: { id: string; name: string; city: string | null }[];
  partners: { id: string; name: string }[];
  owners: { id: string; name: string }[];
  /** People who aren't in the owner list any more but are still named on the deal. */
  extraPeople: { id: string; name: string }[];
};

/** Everything the "Edit deal" window needs, loaded when it opens (the Deals board doesn't carry it all). */
export async function loadDealForEdit(dealId: string): Promise<DealEditData | { error: string }> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const id = uuid.safeParse(dealId);
  if (!id.success) return { error: "We couldn't tell which deal this is." };
  const deal = await loadDeal(id.data);
  if (!deal) return { error: "This deal no longer exists." };
  const db = await getDb();
  const [{ accounts, partners, owners }, [eng]] = await Promise.all([
    getDealFormOptions(),
    db.select({ id: schema.engagements.id }).from(schema.engagements).where(eq(schema.engagements.dealId, deal.id)).limit(1),
  ]);
  const named = [deal.ownerId, deal.sourcedById, deal.closedById].filter((x): x is string => !!x && !owners.some((o) => o.id === x));
  const extraPeople = named.length
    ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, named))
    : [];
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const locked = deal.handover === "accepted" || !!eng;
  return {
    deal: {
      id: deal.id,
      ref: deal.ref,
      type: deal.type,
      title: deal.title,
      accountId: deal.accountId,
      line: deal.line,
      product: s(deal.product),
      partnerAccountId: s(deal.partnerAccountId),
      stage: deal.stage,
      lostReason: s(deal.lostReason),
      call: deal.call,
      nextStep: deal.nextStep,
      nextStepDue: s(deal.nextStepDue),
      expectedClose: s(deal.expectedClose),
      value: s(deal.value),
      currency: deal.currency,
      fxRate: s(deal.fxRate),
      effortDays: deal.effortDays ? String(Number(deal.effortDays)) : "",
      triggerKind: s(deal.triggerKind),
      triggerFramework: s(deal.triggerFramework),
      triggerDeadline: s(deal.triggerDeadline),
      budgetHolder: s(deal.budgetHolder),
      procurementRoute: s(deal.procurementRoute),
      ownerId: s(deal.ownerId),
      sourcedById: s(deal.sourcedById),
      closedById: s(deal.closedById),
      tenderNumber: s(deal.tenderNumber),
      tenderPrebid: s(deal.tenderPrebid),
      tenderSubmission: s(deal.tenderSubmission),
      tenderBondReturn: s(deal.tenderBondReturn),
    },
    locked,
    canDelete: !locked && (user.role === "admin" || deal.ownerId === user.id),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, city: a.city })),
    partners: partners.map((a) => ({ id: a.id, name: a.name })),
    owners,
    extraPeople,
  };
}

/** Edit anything about a deal. A step change goes through the same rules as "Move to step" (won → handover, lost → reason). */
export async function updateDealDetails(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const keys = Object.keys(DealDetails.shape) as (keyof typeof DealDetails.shape)[];
  const raw: Record<string, string> = Object.fromEntries(keys.map((k) => [k, get(form, k)]));
  if (raw.currency === "PKR") raw.fxRate = "1";
  const p = DealDetails.safeParse(raw);
  if (!p.success)
    return {
      error: firstIssue(p.error, {
        title: "the deal name",
        accountId: "the client",
        value: "the price",
        fxRate: "the exchange rate",
        ownerId: "who owns it",
        effortDays: "the size of the work",
        expectedClose: "the expected signing date",
        nextStepDue: "the next-step date",
        stage: "the step",
      }),
    };
  const v = p.data;
  if (v.type === "product" && v.line !== "product") return { error: "Product deals use the Products service. Pick Products under Service." };
  if (v.line === "product" && !v.product) return { error: "Pick which product." };
  if (v.type === "partner" && !v.partnerAccountId) return { error: "Pick the partner who registered this deal." };
  if (v.nextStep && v.nextStep.length < 3) return { error: "Write the next step in at least 3 characters, or leave it empty." };

  const deal = await loadDeal(v.dealId);
  if (!deal) return { error: "This deal no longer exists." };
  const db = await getDb();
  const [eng] = await db.select({ id: schema.engagements.id }).from(schema.engagements).where(eq(schema.engagements.dealId, deal.id)).limit(1);
  const locked = deal.handover === "accepted" || !!eng;
  if (locked && (v.type !== deal.type || v.stage !== deal.stage || v.accountId !== deal.accountId))
    return { error: "Delivery has started a project from this deal, so its kind, step and client are locked. Everything else can still change." };

  const stageChange = v.stage !== deal.stage;
  if (stageChange || v.type !== deal.type) {
    if (v.stage !== LOST && !stagesOf(v.type).includes(v.stage)) return { error: "Pick a step from the list for this kind of deal." };
    if (stageChange && v.stage === LOST && v.lostReason.length < 5) return { error: "Say why the deal was lost (at least 5 characters)." };
  }

  const ids = [v.ownerId, v.sourcedById, v.closedById].filter((x): x is string => !!x);
  const people = await db.select({ id: schema.users.id, role: schema.users.role, active: schema.users.active }).from(schema.users).where(inArray(schema.users.id, ids));
  const owner = people.find((x) => x.id === v.ownerId);
  if (!owner || (v.ownerId !== deal.ownerId && (!owner.active || !["sales", "admin"].includes(owner.role))))
    return { error: "Pick an owner from the list: they must be an active sales person or admin." };
  if (ids.some((x) => !people.some((u) => u.id === x))) return { error: "One of the people picked no longer exists. Reload and pick again." };
  const accs = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .where(inArray(schema.accounts.id, [v.accountId, ...(v.partnerAccountId ? [v.partnerAccountId] : [])]));
  if (!accs.some((a) => a.id === v.accountId)) return { error: "That client no longer exists. Pick another one." };
  if (v.partnerAccountId && !accs.some((a) => a.id === v.partnerAccountId)) return { error: "That partner no longer exists. Pick another one." };

  const next = {
    title: v.title,
    accountId: v.accountId,
    type: v.type,
    line: v.type === "product" ? ("product" as const) : v.line,
    product: v.line === "product" || v.type === "product" ? v.product || null : null,
    partnerAccountId: v.type === "partner" ? v.partnerAccountId : null,
    call: v.call,
    nextStep: v.nextStep,
    nextStepDue: v.nextStepDue,
    expectedClose: v.expectedClose,
    value: v.value.toFixed(2),
    currency: v.currency,
    fxRate: v.currency === "PKR" ? "1" : v.fxRate.toFixed(4),
    effortDays: v.effortDays === "" ? null : v.effortDays.toFixed(1),
    triggerKind: (v.triggerKind || null) as (typeof schema.deals.$inferInsert)["triggerKind"],
    triggerFramework: v.triggerFramework,
    triggerDeadline: v.triggerDeadline,
    budgetHolder: v.budgetHolder,
    procurementRoute: v.procurementRoute,
    ownerId: v.ownerId,
    sourcedById: v.sourcedById,
    ...(deal.stage === "Won" && !stageChange ? { closedById: v.closedById } : {}),
    tenderNumber: v.tenderNumber,
    tenderPrebid: v.tenderPrebid,
    tenderSubmission: v.tenderSubmission,
    tenderBondReturn: v.tenderBondReturn,
    ...(deal.stage === LOST && !stageChange && v.lostReason.length >= 5 ? { lostReason: v.lostReason } : {}),
  };
  const before = deal as unknown as Record<string, unknown>;
  const same = (a: unknown, b: unknown) => {
    a = a ?? null;
    b = b ?? null;
    if (a === null || b === null) return a === b;
    const na = Number(a);
    const nb = Number(b);
    return !Number.isNaN(na) && !Number.isNaN(nb) && String(a).trim() !== "" ? na === nb : String(a) === String(b);
  };
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => !same(before[k], next[k]));
  if (!changed.length && !stageChange) return { ok: "Nothing changed.", next: "Everything matches what was already saved." };

  if (changed.length) {
    await db.update(schema.deals).set({ ...next, updatedAt: new Date() }).where(eq(schema.deals.id, v.dealId));
    await audit({ actorId: user.id, actorEmail: user.email, action: "deal.edit", entityType: "deal", entityId: v.dealId, fields: changed, ...(await requestMeta()) });
  }
  if (stageChange) {
    const fd = new FormData();
    fd.set("dealId", v.dealId);
    fd.set("stage", v.stage);
    fd.set("lostReason", v.lostReason);
    const r = await changeStage(undefined, fd);
    if (r?.error) return { error: changed.length ? `Details saved, but the step didn't change: ${r.error}` : r.error };
    refresh(v.dealId, true);
    return { ok: changed.length ? `Deal saved and moved to ${v.stage}.` : `Deal moved to ${v.stage}.`, next: r?.next };
  }
  refresh(v.dealId);
  return { ok: "Deal details saved.", next: "The Deals board and forecast use the new details straight away." };
}

/** Remove a contact that was logged by mistake. Your own, or anyone's if you're an admin. */
export async function deleteTouch(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const id = uuid.safeParse(get(form, "touchId"));
  if (!id.success) return { error: "We couldn't tell which contact to remove. Refresh the page and try again." };
  const db = await getDb();
  const [t] = await db.select().from(schema.touches).where(eq(schema.touches.id, id.data)).limit(1);
  if (!t) return { error: "That contact was already removed." };
  if (t.kind === "stage") return { error: "Step changes are history and can't be removed. Move the deal to the right step instead." };
  if (user.role !== "admin" && t.userId !== user.id) return { error: "You can only remove contacts you logged yourself. Ask an admin to remove this one." };
  await db.delete(schema.touches).where(eq(schema.touches.id, t.id));
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "deal.touch_delete",
    entityType: "deal",
    entityId: t.dealId ?? t.id,
    fields: ["kind", "ball", "note"],
    ...(await requestMeta()),
  });
  if (t.dealId) refresh(t.dealId);
  if (t.accountId) revalidatePath(`/accounts/${t.accountId}`);
  return { ok: "Contact removed.", next: "The recent-contact balls and history no longer show it." };
}

/**
 * Delete a deal created by mistake (a duplicate, the wrong client). Its contacts, proposals and handover go with it.
 * Not once Delivery has opened a project from it: mark it Lost instead, so the project keeps its history.
 */
export async function deleteDeal(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const id = uuid.safeParse(get(form, "dealId"));
  if (!id.success) return { error: "We couldn't tell which deal this is. Refresh the page and try again." };
  const deal = await loadDeal(id.data);
  if (!deal) return { error: "This deal was already deleted." };
  if (user.role !== "admin" && deal.ownerId !== user.id) return { error: "Only the deal's owner or an admin can delete it." };
  if (get(form, "confirmRef").trim().toUpperCase() !== deal.ref.toUpperCase())
    return { error: `Type the deal's reference (${deal.ref}) to confirm you mean this one.` };
  const db = await getDb();
  const [eng] = await db.select({ id: schema.engagements.id }).from(schema.engagements).where(eq(schema.engagements.dealId, deal.id)).limit(1);
  if (deal.handover === "accepted" || eng)
    return { error: "A project was opened from this deal, so it can't be deleted. If it was a mistake, move it to Lost instead." };
  await db.transaction(async (tx) => {
    await tx.update(schema.leads).set({ dealId: null }).where(eq(schema.leads.dealId, deal.id));
    await tx.delete(schema.stageEvents).where(and(eq(schema.stageEvents.entityType, "deal"), eq(schema.stageEvents.entityId, deal.id)));
    await tx.delete(schema.deals).where(eq(schema.deals.id, deal.id));
  });
  await audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "deal.delete",
    entityType: "deal",
    entityId: deal.id,
    fields: ["ref", "title", "value", "stage"],
    ...(await requestMeta()),
  });
  refresh(undefined, true);
  revalidatePath(`/accounts/${deal.accountId}`);
  redirect("/pipeline?flash=deal-deleted");
}
