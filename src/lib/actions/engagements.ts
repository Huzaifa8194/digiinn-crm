"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { num } from "@/lib/numbers";
import { getDb, schema } from "@/db";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, type EngType } from "@/lib/stages";
import { APPROACHES, ASSET_TYPES, canWorkOn, gateMissing, goChecks, isOffensive, qaChecks, stepInfo } from "@/lib/data/engagements";
import { dayNum, isoWeek, mondayOf, todayIso, weeklyLoad, d1 } from "@/lib/data/bench";

/**
 * Every result speaks plain words: `ok` says what just happened, `next` says what happens next,
 * `error` says what's wrong and how to fix it. `warn` is a heads-up that didn't stop the save.
 */
export type EngFormState =
  | { error?: string; ok?: string; next?: string; warn?: string; missing?: string[]; blocked?: boolean; at?: number }
  | undefined;

/* ----------------------------------------------------------------------------
   Shared guards
   ---------------------------------------------------------------------------- */

const uuid = z.uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a full date from the calendar.").refine((s) => !Number.isNaN(Date.parse(s)), "That isn't a real date.");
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
  if (!id.success) return { error: "That project doesn't exist. Go back to Projects and open it again." };
  const access = await canWorkOn(user, id.data);
  if (!access.ok) {
    await audit({ actorId: user.id, actorEmail: user.email, action: "engagement.denied", entityType: "engagement", entityId: id.data, ...(await requestMeta()) });
    return { error: "You're not on this project's team, so you can't change it. Ask the project lead to add you." };
  }
  if (opts.leadOnly && !access.isLead) return { error: "Only the project lead or an admin can change who's on the team." };
  const db = await getDb();
  const [eng] = await db.select().from(schema.engagements).where(eq(schema.engagements.id, id.data)).limit(1);
  if (!eng) return { error: "That project doesn't exist. Go back to Projects and open it again." };
  return { user, eng, isLead: access.isLead };
}

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Something in the form isn't right. Check it and try again.";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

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
  const type = eng.type as EngType;
  const toLabel = stepInfo(type, to).label;
  if (!life.includes(to)) return { error: "Pick a step from this project's journey." };
  if (to === eng.state) return { error: `The project is already at "${toLabel}".` };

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
    if (!wantsOverride) return { error: `Not yet: finish ${plural(missing.length, "thing")} first.`, missing, blocked: true };
    if (!can(user.role, "override")) return { error: "Only an admin can skip a safety lock.", missing, blocked: true };
    const reason = z
      .string()
      .trim()
      .min(10, "Write a reason of at least 10 characters, so others understand why the lock was skipped.")
      .max(500, "Keep the reason under 500 characters.")
      .safeParse(form.get("reason") ?? "");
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
  const next =
    to === "Testing live"
      ? "Everyone on this project now sees a red LIVE bar with the emergency contact. When testing ends, move it to Writing the report."
      : `What happens next: ${stepInfo(type, to).next}`;
  return {
    ok: overrideReason ? `Moved to "${toLabel}". Your reason is saved permanently in the activity record.` : `Moved to "${toLabel}".`,
    next,
    at: Date.now(),
  };
}

/* ----------------------------------------------------------------------------
   Go / No-Go
   ---------------------------------------------------------------------------- */

/** A vault NAME or reference — never a credential. */
const vaultRef = z
  .string()
  .trim()
  .max(80, "Keep it under 80 characters. Write where the logins are kept, not the logins.")
  .refine((v) => !/pass(word|wd|phrase)?\s*[:=]|password|passwd|pwd/i.test(v), "That looks like a password. Write only where the logins are kept (e.g. Bitwarden › MCB-INT).")
  .refine((v) => !/\S:\S/.test(v), "That looks like a username and password. Write only where the logins are kept.")
  .refine((v) => !/(BEGIN [A-Z ]*PRIVATE KEY|ssh-rsa|AKIA[0-9A-Z]{12,})/.test(v), "That looks like a secret key. Write only where it is kept.");

const goSchema = z.object({
  authSigner: z.string().trim().max(120, "Keep the name under 120 characters."),
  authDate: optDate,
  sourceIps: z
    .string()
    .trim()
    .max(400, "That's too many addresses (400 characters at most).")
    .regex(/^[0-9a-fA-F:.,/\s-]*$/, "Use numbers-only internet addresses, separated by commas, e.g. 198.51.100.24, 203.0.113.0/28."),
  whitelistConfirmed: z.boolean(),
  credsInVault: vaultRef,
  emergencyContactId: z.union([z.literal(""), uuid]),
});

