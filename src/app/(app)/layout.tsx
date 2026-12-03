import Link from "next/link";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { logoutAction } from "@/lib/auth/actions";
import { getChase } from "@/lib/data/scoreboard";
import { initials } from "@/lib/format";
import { Shell, type NavItem } from "@/components/shell";
import { ScoreStrip } from "@/components/score-strip";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const db = await getDb();

  const [chase, [{ newLeads }], [{ pending }], live] = await Promise.all([
    getChase(),
    db.select({ newLeads: sql<number>`count(*)::int` }).from(schema.leads).where(eq(schema.leads.status, "new")),
    db.select({ pending: sql<number>`count(*)::int` }).from(schema.deals).where(eq(schema.deals.handover, "pending")),
    // LIVE testing: only for admins and the people assigned to that engagement.
    db
      .select({
        id: schema.engagements.id,
        ref: schema.engagements.ref,
        title: schema.engagements.title,
        account: schema.accounts.name,
        stopName: schema.contacts.name,
        stopPhone: schema.contacts.phone,
      })
      .from(schema.engagements)
      .innerJoin(schema.accounts, eq(schema.accounts.id, schema.engagements.accountId))
      .leftJoin(schema.contacts, eq(schema.contacts.id, schema.engagements.emergencyContactId))
      .where(
        and(
          eq(schema.engagements.state, "Testing live"),
          user.role === "admin"
            ? sql`true`
            : inArray(
                schema.engagements.id,
                db.select({ id: schema.assignments.engagementId }).from(schema.assignments).where(eq(schema.assignments.userId, user.id)),
              ),
        ),
      ),
  ]);

  const nav: NavItem[] = [
    { href: "/today", label: "Today", icon: "today" as const },
    can(user.role, "leads") && { href: "/leads", label: "Lead inbox", icon: "inbox" as const, count: newLeads },
    { href: "/pipeline", label: "Pipeline", icon: "pipeline" as const, count: pending, alert: pending > 0 },
    { href: "/accounts", label: "Accounts", icon: "accounts" as const },
    { href: "/engagements", label: "Engagements", icon: "engagements" as const },
    { href: "/radar", label: "Renewal radar", icon: "radar" as const },
    can(user.role, "bench") && { href: "/bench", label: "Bench", icon: "bench" as const },
    { href: "/wire", label: "The Wire", icon: "wire" as const },
    can(user.role, "watchtower") && { href: "/watchtower", label: "Watchtower", icon: "watchtower" as const, admin: true },
    can(user.role, "users") && { href: "/users", label: "People & access", icon: "users" as const, admin: true },
  ].filter(Boolean) as NavItem[];

  const liveBar = live.length ? (
    <div className="live-bar" role="status">
      <span className="pill-live" style={{ background: "#fff", color: "var(--red)" }}>
        LIVE
      </span>
      <span>
        <b>TESTING IN PROGRESS</b> · {live.map((l) => `${l.account} — ${l.title}`).join(" · ")}
      </span>
      {live[0].stopPhone ? (
        <a href={`tel:${live[0].stopPhone.replace(/\s+/g, "")}`}>Stop contact: {live[0].stopName}</a>
      ) : (
        <Link href={`/engagements/${live[0].id}`}>Open {live[0].ref}</Link>
      )}
    </div>
  ) : undefined;

  return (
    <Shell
      nav={nav}
      user={{ name: user.name, initials: initials(user.name), role: user.role, title: user.title }}
      week={chase.quarter.week}
      weeks={chase.quarter.weeks}
      quarter={chase.quarter.label}
      logout={logoutAction}
      strip={<ScoreStrip chase={chase} />}
      liveBar={liveBar}
    >
      {children}
    </Shell>
  );
}
