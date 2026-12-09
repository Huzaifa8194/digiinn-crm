import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { clockState, regionFor, workingMs } from "@/app/(app)/leads/_ui/clock";
import type { DealType, Line } from "@/lib/stages";

export const LEAD_STATUSES = ["new", "contacted", "qualified", "converted", "closed", "spam"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
/** Plain words for each status, as a newcomer would say it. DB values stay the same. */
export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Replied",
  qualified: "Good fit",
  converted: "Turned into a deal",
  closed: "Not a fit",
  spam: "Spam",
};
/** One line per status: what it means and what to do. */
export const STATUS_HINT: Record<LeadStatus, string> = {
  new: "Nobody has replied yet. The reply clock is running.",
  contacted: "We've replied. Keep the conversation going until it's clear whether there's work.",
  qualified: "There's a real need, budget or deadline. Turn it into a deal when you can price it.",
  converted: "This enquiry became a deal. Work continues on the deal page.",
  closed: "Not something we do, or no budget. Kept so we can learn from it. Can be reopened.",
  spam: "Junk or a bot. It doesn't count against the reply clock. Can be reopened.",
};
export type LeadKind = "inquiry" | "demo" | "partner";
export const KIND_LABEL: Record<LeadKind, string> = { inquiry: "Project enquiry", demo: "Demo request", partner: "Wants to partner" };
export const PARTNER_TYPE_LABEL: Record<string, string> = {
  reseller: "Reseller / distributor",
  msp: "MSP / MSSP",
  technology: "Technology partner",
  referral: "Referral partner",
};

/** Escapes LIKE wildcards so a search for "50%" means the text "50%". */
export const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;

export type LeadRow = Awaited<ReturnType<typeof listLeads>>[number];

export async function listLeads(opts: { status: LeadStatus; q?: string; owner?: "me" | "none" | ""; userId: string }) {
  const db = await getDb();
  const L = schema.leads;
  const where: SQL[] = [eq(L.status, opts.status)];
  if (opts.q) {
    const t = likeTerm(opts.q);
    where.push(or(ilike(L.name, t), ilike(L.email, t), ilike(L.company, t), ilike(L.interest, t), ilike(L.product, t), ilike(L.country, t), ilike(L.message, t))!);
  }
  if (opts.owner === "me") where.push(eq(L.ownerId, opts.userId));
  if (opts.owner === "none") where.push(isNull(L.ownerId));
  return db
    .select({
      id: L.id,
      kind: L.kind,
      status: L.status,
      name: L.name,
      email: L.email,
      company: L.company,
      country: L.country,
      interest: L.interest,
      product: L.product,
      partnerType: L.partnerType,
      sourcePage: L.sourcePage,
      receivedAt: L.receivedAt,
      firstTouchAt: L.firstTouchAt,
      ownerName: schema.users.name,
      dealId: L.dealId,
    })
    .from(L)
    .leftJoin(schema.users, eq(schema.users.id, L.ownerId))
    .where(and(...where))
    // Oldest unanswered first, then the answered ones newest first.
    .orderBy(sql`(${L.firstTouchAt} is null) desc`, sql`case when ${L.firstTouchAt} is null then ${L.receivedAt} end asc`, desc(L.receivedAt))
    .limit(300);
}

export async function leadCounts(): Promise<Record<LeadStatus, number>> {
  const db = await getDb();
  const rows = await db
    .select({ status: schema.leads.status, n: sql<number>`count(*)::int` })
    .from(schema.leads)
    .groupBy(schema.leads.status);
  const out = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
  for (const r of rows) out[r.status] = Number(r.n);
  return out;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Leak report seed: median first reply (30 days), unanswered and overdue counts. */
export async function responseStats(now: Date) {
  const db = await getDb();
  const L = schema.leads;
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const [answered, waiting] = await Promise.all([
    db
      .select({ receivedAt: L.receivedAt, firstTouchAt: L.firstTouchAt, country: L.country })
      .from(L)
      .where(and(gte(L.receivedAt, since), isNotNull(L.firstTouchAt))),
    db
      .select({ receivedAt: L.receivedAt, firstTouchAt: L.firstTouchAt, country: L.country, status: L.status })
      .from(L)
      .where(and(isNull(L.firstTouchAt), inArray(L.status, ["new", "contacted", "qualified"]))),
  ]);
  const times = answered.map((a) => workingMs(a.receivedAt, a.firstTouchAt!, regionFor(a.country)));
  const overdue = waiting.filter((w) => {
    const c = clockState(w, now);
    return c.kind === "running" && c.sla === "overdue";
  }).length;
  return { medianMs: median(times), answered30: times.length, unanswered: waiting.length, overdue };
}

export async function getLead(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ lead: schema.leads, ownerName: schema.users.name })
    .from(schema.leads)
    .leftJoin(schema.users, eq(schema.users.id, schema.leads.ownerId))
    .where(eq(schema.leads.id, id))
    .limit(1);
  if (!row) return null;
  let deal: { id: string; ref: string; title: string } | null = null;
  if (row.lead.dealId) {
    const [d] = await db
      .select({ id: schema.deals.id, ref: schema.deals.ref, title: schema.deals.title })
      .from(schema.deals)
      .where(eq(schema.deals.id, row.lead.dealId))
      .limit(1);
    deal = d ?? null;
  }
  return { ...row.lead, ownerName: row.ownerName, deal };
}