export async function saveGoAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (!isOffensive(g.eng.type as EngType)) return { error: "Safety checks are only for security tests and red teams." };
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
    if (!c) return { error: "Choose the person to call from this client's people." };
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
  if (!changed.length) return { ok: "Nothing changed: the safety checks were already like this.", at: Date.now() };
  await db.update(schema.engagements).set(next).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.go_nogo", changed, g.eng.ref);
  done(g.eng.id);
  const [stop] = next.emergencyContactId
    ? await db
        .select({ id: schema.contacts.id, name: schema.contacts.name, phone: schema.contacts.phone })
        .from(schema.contacts)
        .where(eq(schema.contacts.id, next.emergencyContactId))
        .limit(1)
    : [];
  const checks = goChecks(next, stop ?? null);
  const left = checks.filter((c) => !c.done);
  const warn = g.eng.state === "Testing live" && left.length ? "Testing is running now, and a safety check is no longer green. Fix it straight away." : undefined;
  return {
    ok: "Safety checks saved.",
    next: left.length
      ? `${4 - left.length} of 4 checks done. Still to do: ${left[0].missing[0]?.toLowerCase() ?? left[0].label.toLowerCase()}.`
      : "All four checks are green: this project is ready to test.",
    warn,
    at: Date.now(),
  };
}

/* ----------------------------------------------------------------------------
   Scope sheet
   ---------------------------------------------------------------------------- */

const assetSchema = z.object({
  type: z.enum(ASSET_TYPES),
  label: z.string().trim().min(1, "Every row needs a name, e.g. Customer portal. Fill it in or remove the row.").max(160, "Keep each name under 160 characters."),
  count: num(z.number().int("How many: use whole numbers.").min(0, "How many can't be below zero.").max(1_000_000)),
  inScope: z.boolean(),
});
const scopeSchema = z.object({
  environment: z.string().trim().max(80),
  approach: z.union([z.literal(""), z.enum(APPROACHES)]),
  methodology: z.string().trim().max(200, "Keep the testing method under 200 characters."),
  assets: z.array(assetSchema).max(200, "The list holds at most 200 rows."),
});

export async function saveScopeAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const types = form.getAll("assetType").map(String);
  const labels = form.getAll("assetLabel").map(String);
  const countsIn = form.getAll("assetCount").map(String);
  const ins = form.getAll("assetIn").map(String);
  if (types.length > 200) return { error: "The list holds at most 200 rows." };
  if (labels.length !== types.length || countsIn.length !== types.length || ins.length !== types.length)
    return { error: "The list didn't arrive complete. Reload the page and try again." };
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
  const off = p.data.assets.filter((a) => !a.inScope).length;
  return {
    ok: `"What we're testing" saved: ${plural(p.data.assets.length, "row")}.`,
    next: off
      ? `Testers work only from this list. The ${plural(off, "row")} marked "Never test" stay off-limits.`
      : "Testers work only from this list. Mark anything they must not touch as \"Never test\".",
    at: Date.now(),
  };
}

/* ----------------------------------------------------------------------------
   Findings ledger (summary rows only)
   ---------------------------------------------------------------------------- */

const findingSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Give the problem a short code, e.g. AW-05.")
    .max(20, "Keep the code under 20 characters.")
    .regex(/^[A-Za-z0-9._-]+$/, "Codes use letters, numbers, dots and dashes only, e.g. AW-05."),
  title: z.string().trim().min(3, "Write a one-line summary of the problem.").max(140, "One line only: 140 characters at most. The details go in the report."),
  severity: z.enum(["critical", "high", "medium", "low"]),
  reportedAt: isoDate,
});

export async function addFindingAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  if (!isOffensive(g.eng.type as EngType) && g.eng.type !== "grc") return { error: "Security problems are only logged on security tests and audits." };
  const p = findingSchema.safeParse({ code: str(form, "code"), title: str(form, "title"), severity: str(form, "severity"), reportedAt: str(form, "reportedAt") });
  if (!p.success) return { error: firstIssue(p.error) };
  if (dayNum(p.data.reportedAt) > dayNum(todayIso())) return { error: "The date found can't be in the future. Pick today or an earlier day." };
  const db = await getDb();
  const [dup] = await db
    .select({ id: schema.findings.id })
    .from(schema.findings)
    .where(and(eq(schema.findings.engagementId, g.eng.id), eq(schema.findings.code, p.data.code)))
    .limit(1);
  if (dup) return { error: `${p.data.code} is already used on this project. Pick the next free code.` };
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
  return {
    ok: `Problem ${p.data.code} logged.`,
    next: "Its days-open counter started from the date found. Change its status when the client fixes it.",
    at: Date.now(),
  };
}

