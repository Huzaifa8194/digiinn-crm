"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, type EngType } from "@/lib/stages";
import { APPROACHES, ASSET_TYPES, canWorkOn, gateMissing, isOffensive } from "@/lib/data/engagements";
import { dayNum, isoWeek, mondayOf, todayIso, weeklyLoad, d1 } from "@/lib/data/bench";

export type EngFormState =
  | { error?: string; ok?: string; warn?: string; missing?: string[]; blocked?: boolean; at?: number }
  | undefined;

/* ----------------------------------------------------------------------------
   Shared guards
   ---------------------------------------------------------------------------- */

const uuid = z.uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date").refine((s) => !Number.isNaN(Date.parse(s)), "Not a real date");
const optDate = z.union([z.literal(""), isoDate]).transform((v) => (v === "" ? null : v));
const str = (form: FormData, k: string) => String(form.get(k) ?? "").trim();
const path = (id: string) => `/engagements/${id}`;

type Guarded = {
  user: Awaited<ReturnType<typeof requireUser>>;
  eng: typeof schema.engagements.$inferSelect;
  isLead: boolean;
};

/**
 * Re-checks everything the page already checked: signed in, the capability, the engagement
 * exists, and this user leads or is assigned to it (admin: always). Never trusts the page.
 */
async function guard(rawId: unknown, opts: { leadOnly?: boolean; cap?: "engagementDetail" | "findings" } = {}): Promise<Guarded | { error: string }> {
  const user = await requireUser();
  requireCan(user, opts.cap ?? "engagementDetail");
  const id = uuid.safeParse(rawId);
  if (!id.success) return { error: "That engagement doesn't exist." };
  const access = await canWorkOn(user, id.data);
  if (!access.ok) {
    await audit({ actorId: user.id, actorEmail: user.email, action: "engagement.denied", entityType: "engagement", entityId: id.data, ...(await requestMeta()) });
    return { error: "You're not on this engagement's team." };
  }
  if (opts.leadOnly && !access.isLead) return { error: "Only the engagement lead or an admin can change the team." };
  const db = await getDb();
  const [eng] = await db.select().from(schema.engagements).where(eq(schema.engagements.id, id.data)).limit(1);
  if (!eng) return { error: "That engagement doesn't exist." };
  return { user, eng, isLead: access.isLead };
}

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

async function log(g: Guarded, action: string, fields: string[], detail = "") {
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action,
    entityType: "engagement",
    entityId: g.eng.id,
    fields,
    detail,
    ...(await requestMeta()),
  });
}

function done(id: string, also: string[] = []) {
  revalidatePath(path(id));
  revalidatePath("/engagements");
  also.forEach((p) => revalidatePath(p));
}

/* ----------------------------------------------------------------------------
   State transitions with gates
   ---------------------------------------------------------------------------- */

