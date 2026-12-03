import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getToday, type NextStepItem } from "@/lib/data/today";
import { KIND_LABEL } from "@/lib/data/leads";
import { ago, fmtDate, fmtDay, fmtTime } from "@/lib/format";
import { Due, Over } from "@/components/marks";
import { fmtClock } from "../leads/_ui/clock";
import { LiveClock } from "../leads/_ui/live-clock";
import "../leads/_ui/kit.css";
import "./today.css";

export const metadata = { title: "Today" };

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const HEALTH_LABEL = { green: "Green", amber: "Amber", red: "Red" } as const;

function StepRows({ items }: { items: NextStepItem[] }) {
  return (
    <ul>
      {items.map((s) => (
        <li key={s.key} className="day-row">
          <div className="day-main">
            <Link className="cover" href={s.entity === "deal" ? `/deals/${s.id}` : `/accounts/${s.id}`}>
              <b>{s.nextStep}</b>
            </Link>
            <small>
              {s.entity === "deal" ? (
                <>
                  <span className="num">{s.ref}</span> {s.title} · {s.account}
                </>
              ) : (
                <>Account · {s.account}</>
              )}
            </small>
          </div>
          <div className="day-end">
            <Due date={s.due} />
            <Over balls={s.balls} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function TodayPage() {
  const user = await requireUser();
  const now = new Date();
  const t = await getToday({ id: user.id, role: user.role }, now);
  const salesSide = can(user.role, "leads");
  const showWeek = user.role === "delivery" || t.week.rows.length > 0;

  const summary = [
    t.overdue.length && `${t.overdue.length} overdue`,
    t.dueToday.length && `${t.dueToday.length} due today`,
    salesSide && t.leads.length && plural(t.leads.length, "unanswered lead"),
    t.handovers.length && plural(t.handovers.length, "handover") + (user.role === "sales" ? " pending" : " waiting"),
    t.week.rows.length && plural(t.week.rows.length, "engagement") + " this week",
    t.renewals.length && plural(t.renewals.length, "renewal") + " in 30 days",
  ].filter(Boolean) as string[];

  return (
    <>
      <div className="page-head">
        <h1>Today</h1>
        <p className="sub">
          <b className="today-date">{fmtDay(now)}</b> · {summary.length ? summary.join(" · ") : "Nothing overdue, nothing waiting on you. A clear day."}
        </p>
      </div>

      <div className="today-grid">
        {/* 1. Overdue */}
        <section className={`panel${t.overdue.length ? " urgent" : ""}`} aria-labelledby="od-h">
          <h2 className="panel-h" id="od-h">
            Overdue{t.overdue.length > 0 && <span className="count">{t.overdue.length}</span>}
            <span className="aside">YOUR NEXT STEPS</span>
          </h2>
          {t.overdue.length ? (
            <StepRows items={t.overdue} />
          ) : (
            <div className="empty">
              <b>Nothing overdue</b>
              Next steps on deals you own and accounts you manage show here the day after they slip.
            </div>
          )}
        </section>

        {/* 2. Due today */}
        <section className="panel" aria-labelledby="dt-h">
          <h2 className="panel-h" id="dt-h">
            Due today{t.dueToday.length > 0 && <span className="count">{t.dueToday.length}</span>}
          </h2>
          {t.dueToday.length ? (
            <StepRows items={t.dueToday} />
          ) : (
            <div className="empty">
              <b>Nothing due today</b>
              Give every deal and account a next step with a date; the ones due today land here first thing.
            </div>
          )}
        </section>

        {/* 3. Unanswered leads (sales / admin) */}
        {salesSide && (
          <section className="panel" aria-labelledby="ul-h">
            <h2 className="panel-h" id="ul-h">
              Unanswered leads{t.leads.length > 0 && <span className="count">{t.leads.length}</span>}
              <span className="aside">RESPONSE CLOCK</span>
            </h2>
            {t.leads.length ? (
              <ul>
                {t.leads.map((l) => (
                  <li key={l.id} className="day-row">
                    <div className="day-main">
                      <Link className="cover" href={`/leads/${l.id}`}>
                        <b>{l.name || l.email}</b>
                      </Link>
                      <small>
                        <span className={`kind ${l.kind}`}>{KIND_LABEL[l.kind]}</span> · {[l.company, l.country].filter(Boolean).join(", ") || l.email}
                        {l.product || l.interest ? ` · ${l.product || l.interest}` : ""}
                      </small>
                    </div>
                    <div className="day-end">
                      <LiveClock
                        receivedAt={l.receivedAt.toISOString()}
                        firstTouchAt={null}
                        status={l.status}
                        country={l.country}
                        now={now.getTime()}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                <b>No leads waiting on you</b>
                Leads assigned to you show here until you log the first reply. Under 4 working hours is on time.
              </div>
            )}
            {t.unassigned > 0 && (
              <p className="panel-foot">
                {plural(t.unassigned, "new lead")} in the inbox {t.unassigned === 1 ? "has" : "have"} no owner yet.{" "}
                <Link className="link" href="/leads?owner=none">
                  Pick them up
                </Link>
              </p>
            )}
          </section>
        )}

        {/* 4. Handovers */}
        <section className="panel" aria-labelledby="ho-h">
          <h2 className="panel-h" id="ho-h">
            {user.role === "sales" ? "Your wins awaiting handover" : "Handovers waiting on you"}
            {t.handovers.length > 0 && <span className="count">{t.handovers.length}</span>}
            <span className="aside">3 WORKING DAYS</span>
          </h2>
          {t.handovers.length ? (
            <ul>
              {t.handovers.map((h) => (
                <li key={h.id} className={`day-row${h.overdue ? " is-late" : ""}`}>
                  <div className="day-main">
                    <Link className="cover" href={`/deals/${h.id}`}>
                      <b>
                        <span className="num">{h.ref}</span> {h.title}
                      </b>
                    </Link>
                    <small>
                      {h.account}
                      {h.wonAt ? ` · won ${ago(h.wonAt, now)}` : ""}
                      {h.ownerName && user.role !== "sales" ? ` · ${h.ownerName}` : ""}
                      {h.submittedAt ? ` · packet in ${fmtTime(h.submittedAt)}` : " · packet not submitted"}
                    </small>
                  </div>
                  <div className="day-end">
                    {h.due ? (
                      h.overdue ? (
                        <span className="tag overdue">! Overdue · due {fmtDate(h.due)}</span>
                      ) : (
                        <span className="clock">
                          <span className="clock-v num">{fmtClock(h.leftMs ?? 0)}</span>
                          <span className="clock-s">working time left</span>
                        </span>
                      )
                    ) : (
                      <span className="mute small">No due date</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              {user.role === "sales" ? (
                <>
                  <b>No wins waiting on Delivery</b>
                  When a deal goes Won, submit its handover packet; Delivery has 3 working days to accept or reject it.
                </>
              ) : (
                <>
                  <b>No handovers to decide</b>
                  Won deals land here with their packet. Accept or reject within 3 working days; nothing can be scheduled until you accept.
                </>
              )}
            </div>
          )}
        </section>

        {/* 5. Engagements this week (delivery) */}
        {showWeek && (
          <section className="panel" aria-labelledby="wk-h">
            <h2 className="panel-h" id="wk-h">
              Your engagements this week{t.week.rows.length > 0 && <span className="count">{t.week.rows.length}</span>}
              <span className="aside">
                {fmtDate(t.week.mon).toUpperCase()} – {fmtDate(t.week.sun).toUpperCase()}
              </span>
            </h2>
            {t.week.rows.length ? (
              <ul>
                {t.week.rows.map((e) => (
                  <li key={e.engagementId + e.start} className="day-row">
                    <div className="day-main">
                      <Link className="cover" href={`/engagements/${e.engagementId}`}>
                        <b>
                          <span className="num">{e.ref}</span> {e.title}
                        </b>
                      </Link>
                      <small>
                        {e.account} · {e.role} · {Number(e.daysPerWeek)} d/wk · booked {fmtDate(e.start)}–{fmtDate(e.end)}
                      </small>
                    </div>
                    <div className="day-end">
                      <span className={`tag ${e.state === "Testing live" ? "live" : e.state === "At risk" ? "stalled" : "neutral"}`}>{e.state}</span>
                      {(e.windowStart || e.windowEnd) && (
                        <span className="small mute nowrap">
                          window {fmtDate(e.windowStart)}–{fmtDate(e.windowEnd)}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                <b>No bookings this week</b>
                Your assignments appear here once a delivery lead books you on an engagement. Check the Bench for next week.
              </div>
            )}
          </section>
        )}

        {/* 6. Renewals */}
        <section className="panel" aria-labelledby="rn-h">
          <h2 className="panel-h" id="rn-h">
            Renewals in 30 days{t.renewals.length > 0 && <span className="count">{t.renewals.length}</span>}
            <span className="aside">ACCOUNTS YOU OWN</span>
          </h2>
          {t.renewals.length ? (
            <ul>
              {t.renewals.map((r) => (
                <li key={r.id} className="day-row">
                  <div className="day-main">
                    <Link className="cover" href={`/accounts/${r.id}`}>
                      <b>{r.name}</b>
                    </Link>
                    <small>
                      <span className={`health ${r.health}`}>{HEALTH_LABEL[r.health]}</span>
                      {r.healthNote ? ` · ${r.healthNote}` : ""}
                      {r.nextStep ? ` · next: ${r.nextStep}` : " · no next step set"}
                    </small>
                  </div>
                  <div className="day-end">
                    <Due date={r.renewalDate} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <b>No renewals in the next 30 days</b>
              Set renewal dates on your accounts so nothing renews by surprise. The Renewal radar shows the next 90 days.
            </div>
          )}
        </section>
      </div>
    </>
  );
}