/** Touches and status changes on one lead, newest first. */
export async function leadActivity(id: string) {
  const db = await getDb();
  const [touches, events] = await Promise.all([
    db
      .select({ at: schema.touches.at, kind: schema.touches.kind, note: schema.touches.note, by: schema.users.name })
      .from(schema.touches)
      .leftJoin(schema.users, eq(schema.users.id, schema.touches.userId))
      .where(eq(schema.touches.leadId, id))
      .orderBy(desc(schema.touches.at))
      .limit(50),
    db
      .select({ at: schema.stageEvents.at, from: schema.stageEvents.fromStage, to: schema.stageEvents.toStage, by: schema.users.name })
      .from(schema.stageEvents)
      .leftJoin(schema.users, eq(schema.users.id, schema.stageEvents.byId))
      .where(and(eq(schema.stageEvents.entityType, "lead"), eq(schema.stageEvents.entityId, id)))
      .orderBy(desc(schema.stageEvents.at))
      .limit(50),
  ]);
  type Item = { at: Date; kind: "touch" | "status"; title: string; note: string; by: string | null };
  const items: Item[] = [
    ...touches.map((t) => ({ at: t.at, kind: "touch" as const, title: TOUCH_LABEL[t.kind] ?? t.kind, note: t.note, by: t.by })),
    ...events.map((e) => ({
      at: e.at,
      kind: "status" as const,
      title: `${e.from ? (STATUS_LABEL[e.from as LeadStatus] ?? e.from) + " → " : ""}${STATUS_LABEL[e.to as LeadStatus] ?? e.to}`,
      note: "",
      by: e.by,
    })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime());
}

export const TOUCH_LABEL: Record<string, string> = {
  email: "Email",
  call: "Call",
  meeting: "Meeting",
  proposal: "Proposal sent",
  po: "Signed order (PO)",
  no_reply: "No reply",
  note: "Note",
  stage: "Step change",
};

/** Active people who can own a lead or a deal (sales and admins). */
export async function sellers() {
  const db = await getDb();
  return db
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(and(eq(schema.users.active, true), inArray(schema.users.role, ["sales", "admin"])))
    .orderBy(asc(schema.users.name));
}

/** Service line from the words a visitor used. Order matters: the first match wins. */
export function guessLine(lead: { kind: string; interest: string; product: string; message: string }): Line {
  if (lead.kind === "demo" && lead.product.trim()) return "product";
  const text = (`${lead.interest} ${lead.product}`.trim() || lead.message).toLowerCase();
  const rules: [RegExp, Line][] = [
    [/pen ?test|penetration|red ?team|\bweb\b|mobile|vapt/, "offensive"],
    [/\biso\b|27001|\bpci\b|compliance|\bgrc\b|audit|soc ?2\b/, "grc"],
    [/\bsoc\b|monitor|siem|24x7|24\/7/, "soc"],
    [/network|infra|firewall|\bot\b|\bics\b|scada/, "infra"],
    [/\bdata\b|\bapps?\b|application|\bapis?\b|sast|\bcode\b/, "appdata"],
    [/product|shadowad|sysbastion|aegis|appsiege|darkintel|aeronexus|colosseum/, "product"],
  ];
  for (const [re, line] of rules) if (re.test(text)) return line;
  if (lead.product.trim()) return "product";
  return "offensive";
}

export function dealTypeFor(kind: LeadKind): DealType {
  return kind === "demo" ? "product" : kind === "partner" ? "partner" : "service";
}

/** What the "Convert to deal" form starts from. */
export async function convertPrefill(lead: NonNullable<Awaited<ReturnType<typeof getLead>>>) {
  const db = await getDb();
  const company = lead.company.trim();
  const match = company
    ? (
        await db
          .select({ id: schema.accounts.id, name: schema.accounts.name, kind: schema.accounts.kind, city: schema.accounts.city, country: schema.accounts.country })
          .from(schema.accounts)
          .where(sql`lower(${schema.accounts.name}) = lower(${company})`)
          .limit(1)
      )[0] ?? null
    : null;
  const type = dealTypeFor(lead.kind);
  const line = guessLine(lead);
  const topic = lead.product || lead.interest || (lead.partnerType ? PARTNER_TYPE_LABEL[lead.partnerType] ?? lead.partnerType : "") || KIND_LABEL[lead.kind];
  const title = lead.kind === "demo" ? `${topic} demo` : lead.kind === "partner" ? `${topic} — partner registration` : topic;
  const firstProduct = lead.product.split(/[,;/]/)[0]?.trim() ?? "";
  return { match, type, line, title: title.slice(0, 200), product: firstProduct };
}