export async function setFindingStatusAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  const fid = uuid.safeParse(form.get("findingId"));
  const status = z.enum(["open", "fixed", "risk_accepted", "retest_failed"]).safeParse(form.get("status"));
  if (!fid.success || !status.success) return { error: "Pick a status from the list." };
  const db = await getDb();
  const [f] = await db
    .select()
    .from(schema.findings)
    .where(and(eq(schema.findings.id, fid.data), eq(schema.findings.engagementId, g.eng.id)))
    .limit(1);
  if (!f) return { error: "That problem isn't on this project any more. Reload the page." };
  if (f.status === status.data) return { ok: "No change: it already had that status.", at: Date.now() };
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
  const WORDS = {
    open: ["Still open", "It counts days open again."],
    fixed: ["Fixed", "It stops counting days open."],
    risk_accepted: ["Client accepts the risk", "The client chose not to fix it, so it stops counting days open."],
    retest_failed: ["Re-check failed", "The fix didn't work. It's open again and keeps counting days."],
  } as const;
  const [word, then] = WORDS[status.data];
  return { ok: `${f.code} is now "${word}".`, next: then, at: Date.now() };
}

/** Fix a problem logged with a typo: its code, summary, severity or date found. */
export async function editFindingAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  const fid = uuid.safeParse(form.get("findingId"));
  if (!fid.success) return { error: "That problem isn't on this project any more. Reload the page." };
  const p = findingSchema.safeParse({ code: str(form, "code"), title: str(form, "title"), severity: str(form, "severity"), reportedAt: str(form, "reportedAt") });
  if (!p.success) return { error: firstIssue(p.error) };
  if (dayNum(p.data.reportedAt) > dayNum(todayIso())) return { error: "The date found can't be in the future. Pick today or an earlier day." };
  const db = await getDb();
  const [dup] = await db
    .select({ id: schema.findings.id })
    .from(schema.findings)
    .where(and(eq(schema.findings.engagementId, g.eng.id), eq(schema.findings.code, p.data.code), ne(schema.findings.id, fid.data)))
    .limit(1);
  if (dup) return { error: `${p.data.code} is already used on this project. Pick another code.` };
  const res = await db
    .update(schema.findings)
    .set(p.data)
    .where(and(eq(schema.findings.id, fid.data), eq(schema.findings.engagementId, g.eng.id)))
    .returning({ id: schema.findings.id });
  if (!res.length) return { error: "That problem isn't on this project any more. Reload the page." };
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "finding.edit",
    entityType: "finding",
    entityId: fid.data,
    fields: ["code", "title", "severity", "reportedAt"],
    detail: `${g.eng.ref} ${p.data.code}`,
    ...(await requestMeta()),
  });
  done(g.eng.id, ["/radar"]);
  return { ok: `${p.data.code} updated.`, at: Date.now() };
}

/** Delete a problem logged by mistake (a duplicate, the wrong project). A real problem the client fixed is marked Fixed instead. */
export async function deleteFindingAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { cap: "findings" });
  if ("error" in g) return { error: g.error };
  const fid = uuid.safeParse(form.get("findingId"));
  if (!fid.success) return { error: "That problem isn't on this project any more. Reload the page." };
  const db = await getDb();
  const [f] = await db
    .delete(schema.findings)
    .where(and(eq(schema.findings.id, fid.data), eq(schema.findings.engagementId, g.eng.id)))
    .returning({ id: schema.findings.id, code: schema.findings.code, severity: schema.findings.severity });
  if (!f) return { error: "That problem was already deleted. Reload the page." };
  await audit({
    actorId: g.user.id,
    actorEmail: g.user.email,
    action: "finding.delete",
    entityType: "finding",
    entityId: f.id,
    fields: ["code", "title", "severity"],
    detail: `${g.eng.ref} ${f.code} (${f.severity})`,
    ...(await requestMeta()),
  });
  done(g.eng.id, ["/radar"]);
  return { ok: `${f.code} deleted.`, next: "It no longer counts toward this project's open problems.", at: Date.now() };
}

/* ----------------------------------------------------------------------------
   Retest entitlement + Delivered gate
   ---------------------------------------------------------------------------- */