export async function changeStateAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const { user, eng } = g;
  const to = str(form, "to");
  const life = LIFECYCLES[eng.type as EngType].map((s) => s.state);
  if (!life.includes(to)) return { error: "Pick a state from this engagement's lifecycle." };
  if (to === eng.state) return { error: `It's already ${to}.` };

  const db = await getDb();
  const [deal] = eng.dealId
    ? await db.select({ handover: schema.deals.handover }).from(schema.deals).where(eq(schema.deals.id, eng.dealId)).limit(1)
    : [];
  const [contact] = eng.emergencyContactId
    ? await db
        .select({ id: schema.contacts.id, name: schema.contacts.name, phone: schema.contacts.phone })
        .from(schema.contacts)
        .where(and(eq(schema.contacts.id, eng.emergencyContactId), eq(schema.contacts.accountId, eng.accountId)))
        .limit(1)
    : [];
  const missing = gateMissing(eng, to, { handover: deal?.handover ?? null, contact: contact ?? null });

  const wantsOverride = form.get("override") === "1";
  let overrideReason: string | null = null;
  if (missing.length) {
    if (!wantsOverride) return { error: `Can't move to ${to} yet.`, missing, blocked: true };
    if (!can(user.role, "override")) return { error: "Only an admin can override a gate.", missing, blocked: true };
    const reason = z.string().trim().min(10, "Write a reason of at least 10 characters.").max(500, "Keep the reason under 500 characters.").safeParse(form.get("reason") ?? "");
    if (!reason.success) return { error: firstIssue(reason.error), missing, blocked: true };
    if (!user.stepUpFresh) {
      redirect(`/step-up?next=${encodeURIComponent(path(eng.id))}&why=${encodeURIComponent("Overriding a gate")}`);
    }
    overrideReason = reason.data;
  }

  const today = todayIso();
  await db
    .update(schema.engagements)
    .set({
      state: to,
      ...(overrideReason ? { overrideReason } : {}),
      ...(to === "Delivered" && !eng.deliveredAt ? { deliveredAt: today } : {}),
    })
    .where(eq(schema.engagements.id, eng.id));
  await db.insert(schema.stageEvents).values({
    entityType: "engagement",
    entityId: eng.id,
    accountId: eng.accountId,
    fromStage: eng.state,
    toStage: to,
    byId: user.id,
  });
  if (overrideReason) {
    await log(g, "gate.override", ["state", "overrideReason"], `${eng.ref}: ${eng.state} → ${to}; skipped ${missing.length} gate item(s)`);
  }
  await log(g, "engagement.state", ["state", ...(to === "Delivered" && !eng.deliveredAt ? ["deliveredAt"] : [])], `${eng.ref}: ${eng.state} → ${to}`);
  done(eng.id, ["/bench", "/wire"]);
  return { ok: overrideReason ? `Moved to ${to}. Override recorded with your reason.` : `Moved to ${to}.`, at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Go / No-Go
   ---------------------------------------------------------------------------- */

/** A vault NAME or reference — never a credential. */
const vaultRef = z
  .string()
  .trim()
  .max(80, "Keep the vault reference under 80 characters. Record where the credentials live, not the credentials.")
  .refine((v) => !/pass(word|wd|phrase)?\s*[:=]|password|passwd|pwd/i.test(v), "That looks like a password. Record the vault name only (e.g. Bitwarden › MCB-INT).")
  .refine((v) => !/\S:\S/.test(v), "That looks like a username:password pair. Record the vault name only.")
  .refine((v) => !/(BEGIN [A-Z ]*PRIVATE KEY|ssh-rsa|AKIA[0-9A-Z]{12,})/.test(v), "That looks like a key. Record the vault name only.");

const goSchema = z.object({
  authSigner: z.string().trim().max(120, "Keep the signer's name under 120 characters."),
  authDate: optDate,
  sourceIps: z
    .string()
    .trim()
    .max(400, "List at most a few source ranges (400 characters).")
    .regex(/^[0-9a-fA-F:.,/\s-]*$/, "Source IPs take addresses and ranges only, e.g. 198.51.100.24, 203.0.113.0/28."),
  whitelistConfirmed: z.boolean(),
  credsInVault: vaultRef,
  emergencyContactId: z.union([z.literal(""), uuid]),
});

export async function saveGoAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (!isOffensive(g.eng.type as EngType)) return { error: "Go / No-Go applies to pentests and red teams only." };
  const p = goSchema.safeParse({
    authSigner: str(form, "authSigner"),
    authDate: str(form, "authDate"),
    sourceIps: str(form, "sourceIps"),
    whitelistConfirmed: form.get("whitelistConfirmed") === "on",
    credsInVault: str(form, "credsInVault"),
    emergencyContactId: str(form, "emergencyContactId"),
  });
  if (!p.success) return { error: firstIssue(p.error) };
  const v = p.data;
  const db = await getDb();
  if (v.emergencyContactId) {
    const [c] = await db
      .select({ id: schema.contacts.id })
      .from(schema.contacts)
      .where(and(eq(schema.contacts.id, v.emergencyContactId), eq(schema.contacts.accountId, g.eng.accountId)))
      .limit(1);
    if (!c) return { error: "Pick the stop contact from this account's contacts." };
  }
  const next = {
    authSigner: v.authSigner || null,
    authDate: v.authDate,
    sourceIps: v.sourceIps || null,
    whitelistConfirmed: v.whitelistConfirmed,
    credsInVault: v.credsInVault || null,
    emergencyContactId: v.emergencyContactId || null,
  };
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => (g.eng[k] ?? null) !== (next[k] ?? null));
  if (!changed.length) return { ok: "Nothing changed.", at: Date.now() };
  await db.update(schema.engagements).set(next).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.go_nogo", changed, g.eng.ref);
  done(g.eng.id);
  const warn = g.eng.state === "Testing live" ? "Testing is live: check the verdict is still GO." : undefined;
  return { ok: "Launch checks saved.", warn, at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Scope sheet
   ---------------------------------------------------------------------------- */

const assetSchema = z.object({
  type: z.enum(ASSET_TYPES),
  label: z.string().trim().min(1, "Every asset row needs a label.").max(160, "Keep asset labels under 160 characters."),
  count: z.coerce.number().int("Counts are whole numbers.").min(0).max(1_000_000),
  inScope: z.boolean(),
});
const scopeSchema = z.object({
  environment: z.string().trim().max(80),
  approach: z.union([z.literal(""), z.enum(APPROACHES)]),
  methodology: z.string().trim().max(200, "Keep the methodology under 200 characters."),
  assets: z.array(assetSchema).max(200, "A scope sheet holds at most 200 asset rows."),
});

export async function saveScopeAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const types = form.getAll("assetType").map(String);
  const labels = form.getAll("assetLabel").map(String);
  const countsIn = form.getAll("assetCount").map(String);
  const ins = form.getAll("assetIn").map(String);
  if (types.length > 200) return { error: "A scope sheet holds at most 200 asset rows." };
  if (labels.length !== types.length || countsIn.length !== types.length || ins.length !== types.length) return { error: "The asset table didn't arrive intact. Reload and try again." };
  const p = scopeSchema.safeParse({
    environment: str(form, "environment"),
    approach: str(form, "approach"),
    methodology: str(form, "methodology"),
    assets: types.map((t, i) => ({ type: t, label: labels[i], count: countsIn[i] || "0", inScope: ins[i] === "in" })),
  });
  if (!p.success) return { error: firstIssue(p.error) };
  const db = await getDb();
  await db
    .update(schema.engagements)
    .set({
      environment: p.data.environment || null,
      approach: p.data.approach || null,
      methodology: p.data.methodology || null,
      scope: p.data.assets,
    })
    .where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.scope", ["environment", "approach", "methodology", "scope"], `${g.eng.ref}: ${p.data.assets.length} asset rows`);
  done(g.eng.id);
  return { ok: `Scope saved · ${p.data.assets.length} asset row${p.data.assets.length === 1 ? "" : "s"}.`, at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Findings ledger (summary rows only)
   ---------------------------------------------------------------------------- */

const findingSchema = z.object({
  code: z.string().trim().min(1, "Give the finding a code, e.g. AW-05.").max(20).regex(/^[A-Za-z0-9._-]+$/, "Codes use letters, digits, dots and dashes."),
  title: z.string().trim().min(3, "Write a one-line title.").max(140, "One line: 140 characters at most. Detail stays in the reporting tool."),
  severity: z.enum(["critical", "high", "medium", "low"]),
  reportedAt: isoDate,
});

export async function addFindingAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  if (!isOffensive(g.eng.type as EngType) && g.eng.type !== "grc") return { error: "Findings are logged on pentest, red team and GRC engagements." };
  const p = findingSchema.safeParse({ code: str(form, "code"), title: str(form, "title"), severity: str(form, "severity"), reportedAt: str(form, "reportedAt") });
  if (!p.success) return { error: firstIssue(p.error) };
  if (dayNum(p.data.reportedAt) > dayNum(todayIso())) return { error: "The reported date can't be in the future." };
  const db = await getDb();
  const [dup] = await db
    .select({ id: schema.findings.id })
    .from(schema.findings)
    .where(and(eq(schema.findings.engagementId, g.eng.id), eq(schema.findings.code, p.data.code)))
    .limit(1);
  if (dup) return { error: `${p.data.code} is already on this ledger.` };
  const [row] = await db
    .insert(schema.findings)
    .values({ engagementId: g.eng.id, ...p.data, status: "open" })
    .returning({ id: schema.findings.id });
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "finding.add",
    entityType: "finding",
    entityId: row.id,
    fields: ["code", "title", "severity", "reportedAt"],
    detail: `${g.eng.ref} ${p.data.code} (${p.data.severity})`,
    ...(await requestMeta()),
  });
  done(g.eng.id, ["/radar"]);
  return { ok: `${p.data.code} added. Its exposure clock is running.`, at: Date.now() };
}

