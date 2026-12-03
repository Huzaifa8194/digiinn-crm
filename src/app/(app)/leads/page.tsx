import Link from "next/link";
import { Search } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { KIND_LABEL, LEAD_STATUSES, PARTNER_TYPE_LABEL, STATUS_LABEL, leadCounts, listLeads, responseStats, type LeadStatus } from "@/lib/data/leads";
import { ago, fmtTime } from "@/lib/format";
import { clockState, fmtClock } from "./_ui/clock";
import { LiveClock } from "./_ui/live-clock";
import "./_ui/kit.css";
import "./leads.css";

export const metadata = { title: "Lead inbox" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

const EMPTY: Record<LeadStatus, { title: string; body: string }> = {
  new: {
    title: "Nothing waiting for a reply",
    body: "Website inquiries, demo requests and partner applications land here the moment digiinn360.com sends them. The clock starts on arrival.",
  },
  contacted: { title: "No leads in conversation", body: "Open a new lead and press “Mark contacted” after your first reply; it moves here." },
  qualified: { title: "Nothing qualified yet", body: "Qualify a contacted lead once it has a real need, budget or deadline, then convert it to a deal." },
  converted: { title: "No conversions yet", body: "“Convert to deal” on a lead creates the account, contact and deal in one step and links them here." },
  closed: { title: "Nothing closed as no fit", body: "Leads you close with a reason are kept here so the Leak report can count them." },
  spam: { title: "No spam", body: "Leads marked as spam stop counting on the response clock and wait here." },
};

export default async function LeadsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  requireCan(user, "leads");
  const sp = await searchParams;
  const status = (LEAD_STATUSES as readonly string[]).includes(one(sp.status)) ? (one(sp.status) as LeadStatus) : "new";
  const q = one(sp.q).trim().slice(0, 100);
  const owner = one(sp.owner) === "me" ? "me" : one(sp.owner) === "none" ? "none" : "";
  const now = new Date();

  const [rows, counts, stats] = await Promise.all([listLeads({ status, q, owner, userId: user.id }), leadCounts(), responseStats(now)]);

  const href = (p: { status?: string; q?: string; owner?: string }) => {
    const u = new URLSearchParams();
    const s = p.status ?? status;
    if (s !== "new") u.set("status", s);
    const qq = p.q ?? q;
    if (qq) u.set("q", qq);
    const o = p.owner ?? owner;
    if (o) u.set("owner", o);
    const str = u.toString();
    return str ? `/leads?${str}` : "/leads";
  };

  const waiting = rows.filter((r) => !r.firstTouchAt).length;

  return (
    <>
      <div className="page-head">
        <h1>Lead inbox</h1>
        <p className="sub">
          {stats.unanswered === 0
            ? "Every website lead has had a first reply."
            : `${stats.unanswered} waiting for a first reply${stats.overdue ? ` · ${stats.overdue} overdue` : ""} · oldest first`}
        </p>
        <div className="actions">
          <form className="leads-head-search" role="search" action="/leads">
            {status !== "new" && <input type="hidden" name="status" value={status} />}
            {owner && <input type="hidden" name="owner" value={owner} />}
            <label className="search">
              <Search aria-hidden strokeWidth={1.75} />
              <span className="sr-only">Search leads</span>
              <input className="input" type="search" name="q" defaultValue={q} placeholder="Name, company, email, topic" maxLength={100} />
            </label>
          </form>
        </div>
      </div>

      <nav className="tabs" aria-label="Lead status">
        {LEAD_STATUSES.map((s) => (
          <Link key={s} href={href({ status: s })} aria-current={s === status ? "page" : undefined}>
            {STATUS_LABEL[s]}
            <i>{counts[s]}</i>
          </Link>
        ))}
      </nav>

      <div className="grid-2">
        <div className="stack" style={{ gap: 0 }}>
          <div className="filters">
            <span className="seg" role="group" aria-label="Owner">
              <Link href={href({ owner: "" })} aria-current={owner === "" ? "true" : undefined}>
                Everyone
              </Link>
              <Link href={href({ owner: "me" })} aria-current={owner === "me" ? "true" : undefined}>
                Mine
              </Link>
              <Link href={href({ owner: "none" })} aria-current={owner === "none" ? "true" : undefined}>
                Unassigned
              </Link>
            </span>
            {q && (
              <span className="small mute">
                Matching “{q}” · <Link href={href({ q: "" })} className="link">Clear search</Link>
              </span>
            )}
          </div>

          {rows.length === 0 ? (
            <div className="table-wrap">
              <div className="empty">
                {q || owner ? (
                  <>
                    <b>No {STATUS_LABEL[status].toLowerCase()} leads match</b>
                    {q ? `Nothing matches “${q}”` : "Nothing for this owner filter"} here. Try another tab, or{" "}
                    <Link href={href({ q: "", owner: "" })} className="link">
                      clear the filters
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    <b>{EMPTY[status].title}</b>
                    {EMPTY[status].body}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tbl leads-tbl">
                <thead>
                  <tr>
                    <th>Response clock</th>
                    <th>Kind</th>
                    <th>From</th>
                    <th>Wants</th>
                    <th>Source</th>
                    <th>Owner</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const c = clockState(r, now);
                    const overdue = c.kind === "running" && c.sla === "overdue";
                    const wants =
                      r.kind === "partner"
                        ? PARTNER_TYPE_LABEL[r.partnerType] ?? (r.partnerType || "Partner programme")
                        : r.product || r.interest || "Not stated";
                    return (
                      <tr key={r.id} className={`row-link${overdue ? " is-stalled" : ""}`}>
                        <td className="c-clock">
                          <LiveClock
                            receivedAt={r.receivedAt.toISOString()}
                            firstTouchAt={r.firstTouchAt?.toISOString() ?? null}
                            status={r.status}
                            country={r.country}
                            now={now.getTime()}
                          />
                        </td>
                        <td>
                          <span className={`kind ${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                        </td>
                        <td className="who">
                          <Link className="cover" href={`/leads/${r.id}`}>
                            <b>{r.name || r.email}</b>
                          </Link>
                          <small>{[r.company, r.country].filter(Boolean).join(" · ") || r.email}</small>
                        </td>
                        <td className="c-wants">
                          <b title={wants}>{wants}</b>
                          {r.kind !== "partner" && r.product && r.interest && <small>{r.interest}</small>}
                        </td>
                        <td className="c-src">{r.sourcePage || "—"}</td>
                        <td className="nowrap">{r.ownerName ?? <span className="tag neutral">Unassigned</span>}</td>
                        <td className="nowrap">
                          <b className="num" style={{ fontSize: 15 }}>{ago(r.receivedAt, now)}</b>
                          <small>{fmtTime(r.receivedAt)}</small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 0 && (
            <div className="tbl-foot">
              <span>
                <b>{rows.length}</b> {STATUS_LABEL[status].toLowerCase()}
              </span>
              {waiting > 0 && (
                <span>
                  <b>{waiting}</b> without a first reply
                </span>
              )}
              <span>Clock counts working time in the lead&apos;s country.</span>
            </div>
          )}
        </div>

        <aside className="side-col">
          <section className="panel" aria-labelledby="rc-h">
            <h2 className="panel-h" id="rc-h">
              Response clock<span className="aside">LAST 30 DAYS</span>
            </h2>
            <div className="big-stat">
              <span className="label">Median first reply</span>
              <span className="v">{stats.medianMs === null ? "—" : fmtClock(stats.medianMs)}</span>
              <span className="small mute">
                {stats.answered30 ? `across ${stats.answered30} answered lead${stats.answered30 === 1 ? "" : "s"}, working time` : "No replies logged in 30 days"}
              </span>
            </div>
            <div className="stat-row">
              <div>
                <span className="label">Unanswered</span>
                <span className="v">{stats.unanswered}</span>
              </div>
              <div>
                <span className="label">Overdue</span>
                <span className={`v${stats.overdue ? " bad" : ""}`}>{stats.overdue}</span>
              </div>
              <div>
                <span className="label">Answered</span>
                <span className="v">{stats.answered30}</span>
              </div>
            </div>
          </section>
          <section className="panel" aria-labelledby="sla-h">
            <h2 className="panel-h light" id="sla-h">
              How the clock scores
            </h2>
            <div className="panel-b">
              <ul className="sla-key">
                <li>
                  <span className="tag ok">Within 4 h</span> on time
                </li>
                <li>
                  <span className="tag warn">Over 4 h</span> reply today
                </li>
                <li>
                  <span className="tag overdue">! Overdue</span> over 24 working hours
                </li>
              </ul>
              <p className="small mute" style={{ marginTop: 10 }}>
                Only working hours count: Pakistan Mon–Sat 9–18 PKT; UAE, Oman, Qatar and Saudi Arabia Mon–Fri 9–18 local. Other countries use
                the Pakistan week. The clock stops at the first logged reply.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
