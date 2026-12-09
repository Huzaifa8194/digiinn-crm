import Link from "next/link";
import {
  ArrowRightIcon,
  ArrowsClockwiseIcon,
  BriefcaseIcon,
  CalendarCheckIcon,
  CheckCircleIcon,
  HandshakeIcon,
  SirenIcon,
  TrayIcon,
  UserPlusIcon,
} from "@phosphor-icons/react/ssr";
import type { Icon } from "@phosphor-icons/react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getToday, type NextStepItem } from "@/lib/data/today";
import { KIND_LABEL } from "@/lib/data/leads";
import { HEALTH_WORD } from "@/lib/data/accounts";
import { TZ, ago, daysFrom, dueLabel, fmtDate, fmtDay } from "@/lib/format";
import { Over } from "@/components/marks";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { clockState, fmtClock } from "../leads/_ui/clock";
import { LiveClock } from "../leads/_ui/live-clock";
import { HealthBadge, plural, renewsIn } from "../leads/_ui/visual";
import "../leads/_ui/kit.css";
import "./today.css";

export const metadata = { title: "Today" };

const hourFmt = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: TZ });

function greeting(now: Date) {
  const h = Number(hourFmt.format(now));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** "3 things are late, 2 are due today and 1 enquiry is waiting." */
function sentence(parts: string[]) {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0] + ".";
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] + ".";
}

function DueBadge({ date }: { date: string }) {
  const d = dueLabel(date);
  const n = daysFrom(date) ?? 0;
  return (
    <span className={`due-badge ${d.tone || "later"}`}>
      {d.tone === "overdue" ? `${-n} day${n === -1 ? "" : "s"} late` : d.tone === "today" ? "Due today" : `Due ${d.text}`}
    </span>
  );
}