export async function setFindingStatusAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  const fid = uuid.safeParse(form.get("findingId"));
  const status = z.enum(["open", "fixed", "risk_accepted", "retest_failed"]).safeParse(form.get("status"));
  if (!fid.success || !status.success) return { error: "Pick a status." };
  const db = await getDb();
  const [f] = await db
    .select()
    .from(schema.findings)
    .where(and(eq(schema.findings.id, fid.data), eq(schema.findings.engagementId, g.eng.id)))
    .limit(1);
  if (!f) return { error: "That finding isn't on this engagement." };
  if (f.status === status.data) return { ok: "No change.", at: Date.now() };
  const closed = status.data === "fixed" || status.data === "risk_accepted";
  await db
    .update(schema.findings)
    .set({ status: status.data, closedAt: closed ? todayIso() : null })
    .where(eq(schema.findings.id, f.id));
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "finding.status",
    entityType: "finding",
    entityId: f.id,
    fields: ["status", "closedAt"],
    detail: `${g.eng.ref} ${f.code}: ${f.status} → ${status.data}`,
    ...(await requestMeta()),
  });
  done(g.eng.id, ["/radar"]);
  return { ok: `${f.code} is now ${status.data.replace("_", " ")}.`, at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Retest entitlement + Delivered gate
   ---------------------------------------------------------------------------- */

export async function saveRetestAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const p = z
    .object({
      retestsIncluded: z.coerce.number().int().min(0, "Retests can't be negative.").max(10, "At most 10 retests."),
      retestWindowDays: z.coerce.number().int().min(0).max(365, "The retest window is at most 365 days."),
    })
    .safeParse({ retestsIncluded: str(form, "retestsIncluded"), retestWindowDays: str(form, "retestWindowDays") });
  if (!p.success) return { error: firstIssue(p.error) };
  const db = await getDb();
  await db.update(schema.engagements).set(p.data).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.retest", ["retestsIncluded", "retestWindowDays"], g.eng.ref);
  done(g.eng.id, ["/radar"]);
  return { ok: "Retest entitlement saved.", at: Date.now() };
}

