import "server-only";
import { and, eq, inArray, isNotNull, notInArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { PRODUCTS, type Line } from "@/lib/stages";
import { daysFrom } from "@/lib/format";
import type { Role } from "@/lib/auth/rbac";
import { addDaysIso, todayIso } from "@/app/(app)/deals/rules";
import type { WheelKind } from "@/components/wagon-wheel";

/**
 * Renewal radar: every account that needs attention soon, with the reason in words.
 * Sources: licence / SOC contract end, account renewal date, last pentest > 10 months,
 * the client's next audit, open or failed-retest critical/high findings, and retest windows closing.
 */

export type RadarItem = {
  /** Stable key the "Open renewal deal" action re-derives on the server: kind prefix + record id. */
  key: string;
  n: number;
  kind: WheelKind;
  accountId: string;
  account: string;
  reason: string;
  /** Extra line; finding titles only for admins. */
  detail: string | null;
  due: string;
  days: number;
  ownerName: string | null;
  openDeal: { id: string; ref: string } | null;
  /** Inside the auto-open window (90 days; audits 120) with no deal open for it yet. */
  dueToOpen: boolean;
  /* What a renewal deal opened from this item would be. */
  line: Line;
  product: string | null;
  dealTitle: string;
  sourceDealId: string | null;
};

const OPEN_WINDOW = 90;
const AUDIT_WINDOW = 120;
const PENTEST_STALE_DAYS = 304; // ~10 months

/** Which open-deal lines count as "someone is already chasing this". */
const COVER: Record<string, Line[] | "any"> = {
  lic: ["product"],
  con: ["soc"],
  ren: "any",
  pen: ["offensive", "appdata", "infra"],
  aud: ["grc"],
  fnd: ["offensive", "appdata"],
  rtw: ["offensive", "appdata", "infra"],
};

const productIn = (s: string) => PRODUCTS.find((p) => s.toLowerCase().includes(p.toLowerCase())) ?? null;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export async function getRadar(viewer: { role: Role }, horizon = 120): Promise<RadarItem[]> {
  const db = await getDb();
  const today = todayIso();
  const e = schema.engagements;

  const [accounts, users, contracts, tests, findings, openDeals] = await Promise.all([
    db
      .select({
        id: schema.accounts.id,
        name: schema.accounts.name,
        kind: schema.accounts.kind,
        ownerId: schema.accounts.ownerId,
        salesOwnerId: schema.accounts.salesOwnerId,
        renewalDate: schema.accounts.renewalDate,
        nextAuditDate: schema.accounts.nextAuditDate,
        nextAuditFramework: schema.accounts.nextAuditFramework,
        lastPentestAt: schema.accounts.lastPentestAt,
      })
      .from(schema.accounts),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users),
    db
      .select({ id: e.id, accountId: e.accountId, dealId: e.dealId, type: e.type, title: e.title, state: e.state, contractEnd: e.contractEnd })
      .from(e)
      .where(and(inArray(e.type, ["soc", "licence"]), isNotNull(e.contractEnd), notInArray(e.state, ["Renewed", "Closed"]))),
    db
      .select({
        id: e.id,
        accountId: e.accountId,
        dealId: e.dealId,
        title: e.title,
        state: e.state,
        windowEnd: e.windowEnd,
        deliveredAt: e.deliveredAt,
        retestWindowDays: e.retestWindowDays,
      })
      .from(e)
      .where(inArray(e.type, ["pentest", "redteam"])),
    db
      .select({
        accountId: e.accountId,
        severity: schema.findings.severity,
        status: schema.findings.status,
        title: schema.findings.title,
        code: schema.findings.code,
        reportedAt: schema.findings.reportedAt,
        deliveredAt: e.deliveredAt,
        retestWindowDays: e.retestWindowDays,
      })
      .from(schema.findings)
      .innerJoin(e, eq(e.id, schema.findings.engagementId))
      .where(and(inArray(schema.findings.status, ["open", "retest_failed"]), inArray(schema.findings.severity, ["critical", "high"]))),
    db
      .select({ id: schema.deals.id, ref: schema.deals.ref, accountId: schema.deals.accountId, line: schema.deals.line })
      .from(schema.deals)
      .where(notInArray(schema.deals.stage, ["Won", "Lost"])),
  ]);

  const userName = new Map(users.map((u) => [u.id, u.name]));
  const acct = new Map(accounts.map((a) => [a.id, a]));
  type Draft = Omit<RadarItem, "n" | "days" | "ownerName" | "openDeal" | "dueToOpen">;
  const drafts: Draft[] = [];

  // Licence and SOC contract ends.
  for (const c of contracts) {
    const a = acct.get(c.accountId);
    if (!a || !c.contractEnd) continue;
    const product = productIn(c.title);
    if (c.type === "licence") {
      drafts.push({
        key: `lic:${c.id}`,
        kind: "licence",
        accountId: a.id,
        account: a.name,
        reason: `${product ?? "Product"} licence expires`,
        detail: c.title,
        due: c.contractEnd,
        line: "product",
        product,
        dealTitle: `${product ?? "Licence"} renewal`,
        sourceDealId: c.dealId,
      });
    } else {
      drafts.push({
        key: `con:${c.id}`,
        kind: "contract",
        accountId: a.id,
        account: a.name,
        reason: "Managed SOC contract ends",
        detail: c.title,
        due: c.contractEnd,
        line: "soc",
        product: null,
        dealTitle: "Managed SOC renewal",
        sourceDealId: c.dealId,
      });
    }
  }

  // Account renewal date (skip when a contract item already lands on the same day).
  for (const a of accounts) {
    if (!a.renewalDate) continue;
    if (drafts.some((x) => x.accountId === a.id && x.due === a.renewalDate)) continue;
    drafts.push({
      key: `ren:${a.id}`,
      kind: "contract",
      accountId: a.id,
      account: a.name,
      reason: "Account renewal date",
      detail: null,
      due: a.renewalDate,
      line: "offensive",
      product: null,
      dealTitle: "Annual renewal",
      sourceDealId: null,
    });
  }

  // Last pentest older than 10 months → the annual test is due at 12 months.
  const lastTest = new Map<string, string>();
  for (const a of accounts) if (a.lastPentestAt) lastTest.set(a.id, a.lastPentestAt);
  for (const t of tests) {
    const when = t.deliveredAt ?? (t.windowEnd && t.windowEnd <= today ? t.windowEnd : null);
    if (!when) continue;
    const prev = lastTest.get(t.accountId);
    if (!prev || when > prev) lastTest.set(t.accountId, when);
  }
  for (const [accountId, last] of lastTest) {
    const age = -(daysFrom(last) ?? 0);
    if (age < PENTEST_STALE_DAYS) continue;
    const a = acct.get(accountId);
    if (!a) continue;
    const months = Math.floor(age / 30.4);
    drafts.push({
      key: `pen:${accountId}`,
      kind: "retest",
      accountId,
      account: a.name,
      reason: `Last pentest ${months} months ago`,
      detail: null,
      due: addDaysIso(last, 365),
      line: "offensive",
      product: null,
      dealTitle: "Annual penetration test",
      sourceDealId: null,
    });
  }

  // The client's next audit.
  for (const a of accounts) {
    if (!a.nextAuditDate) continue;
    drafts.push({
      key: `aud:${a.id}`,
      kind: "audit",
      accountId: a.id,
      account: a.name,
      reason: `${a.nextAuditFramework ?? "Compliance"} audit`,
      detail: null,
      due: a.nextAuditDate,
      line: "grc",
      product: null,
      dealTitle: `${a.nextAuditFramework ?? "Audit"} readiness`,
      sourceDealId: null,
    });
  }

  // Open or failed-retest critical/high findings, one item per account.
  const fByAcct = new Map<string, typeof findings>();
  for (const f of findings) fByAcct.set(f.accountId, [...(fByAcct.get(f.accountId) ?? []), f]);
  for (const [accountId, list] of fByAcct) {
    const a = acct.get(accountId);
    if (!a) continue;
    const crit = list.filter((f) => f.severity === "critical").length;
    const high = list.length - crit;
    const failed = list.filter((f) => f.status === "retest_failed").length;
    // Due when the earliest retest window closes (or 30 days after reporting if not yet delivered).
    const due = list
      .map((f) => (f.deliveredAt ? addDaysIso(f.deliveredAt, f.retestWindowDays) : addDaysIso(f.reportedAt, 30)))
      .sort()[0];
    let reason: string;
    let detail: string | null = null;
    if (viewer.role === "sales") {
      // Sales never see findings: say that a follow-up is needed, nothing more.
      reason = "High-risk findings still open from the last test";
    } else {
      const parts = [crit ? `${crit} critical` : "", high ? `${high} high` : ""].filter(Boolean).join(" · ");
      reason = `${parts} open${failed ? ` (${plural(failed, "failed retest")})` : ""}`;
      if (viewer.role === "admin") detail = list.map((f) => `${f.code} ${f.title}`).join("; ");
    }
    drafts.push({
      key: `fnd:${accountId}`,
      kind: "findings",
      accountId,
      account: a.name,
      reason,
      detail,
      due,
      line: "offensive",
      product: null,
      dealTitle: "Remediation retest",
      sourceDealId: null,
    });
  }

  // Retest windows closing on delivered tests.
  for (const t of tests) {
    if (!t.deliveredAt || ["Retested", "Closed"].includes(t.state)) continue;
    const a = acct.get(t.accountId);
    if (!a) continue;
    const closes = addDaysIso(t.deliveredAt, t.retestWindowDays);
    if (closes < today) continue;
    drafts.push({
      key: `rtw:${t.id}`,
      kind: "retest",
      accountId: a.id,
      account: a.name,
      reason: "Retest window closes",
      detail: t.title,
      due: closes,
      line: "offensive",
      product: null,
      dealTitle: `Retest + next test — ${t.title}`.slice(0, 160),
      sourceDealId: t.dealId,
    });
  }

  const items = drafts
    .map((x) => {
      const days = daysFrom(x.due) ?? 0;
      const cover = COVER[x.key.slice(0, 3)];
      const deal = openDeals.find((d) => d.accountId === x.accountId && (cover === "any" || cover.includes(d.line))) ?? null;
      const a = acct.get(x.accountId);
      const ownerId = a?.ownerId ?? a?.salesOwnerId ?? null;
      const window = x.kind === "audit" ? AUDIT_WINDOW : OPEN_WINDOW;
      return {
        ...x,
        n: 0,
        days,
        ownerName: ownerId ? userName.get(ownerId) ?? null : null,
        openDeal: deal ? { id: deal.id, ref: deal.ref } : null,
        dueToOpen: !deal && days <= window,
      };
    })
    .filter((x) => x.days <= horizon)
    .sort((p, q) => p.days - q.days || p.account.localeCompare(q.account));
  items.forEach((x, i) => (x.n = i + 1));
  return items;
}