function StepCards({ items }: { items: NextStepItem[] }) {
  return (
    <ul className="todo-list">
      {items.map((s) => (
        <li key={s.key} className="todo">
          <span className={`todo-ico ${s.entity}`} aria-hidden>
            {s.entity === "deal" ? <HandshakeIcon size={22} weight="duotone" /> : <BriefcaseIcon size={22} weight="duotone" />}
          </span>
          <div className="todo-main">
            <b>{s.nextStep}</b>
            <small>
              {s.entity === "deal" ? (
                <>
                  For the deal “{s.title}” with {s.account}
                </>
              ) : (
                <>For the client {s.account}</>
              )}
            </small>
            <span className="todo-meta">
              <DueBadge date={s.due} />
              <Over balls={s.balls} />
            </span>
          </div>
          <Link className="btn sm dark todo-go" href={s.entity === "deal" ? `/deals/${s.id}` : `/accounts/${s.id}`}>
            {s.entity === "deal" ? "Open deal" : "Open client"}
            <ArrowRightIcon aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Section({ id, icon: I, tone, title, count, explain, children }: { id: string; icon: Icon; tone: string; title: React.ReactNode; count: number; explain: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="day-sec" id={id} aria-labelledby={`${id}-h`}>
      <header className="day-sec-h">
        <span className={`sec-ico ${tone}`} aria-hidden>
          <I size={22} weight="duotone" />
        </span>
        <div>
          <h2 id={`${id}-h`}>
            {title} <span className="count">{count}</span>
          </h2>
          <p>{explain}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export default async function TodayPage() {
  const user = await requireUser();
  const now = new Date();
  const t = await getToday({ id: user.id, role: user.role }, now);
  const salesSide = can(user.role, "leads");
  const isSales = user.role === "sales";
  const firstName = user.name.split(/\s+/)[0] || user.name;

  const nLate = t.overdue.length;
  const nToday = t.dueToday.length;
  const nLeads = salesSide ? t.leads.length + t.unassigned : 0;
  const nHand = t.handovers.length;
  const nRenew = t.renewals.length;
  const allClear = nLate + nToday + nLeads + nHand + nRenew === 0;

  const parts = [
    nLate && `${plural(nLate, "thing")} ${nLate === 1 ? "is" : "are"} late`,
    nToday && `${nToday} ${nToday === 1 ? "is" : "are"} due today`,
    nLeads && `${plural(nLeads, "enquiry", "enquiries")} ${nLeads === 1 ? "is" : "are"} waiting for a reply`,
    nHand && `${plural(nHand, "handover")} ${nHand === 1 ? "is" : "are"} waiting`,
    nRenew && `${plural(nRenew, "client")} ${nRenew === 1 ? "renews" : "renew"} soon`,
  ].filter(Boolean) as string[];

  const tiles: { id: string; icon: Icon; n: number; label: string; tone: string; zero: string }[] = [
    { id: "late", icon: SirenIcon, n: nLate, label: "Late", tone: "red", zero: "Nothing late" },
    { id: "due-today", icon: CalendarCheckIcon, n: nToday, label: "Due today", tone: "gold", zero: "Nothing due today" },
    ...(salesSide ? [{ id: "enquiries", icon: TrayIcon, n: nLeads, label: "Enquiries waiting", tone: "blue", zero: "Everyone has a reply" }] : []),
    { id: "handovers", icon: HandshakeIcon, n: nHand, label: "Handovers waiting", tone: "violet", zero: "No handovers" },
    { id: "renewals", icon: ArrowsClockwiseIcon, n: nRenew, label: "Renewals soon", tone: "teal", zero: "No renewals soon" },
    ...(user.role === "delivery"
      ? [{ id: "this-week", icon: BriefcaseIcon, n: t.week.rows.length, label: "Projects this week", tone: "green", zero: "No bookings this week" }]
      : []),
  ];

  return (
    <>
      <div className="page-head today-head">
        <div>
          <h1>
            {greeting(now)}, {firstName}
          </h1>
          <p className="today-line">{allClear ? "Nothing needs you right now. Nice." : sentence(parts)}</p>
        </div>
        <p className="sub">
          <b className="today-date">{fmtDay(now)}</b>
        </p>
      </div>

      <PageGuide
        id="today"
        title="Today is your to-do list"
        art={<Illo name="welcome" size={150} />}
        lead="Everything that needs you, in one place, most urgent first. Each card says what to do and has one button that takes you there."
        points={[
          "Red means late: do those first.",
          "Press a coloured box to jump to that list.",
          "Things leave this page once they're done or given a later date.",
          "A box showing a tick means that list is all clear.",
        ]}
      />

      <nav className="tiles" aria-label="What needs you, by list">
        {tiles.map((x) =>
          x.n === 0 ? (
            <div key={x.id} className={`tile ${x.tone} zero`}>
              <span className="tile-ico" aria-hidden>
                <CheckCircleIcon size={26} weight="duotone" />
              </span>
              <span className="tile-n num">0</span>
              <span className="tile-l">{x.label}</span>
              <span className="tile-s">{x.zero}</span>
            </div>
          ) : (
            <a key={x.id} href={`#${x.id}`} className={`tile ${x.tone}`}>
              <span className="tile-ico" aria-hidden>
                <x.icon size={26} weight="duotone" />
              </span>
              <span className="tile-n num">{x.n}</span>
              <span className="tile-l">{x.label}</span>
              <span className="tile-s">Show me</span>
            </a>
          ),
        )}
      </nav>

      {allClear && (
        <section className="panel allclear">
          <div className="empty-state">
            <Illo name="allclear" size={170} />
            <b>Nothing needs you right now. Nice.</b>
            <p>
              New things appear here the moment they need you: late next steps, enquiries waiting for a reply, handovers and renewals. Meanwhile,
              check that every deal has a next step with a date.
            </p>
            <div className="row" style={{ justifyContent: "center" }}>
              <Link className="btn primary" href={user.role === "delivery" ? "/engagements" : "/pipeline"}>
                {user.role === "delivery" ? "Open my projects" : "Open my deals"}
              </Link>
              <Link className="btn" href="/guide">
                How the CRM works
              </Link>
            </div>
          </div>
        </section>
      )}

      <div className="day-secs">
        {nLate > 0 && (
          <Section
            id="late"
            icon={SirenIcon}
            tone="red"
            title="Late"
            count={nLate}
            explain={
              <>
                <Term k="nextStep">Next steps</Term> on your deals and clients whose date has passed. Do these first, or give them a new date.
              </>
            }
          >
            <StepCards items={t.overdue} />
          </Section>
        )}

        {nToday > 0 && (
          <Section id="due-today" icon={CalendarCheckIcon} tone="gold" title="Due today" count={nToday} explain="Next steps you planned for today.">
            <StepCards items={t.dueToday} />
          </Section>
        )}

        {salesSide && nLeads > 0 && (
          <Section
            id="enquiries"
            icon={TrayIcon}
            tone="blue"
            title="Enquiries waiting for a reply"
            count={nLeads}
            explain={
              <>
                People who wrote to us through the website and haven&apos;t heard back. Under 4 working hours is on time. What&apos;s an{" "}
                <Term k="lead">enquiry</Term>?
              </>
            }
          >
            <ul className="todo-list">
              {t.leads.map((l) => {
                const c = clockState(l, now);
                const hrs = c.kind === "running" ? Math.floor(c.ms / 3_600_000) : 0;
                const waited = c.kind !== "running" ? "" : hrs >= 1 ? plural(hrs, "working hour") : plural(Math.max(1, Math.floor(c.ms / 60_000)), "minute");
                const who = l.company || l.name || l.email;
                return (
                  <li key={l.id} className={`todo${c.kind === "running" && c.sla === "overdue" ? " is-late" : ""}`}>
                    <span className="todo-ico lead" aria-hidden>
                      <TrayIcon size={22} weight="duotone" />
                    </span>
                    <div className="todo-main">
                      <b>
                        Reply to {who}
                        {waited ? ` — they've waited ${waited}` : ""}
                      </b>
                      <small>
                        {[l.company ? l.name : "", KIND_LABEL[l.kind], l.product || l.interest ? `wants ${l.product || l.interest}` : ""].filter(Boolean).join(" · ")}
                      </small>
                      <span className="todo-meta">
                        <LiveClock receivedAt={l.receivedAt.toISOString()} firstTouchAt={null} status={l.status} country={l.country} now={now.getTime()} />
                      </span>
                    </div>
                    <Link className="btn sm dark todo-go" href={`/leads/${l.id}`}>
                      Open enquiry
                      <ArrowRightIcon aria-hidden />
                    </Link>
                  </li>
                );
              })}
              {t.unassigned > 0 && (
                <li className="todo">
                  <span className="todo-ico lead" aria-hidden>
                    <UserPlusIcon size={22} weight="duotone" />
                  </span>
                  <div className="todo-main">
                    <b>
                      {t.unassigned === 1 ? "1 new enquiry has" : `${t.unassigned} new enquiries have`} nobody looking after {t.unassigned === 1 ? "it" : "them"}
                    </b>
                    <small>Pick one up, reply, and it becomes yours.</small>
                  </div>
                  <Link className="btn sm dark todo-go" href="/leads?owner=none">
                    Pick one up
                    <ArrowRightIcon aria-hidden />
                  </Link>
                </li>
              )}
            </ul>
          </Section>
        )}

        {nHand > 0 && (
          <Section
            id="handovers"
            icon={HandshakeIcon}
            tone="violet"
            title={isSales ? "Your won deals waiting for Delivery" : "Handovers waiting for you"}
            count={nHand}
            explain={
              <>
                {isSales ? "You won these deals. " : "Sales won these deals. "}A <Term k="handover">handover</Term> tells Delivery exactly what was sold;
                Delivery has 3 working days to accept it or send it back.
              </>
            }
          >
            <ul className="todo-list">
              {t.handovers.map((h) => {
                const what = isSales
                  ? h.submittedAt
                    ? `Wait for Delivery to accept “${h.title}”`
                    : `Fill in the handover form for “${h.title}”`
                  : h.submittedAt
                    ? `Accept or send back the handover for “${h.title}”`
                    : `Waiting for sales to fill in the handover form for “${h.title}”`;
                return (
                  <li key={h.id} className={`todo${h.overdue ? " is-late" : ""}`}>
                    <span className="todo-ico handover" aria-hidden>
                      <HandshakeIcon size={22} weight="duotone" />
                    </span>
                    <div className="todo-main">
                      <b>{what}</b>
                      <small>
                        {h.account}
                        {h.wonAt ? ` · won ${ago(h.wonAt, now)}` : ""}
                        {h.ownerName && !isSales ? ` · sold by ${h.ownerName}` : ""}
                      </small>
                      <span className="todo-meta">
                        {h.due ? (
                          h.overdue ? (
                            <span className="due-badge overdue">Late: was due {fmtDate(h.due)}</span>
                          ) : (
                            <span className="due-badge later" title="Counted in working hours, Pakistan week (Mon–Sat 9–6)">
                              {fmtClock(h.leftMs ?? 0)} of working time left
                            </span>
                          )
                        ) : (
                          <span className="due-badge later">No deadline set</span>
                        )}
                      </span>
                    </div>
                    <Link className="btn sm dark todo-go" href={`/deals/${h.id}`}>
                      {!isSales && h.submittedAt ? "Open handover" : "Open deal"}
                      <ArrowRightIcon aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}

        {t.week.rows.length > 0 && (
          <Section
            id="this-week"
            icon={BriefcaseIcon}
            tone="green"
            title="Your projects this week"
            count={t.week.rows.length}
            explain={
              <>
                <Term k="engagement">Projects</Term> you&apos;re booked on between {fmtDate(t.week.mon)} and {fmtDate(t.week.sun)}.
              </>
            }
          >
            <ul className="todo-list">
              {t.week.rows.map((e) => (
                <li key={e.engagementId + e.start} className="todo">
                  <span className="todo-ico project" aria-hidden>
                    <BriefcaseIcon size={22} weight="duotone" />
                  </span>
                  <div className="todo-main">
                    <b>{e.title}</b>
                    <small>
                      {e.account} · you&apos;re the {e.role} · {Number(e.daysPerWeek)} day{Number(e.daysPerWeek) === 1 ? "" : "s"} a week · booked {fmtDate(e.start)} to{" "}
                      {fmtDate(e.end)}
                    </small>
                    <span className="todo-meta">
                      <span className={`tag ${e.state === "Testing live" ? "live" : e.state === "At risk" ? "stalled" : "neutral"}`}>{e.state}</span>
                      {(e.windowStart || e.windowEnd) && (
                        <span className="small mute">
                          Testing allowed {fmtDate(e.windowStart)} to {fmtDate(e.windowEnd)}
                        </span>
                      )}
                    </span>
                  </div>
                  <Link className="btn sm dark todo-go" href={`/engagements/${e.engagementId}`}>
                    Open project
                    <ArrowRightIcon aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {nRenew > 0 && (
          <Section
            id="renewals"
            icon={ArrowsClockwiseIcon}
            tone="teal"
            title="Renewals soon"
            count={nRenew}
            explain={
              <>
                Clients you look after whose contract or licence ends within 30 days (or ended in the last 30). A{" "}
                <Term k="renewal">renewal</Term> is our chance to keep working with them.
              </>
            }
          >
            <ul className="todo-list">
              {t.renewals.map((r) => {
                const rn = renewsIn(r.renewalDate, now);
                return (
                  <li key={r.id} className={`todo${rn.tone === "past" ? " is-late" : ""}`}>
                    <span className="todo-ico renew" aria-hidden>
                      <ArrowsClockwiseIcon size={22} weight="duotone" />
                    </span>
                    <div className="todo-main">
                      <b>
                        {rn.tone === "past" ? `${r.name}: renewal date has passed` : `${r.name} ${rn.text.charAt(0).toLowerCase()}${rn.text.slice(1)}`}
                      </b>
                      <small>{r.nextStep ? `Next step: ${r.nextStep}` : "No next step yet. Plan the renewal conversation."}</small>
                      <span className="todo-meta">
                        <span className={`due-badge ${rn.tone === "past" ? "overdue" : rn.tone === "soon" ? "today" : "later"}`}>{rn.text}</span>
                        <HealthBadge health={r.health} note={r.healthNote} />
                        {r.healthNote && r.health !== "green" && (
                          <span className="small mute">
                            {HEALTH_WORD[r.health]}: {r.healthNote}
                          </span>
                        )}
                      </span>
                    </div>
                    <Link className="btn sm dark todo-go" href={`/accounts/${r.id}`}>
                      Open client
                      <ArrowRightIcon aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