const reportRef = z
  .string()
  .trim()
  .max(300, "Keep the report reference under 300 characters.")
  .refine((v) => !/^file:|\\\\|^[a-z]:\\/i.test(v), "Record the reporting tool's link or ID, not a file path.")
  .refine((v) => !/\.(pdf|docx?|xlsx?|zip|7z|rar)(\?|$)/i.test(v), "That's a report file. Keep files in the reporting tool and record its link or ID.");

export async function saveDeliveredAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const p = z
    .object({
      qaReviewer: z.string().trim().max(120),
      signoffDate: optDate,
      passwordSeparate: z.boolean(),
      reportRef,
    })
    .safeParse({
      qaReviewer: str(form, "qaReviewer"),
      signoffDate: str(form, "signoffDate"),
      passwordSeparate: form.get("passwordSeparate") === "on",
      reportRef: str(form, "reportRef"),
    });
  if (!p.success) return { error: firstIssue(p.error) };
  const db = await getDb();
  await db
    .update(schema.engagements)
    .set({ qaReviewer: p.data.qaReviewer || null, signoffDate: p.data.signoffDate, passwordSeparate: p.data.passwordSeparate, reportRef: p.data.reportRef || null })
    .where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.delivered_gate", ["qaReviewer", "signoffDate", "passwordSeparate", "reportRef"], g.eng.ref);
  done(g.eng.id);
  return { ok: "Delivered gate saved.", at: Date.now() };
}

