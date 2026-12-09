import Link from "next/link";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { logoutAction } from "@/lib/auth/actions";
import { getChase } from "@/lib/data/scoreboard";
import { initials } from "@/lib/format";
import { Shell, type NavItem } from "@/components/shell";
import { MyBar } from "@/components/my-bar";
import { PrefsProvider } from "@/components/prefs";
import { getBarData, getBarPrefs } from "@/lib/data/bar";
import { appAttrs } from "@/lib/bar";
import { FeedbackToaster } from "@/components/feedback";
import { WelcomeTour } from "@/components/welcome-tour";
import { NotesDock } from "@/components/notes-dock";
import { notesFor } from "@/lib/data/notes";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser({ allowMustChange: true });
  const db = await getDb();

  const [myNotes, chase, [{ newLeads }], [{ pending }], live] = await Promise.all([
    // Never let notes take the whole app down (e.g. before `npm run db:migrate` has added the table).
    notesFor(user.id).catch((err) => {
      console.error("notes: couldn't load", err instanceof Error ? err.message : err);
      return [];
    }),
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

  const [barPrefs, barData] = await Promise.all([
    getBarPrefs(user.id, user.role),
    getBarData(user, chase, { newLeads, pendingHandovers: pending }),
  ]);

  const nav: NavItem[] = [
    { href: "/today", label: "Today", hint: "Your to-do list: what's late, what's due today", icon: "today" as const },
    can(user.role, "leads") && { href: "/leads", label: "New enquiries", hint: "People who contacted us through the website", icon: "inbox" as const, count: newLeads },
    { href: "/pipeline", label: "Deals", hint: "Work we're trying to sell, step by step", icon: "pipeline" as const, count: pending, alert: pending > 0 },
    { href: "/accounts", label: "Clients", hint: "Every company we work with or talk to", icon: "accounts" as const },
    { href: "/engagements", label: "Projects", hint: "Work we're doing for clients after they sign", icon: "engagements" as const },
    { href: "/radar", label: "Renewals", hint: "Clients whose contract, licence or audit is coming up", icon: "radar" as const },
    can(user.role, "bench") && { href: "/bench", label: "Team schedule", hint: "Who is busy or free over the next 8 weeks", icon: "bench" as const },
    { href: "/wire", label: "Big picture", hint: "Every client on one screen, from first contact to renewal", icon: "wire" as const },
    can(user.role, "watchtower") && { href: "/watchtower", label: "Security log", hint: "Sign-ins, exports and everything sensitive that happened", icon: "watchtower" as const, admin: true },
    can(user.role, "users") && { href: "/users", label: "People & access", hint: "Add staff, change roles, reset access", icon: "users" as const, admin: true },
  ].filter(Boolean) as NavItem[];

  const liveBar = live.length ? (
    <div className="live-bar" role="status">
      <span className="pill-live" style={{ background: "#fff", color: "var(--red)" }}>
        LIVE
      </span>
      <span>
        <b>SECURITY TESTING IS RUNNING NOW</b> · {live.map((l) => `${l.account} — ${l.title}`).join(" · ")}
      </span>
      {live[0].stopPhone ? (
        <a href={`tel:${live[0].stopPhone.replace(/\s+/g, "")}`}>Emergency stop: call {live[0].stopName}</a>
      ) : (
        <Link href={`/engagements/${live[0].id}`}>Open {live[0].ref}</Link>
      )}
    </div>
  ) : undefined;

  return (
    <PrefsProvider initial={barPrefs} role={user.role}>
    <Shell
      nav={nav}
      user={{ name: user.name, initials: initials(user.name), role: user.role, title: user.title }}
      week={chase.quarter.week}
      weeks={chase.quarter.weeks}
      quarter={chase.quarter.label}
      logout={logoutAction}
      strip={<MyBar data={barData} nowIso={new Date().toISOString()} />}
      liveBar={liveBar}
      attrs={appAttrs(barPrefs)}
    >
      {children}
      <FeedbackToaster />
      <WelcomeTour name={user.name.split(" ")[0]} role={user.role} />
      <NotesDock initial={myNotes} />
    </Shell>
    </PrefsProvider>
  );
}