export async function saveRetestAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  const p = z
    .object({
      retestsIncluded: num(z.number().int("Use a whole number of re-checks.").min(0, "Re-checks can't be below zero.").max(10, "At most 10 re-checks.")),
      retestWindowDays: num(z.number().int("Use whole days.").min(0, "Days can't be below zero.").max(365, "The window is at most 365 days.")),
    })
    .safeParse({ retestsIncluded: str(form, "retestsIncluded"), retestWindowDays: str(form, "retestWindowDays") });
  if (!p.success) return { error: firstIssue(p.error) };
  const db = await getDb();
  await db.update(schema.engagements).set(p.data).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.retest", ["retestsIncluded", "retestWindowDays"], g.eng.ref);
  done(g.eng.id, ["/radar"]);
  return {
    ok: "Re-check terms saved.",
    next: `The client gets ${plural(p.data.retestsIncluded, "re-check")} within ${plural(p.data.retestWindowDays, "day")} of the report being sent.`,
    at: Date.now(),
  };
}

const reportRef = z
  .string()
  .trim()
  .max(300, "Keep it under 300 characters.")
  .refine((v) => !/^file:|\\\\|^[a-z]:\\/i.test(v), "That's a file on a computer. Paste the reporting tool's link or ID instead.")
  .refine((v) => !/\.(pdf|docx?|xlsx?|zip|7z|rar)(\?|$)/i.test(v), "That's a report file. Keep files in the reporting tool and paste its link or ID here.");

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
  const left = qaChecks({ ...p.data, qaReviewer: p.data.qaReviewer || null, reportRef: p.data.reportRef || null }).filter((c) => !c.done);
  return {
    ok: "Report checks saved.",
    next: left.length
      ? `${4 - left.length} of 4 done. Still to do: ${left[0].missing[0]?.toLowerCase() ?? left[0].label.toLowerCase()}.`
      : 'All four are done: you can move the project to "Report sent".',
    at: Date.now(),
  };
}

/* ----------------------------------------------------------------------------
   SOC onboarding + service dates
   ---------------------------------------------------------------------------- */

export async function toggleSocItemAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc") return { error: "Set-up checklists are only for monitoring projects." };
  const list = g.eng.socChecklist ?? [];
  const i = z.coerce.number().int().min(0).max(list.length - 1).safeParse(form.get("index"));
  if (!i.success) return { error: "That checklist item no longer exists. Reload the page." };
  const next = list.map((it, k) => (k === i.data ? { ...it, done: !it.done } : it));
  const db = await getDb();
  await db.update(schema.engagements).set({ socChecklist: next }).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.soc_checklist", ["socChecklist"], `${g.eng.ref}: item ${i.data + 1} ${next[i.data].done ? "done" : "reopened"}`);
  done(g.eng.id);
  const doneCount = next.filter((x) => x.done).length;
  return {
    ok: next[i.data].done ? `Ticked: ${next[i.data].item}.` : `Un-ticked: ${next[i.data].item}.`,
    next: doneCount === next.length ? "Every set-up step is done." : `${doneCount} of ${next.length} set-up steps done.`,
    at: Date.now(),
  };
}

export async function addSocItemAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc") return { error: "Set-up checklists are only for monitoring projects." };
  const item = z.string().trim().min(2, "Type what needs doing, e.g. Connect the firewall logs.").max(120, "Keep each step under 120 characters.").safeParse(form.get("item") ?? "");
  if (!item.success) return { error: firstIssue(item.error) };
  const list = g.eng.socChecklist ?? [];
  if (list.length >= 50) return { error: "The checklist holds at most 50 steps." };
  const db = await getDb();
  await db
    .update(schema.engagements)
    .set({ socChecklist: [...list, { item: item.data, done: false }] })
    .where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.soc_checklist", ["socChecklist"], `${g.eng.ref}: item added`);
  done(g.eng.id);
  return { ok: `Added "${item.data}" to the checklist.`, next: "Tick it when it's done.", at: Date.now() };
}

export async function saveServiceDatesAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"));
  if ("error" in g) return { error: g.error };
  if (g.eng.type !== "soc" && g.eng.type !== "licence") return { error: "Service dates are only for monitoring and licence projects." };
  const p = z.object({ goLive: optDate, contractEnd: optDate }).safeParse({ goLive: str(form, "goLive"), contractEnd: str(form, "contractEnd") });
  if (!p.success) return { error: firstIssue(p.error) };
  if (p.data.goLive && p.data.contractEnd && dayNum(p.data.contractEnd) < dayNum(p.data.goLive))
    return { error: "The contract can't end before the service starts. Check both dates." };
  const set = g.eng.type === "soc" ? p.data : { contractEnd: p.data.contractEnd };
  const db = await getDb();
  await db.update(schema.engagements).set(set).where(eq(schema.engagements.id, g.eng.id));
  await log(g, "engagement.dates", Object.keys(set), g.eng.ref);
  done(g.eng.id, ["/radar"]);
  return {
    ok: "Dates saved.",
    next: p.data.contractEnd ? "Renewals will remind the team before the contract ends." : "Add the contract end date so Renewals can remind the team in time.",
    at: Date.now(),
  };
}