/* ----------------------------------------------------------------------------
   SOC onboarding + service dates
   ---------------------------------------------------------------------------- */

export async function toggleSocItemAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc") return { error: "Onboarding checklists belong to SOC engagements." };
  const list = g.eng.socChecklist ?? [];
  const i = z.coerce.number().int().min(0).max(list.length - 1).safeParse(form.get("index"));
  if (!i.success) return { error: "That checklist item no longer exists. Reload the page." };
  const next = list.map((it, k) => (k === i.data ? { ...it, done: !it.done } : it));
  const db = await getDb();
  await db.update(schema.engagements).set({ socChecklist: next }).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.soc_checklist", ["socChecklist"], `${g.eng.ref}: item ${i.data + 1} ${next[i.data].done ? "done" : "reopened"}`);
  done(g.eng.id);
  return { ok: next[i.data].done ? "Ticked." : "Reopened.", at: Date.now() };
}

export async function addSocItemAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc") return { error: "Onboarding checklists belong to SOC engagements." };
  const item = z.string().trim().min(2, "Name the item.").max(120, "Keep items under 120 characters.").safeParse(form.get("item") ?? "");
  if (!item.success) return { error: firstIssue(item.error) };
  const list = g.eng.socChecklist ?? [];
  if (list.length >= 50) return { error: "The checklist holds at most 50 items." };
  const db = await getDb();
  await db
    .update(schema.engagements)
    .set({ socChecklist: [...list, { item: item.data, done: false }] })
    .where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.soc_checklist", ["socChecklist"], `${g.eng.ref}: item added`);
  done(g.eng.id);
  return { ok: "Item added.", at: Date.now() };
}

export async function saveServiceDatesAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc" && g.eng.type !== "licence") return { error: "Service dates apply to SOC and licence engagements." };
  const p = z.object({ goLive: optDate, contractEnd: optDate }).safeParse({ goLive: str(form, "goLive"), contractEnd: str(form, "contractEnd") });
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.goLive && p.data.contractEnd && dayNum(p.data.contractEnd) < dayNum(p.data.goLive)) return { error: "The contract can't end before go-live." };
  const set = g.eng.type === "soc" ? p.data : { contractEnd: p.data.contractEnd };
  const db = await getDb();
  await db.update(schema.engagements).set(set).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.dates", Object.keys(set), g.eng.ref);
  done(g.eng.id, ["/radar"]);
  return { ok: "Dates saved.", at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Team
   ---------------------------------------------------------------------------- */

const assignSchema = z.object({
  userId: uuid,
  role: z.enum(["lead", "support", "analyst"]),
  startDate: isoDate,
  endDate: isoDate,
  daysPerWeek: z.coerce
    .number()
    .min(0.5, "Book at least half a day a week.")
    .max(5, "At most 5 days a week.")
    .refine((n) => Number.isInteger(n * 2), "Book in half days."),
});

export async function addAssignmentAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { leadOnly: true });
  if ("error" in g) return { error: g.error };
  const p = assignSchema.safeParse({
    userId: str(form, "userId"),
    role: str(form, "role"),
    startDate: str(form, "startDate"),
    endDate: str(form, "endDate"),
    daysPerWeek: str(form, "daysPerWeek"),
  });
  if (!p.success) return { error: firstIssue(p.error) };
  const v = p.data;
  if (dayNum(v.endDate) < dayNum(v.startDate)) return { error: "The booking ends before it starts." };
  if (dayNum(v.endDate) - dayNum(v.startDate) > 730) return { error: "Book at most two years at a time." };
  const db = await getDb();
  const [who] = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.users)
    .where(and(eq(schema.users.id, v.userId), eq(schema.users.role, "delivery"), eq(schema.users.active, true)))
    .limit(1);
  if (!who) return { error: "Pick an active delivery consultant." };
  // Nobody is booked until delivery accepts the handover packet.
  if (g.eng.dealId) {
    const [deal] = await db.select({ handover: schema.deals.handover }).from(schema.deals).where(eq(schema.deals.id, g.eng.dealId)).limit(1);
    if (deal && deal.handover !== "accepted") return { error: "Accept the handover packet before booking consultants. It's on the deal in Pipeline." };
  }
  const [row] = await db
    .insert(schema.assignments)
    .values({ engagementId: g.eng.id, userId: v.userId, role: v.role, startDate: v.startDate, endDate: v.endDate, daysPerWeek: String(v.daysPerWeek) })
    .returning({ id: schema.assignments.id });
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "assignment.add",
    entityType: "assignment",
    entityId: row.id,
    fields: ["userId", "role", "startDate", "endDate", "daysPerWeek"],
    detail: `${g.eng.ref}: ${who.name} ${v.role} ${d1(v.daysPerWeek)}d/wk`,
    ...(await requestMeta()),
  });
  const loads = await weeklyLoad(v.userId, v.startDate, v.endDate);
  const over = loads.filter((l) => l.booked > l.capacity + 1e-9);
  done(g.eng.id, ["/bench"]);
  return {
    ok: `${who.name} booked.`,
    warn: over.length
      ? `Clash: ${who.name} is over capacity in ${over.length} week${over.length === 1 ? "" : "s"} (worst W${over.sort((a, b) => b.booked - a.booked)[0].week}: ${d1(over[0].booked)}d of ${d1(over[0].capacity)}d).`
      : undefined,
    at: Date.now(),
  };
}