/* ----------------------------------------------------------------------------
   Team
   ---------------------------------------------------------------------------- */

const assignSchema = z.object({
  userId: z.uuid("Choose who to book."),
  role: z.enum(["lead", "support", "analyst"], "Choose their role on the project."),
  startDate: isoDate,
  endDate: isoDate,
  daysPerWeek: num(z.number()
    .min(0.5, "Book at least half a day a week.")
    .max(5, "At most 5 days a week.")
    .refine((n) => Number.isInteger(n * 2), "Book in half days, e.g. 2.5.")),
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
  if (dayNum(v.endDate) < dayNum(v.startDate)) return { error: "The end date is before the start date. Swap them round." };
  if (dayNum(v.endDate) - dayNum(v.startDate) > 730) return { error: "Book at most two years at a time." };
  const db = await getDb();
  const [who] = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.users)
    .where(and(eq(schema.users.id, v.userId), eq(schema.users.role, "delivery"), eq(schema.users.active, true)))
    .limit(1);
  if (!who) return { error: "Choose someone from the delivery team." };
  // Nobody is booked until delivery accepts the handover packet.
  if (g.eng.dealId) {
    const [deal] = await db.select({ handover: schema.deals.handover }).from(schema.deals).where(eq(schema.deals.id, g.eng.dealId)).limit(1);
    if (deal && deal.handover !== "accepted") return { error: "Accept the handover form first (it's on the deal), then you can book people." };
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
  const worst = [...over].sort((a, b) => b.booked - a.booked)[0];
  return {
    ok: `${who.name} is booked on this project, ${d1(v.daysPerWeek)} days a week.`,
    next: "They now show on the Team schedule.",
    warn: worst
      ? `Too much work: ${who.name} is overbooked in ${plural(over.length, "week")}. In week ${worst.week} they'd have ${d1(worst.booked)} days but can only work ${d1(worst.capacity)}.`
      : undefined,
    at: Date.now(),
  };
}

export async function removeAssignmentAction(_: EngFormState, form: FormData): Promise<EngFormState> {
  const g = await guard(form.get("id"), { leadOnly: true });
  if ("error" in g) return { error: g.error };
  const aid = uuid.safeParse(form.get("assignmentId"));
  if (!aid.success) return { error: "That booking no longer exists. Reload the page." };
  const db = await getDb();
  const [whose] = await db
    .select({ name: schema.users.name })
    .from(schema.assignments)
    .innerJoin(schema.users, eq(schema.users.id, schema.assignments.userId))
    .where(and(eq(schema.assignments.id, aid.data), eq(schema.assignments.engagementId, g.eng.id)))
    .limit(1);
  const [gone] = await db
    .delete(schema.assignments)
    .where(and(eq(schema.assignments.id, aid.data), eq(schema.assignments.engagementId, g.eng.id)))
    .returning({ id: schema.assignments.id });
  if (!gone) return { error: "That booking no longer exists. Reload the page." };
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
  return {
    ok: whose ? `${whose.name} is off this project.` : "Booking removed.",
    next: "Their days are free again on the Team schedule.",
    at: Date.now(),
  };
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
  if (!ids.length) return { error: "Nobody is booked on this project this week, so there's nothing to confirm." };
  const parts: string[] = [];
  for (const id of ids) {
    const a = team.find((t) => t.id === id);
    if (!a) return { error: "The team changed while you were editing. Reload the page and confirm again." };
    const d = num(z.number()
      .min(0)
      .max(7)
      .refine((n) => Number.isInteger(n * 2), "Half days only."))
      .safeParse(form.get(`days_${id}`));
    if (!d.success) return { error: `Check ${a.name}'s days: use half days from 0 to 7.` };
    parts.push(`${a.name.split(" ")[0]} ${d.data.toFixed(1)}d`);
  }
  const week = isoWeek(mondayOf(dayNum(todayIso())));
  const note = `Actuals W${week}: ${parts.join(" · ")}`;
  await db.insert(schema.touches).values({ accountId: g.eng.accountId, engagementId: g.eng.id, kind: "note", note, userId: g.user.id });
  await log(g, "engagement.actuals", ["actuals"], `${g.eng.ref} W${week}`);
  done(g.eng.id, ["/bench"]);
  return {
    ok: `Week ${week} confirmed.`,
    next: "Thanks. Real days worked help plan the team's next weeks.",
    at: Date.now(),
  };
}