export async function removeAssignmentAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { leadOnly: true });
  if ("error" in g) return { error: g.error };
  const aid = uuid.safeParse(form.get("assignmentId"));
  if (!aid.success) return { error: "That booking no longer exists." };
  const db = await getDb();
  const [gone] = await db
    .delete(schema.assignments)
    .where(and(eq(schema.assignments.id, aid.data), eq(schema.assignments.engagementId, g.eng.id)))
    .returning({ id: schema.assignments.id });
  if (!gone) return { error: "That booking no longer exists." };
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "assignment.remove",
    entityType: "assignment",
    entityId: gone.id,
    detail: g.eng.ref,
    ...(await requestMeta()),
  });
  done(g.eng.id, ["/bench"]);
  return { ok: "Booking removed.", at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Weekly actuals (Friday confirm) — stored as a note touch for v1
   ---------------------------------------------------------------------------- */

export async function confirmWeekAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const db = await getDb();
  const team = await db
    .select({ id: schema.assignments.id, name: schema.users.name })
    .from(schema.assignments)
    .innerJoin(schema.users, eq(schema.users.id, schema.assignments.userId))
    .where(eq(schema.assignments.engagementId, g.eng.id));
  const ids = form.getAll("assignmentId").map(String);
  if (!ids.length) return { error: "Nobody is booked on this engagement this week." };
  const parts: string[] = [];
  for (const id of ids) {
    const a = team.find((t) => t.id === id);
    if (!a) return { error: "The team changed while you were editing. Reload and confirm again." };
    const d = z.coerce
      .number()
      .min(0)
      .max(7)
      .refine((n) => Number.isInteger(n * 2), "Half days only.")
      .safeParse(form.get(`days_${id}`));
    if (!d.success) return { error: `Check ${a.name}'s days: half days from 0 to 7.` };
    parts.push(`${a.name.split(" ")[0]} ${d.data.toFixed(1)}d`);
  }
  const week = isoWeek(mondayOf(dayNum(todayIso())));
  const note = `Actuals W${week}: ${parts.join(" · ")}`;
  await db.insert(schema.touches).values({ accountId: g.eng.accountId, engagementId: g.eng.id, kind: "note", note, userId: g.user.id });
  await log(g, "engagement.actuals", ["actuals"], `${g.eng.ref} W${week}`);
  done(g.eng.id, ["/bench"]);
  return { ok: `W${week} confirmed.`, at: Date.now() };
}
