import Link from "next/link";
import { CheckCircleIcon, HourglassMediumIcon, InfoIcon, MagnifyingGlassIcon, WarningCircleIcon } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import {
  KIND_LABEL,
  LEAD_STATUSES,
  PARTNER_TYPE_LABEL,
  STATUS_HINT,
  STATUS_LABEL,
  leadCounts,
  listLeads,
  responseStats,
  type LeadStatus,
} from "@/lib/data/leads";
import { ago, fmtTime } from "@/lib/format";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { clockState, fmtClock } from "./_ui/clock";
import { LiveClock } from "./_ui/live-clock";
import { Avatar, KindIcon, plural } from "./_ui/visual";
import "./_ui/kit.css";
import "./leads.css";

export const metadata = { title: "New enquiries" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

const EMPTY: Record<LeadStatus, { title: string; body: string; action: { label: string; status: LeadStatus } }> = {
  new: {
    title: "Nothing waiting for a reply",
    body: "When someone fills in a form on digiinn360.com it appears here straight away, with a clock showing how long they've waited.",
    action: { label: "See enquiries we've replied to", status: "contacted" },
  },
  contacted: {
    title: "No conversations going on",
    body: "Open a new enquiry, reply to the sender, then press “I've replied”. It moves here.",
    action: { label: "Go to new enquiries", status: "new" },
  },
  qualified: {
    title: "No good fits yet",
    body: "Mark an enquiry as a good fit when there's a real need, a budget or a deadline. Then turn it into a deal.",
    action: { label: "Go to replied enquiries", status: "contacted" },
  },
  converted: {
    title: "No enquiries turned into deals yet",
    body: "“Turn into a deal” on an enquiry creates the client, the person and the deal in one step. They're listed here afterwards.",
    action: { label: "Go to new enquiries", status: "new" },
  },
  closed: {
    title: "Nothing closed as not a fit",
    body: "Enquiries you close with a reason are kept here, so we can see what people ask for that we don't do.",
    action: { label: "Go to new enquiries", status: "new" },
  },
  spam: {
    title: "No spam",
    body: "Enquiries marked as spam wait here and stop counting on the reply clock. Nothing is ever deleted.",
    action: { label: "Go to new enquiries", status: "new" },
  },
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
        <h1>New enquiries</h1>
        <p className="sub">
          {stats.unanswered === 0
            ? "Everyone who wrote to us has had a reply."
            : `${plural(stats.unanswered, "enquiry", "enquiries")} waiting for a first reply${stats.overdue ? ` · ${stats.overdue} waited too long` : ""}. Oldest first.`}
        </p>
        <div className="actions">
          <form className="leads-head-search" role="search" action="/leads">
            {status !== "new" && <input type="hidden" name="status" value={status} />}
            {owner && <input type="hidden" name="owner" value={owner} />}
            <label className="search">
              <MagnifyingGlassIcon aria-hidden />
              <span className="sr-only">Search enquiries</span>
              <input className="input" type="search" name="q" defaultValue={q} placeholder="Search name, company, email, topic" maxLength={100} />
            </label>
          </form>
        </div>
      </div>

      <PageGuide
        id="leads"
        title="What is an enquiry?"
        art={<Illo name="inbox" size={150} />}
        lead={
          <>
            When someone fills in a form on our website (asking for a quote, a demo, or to partner with us), it lands here as an{" "}
            <Term k="lead">enquiry</Term>. Your job: reply quickly, then decide if there&apos;s work for us.
          </>
        }
        points={[
          "The reply clock counts working hours since they wrote. Under 4 hours is on time; red means reply now.",
          "Open a card, reply to them by email or phone, then press “I've replied” so the clock stops.",
          "Real work to price? “Turn into a deal” creates the client, the person and the deal in one go.",
          "Not a fit, or spam? Close it in one click. Nothing is deleted and you can reopen it.",
        ]}
      />

      <nav className="tabs" aria-label="Enquiries by status">
        {LEAD_STATUSES.map((s) => (
          <Link key={s} href={href({ status: s })} aria-current={s === status ? "page" : undefined} title={STATUS_HINT[s]}>
            {STATUS_LABEL[s]}
            <i>{counts[s]}</i>
          </Link>
        ))}
      </nav>
      <p className="tab-hint">
        <InfoIcon size={16} weight="duotone" aria-hidden />
        {STATUS_HINT[status]}
      </p>

      <div className="grid-2">
        <div className="stack" style={{ gap: 0 }}>
          <div className="filters">
            <span className="seg" role="group" aria-label="Whose enquiries">
              <Link href={href({ owner: "" })} aria-current={owner === "" ? "true" : undefined}>
                Everyone&apos;s
              </Link>
              <Link href={href({ owner: "me" })} aria-current={owner === "me" ? "true" : undefined}>
                Mine
              </Link>
              <Link href={href({ owner: "none" })} aria-current={owner === "none" ? "true" : undefined}>
                Nobody&apos;s yet
              </Link>
            </span>
            {q && (
              <span className="small mute">
                Showing matches for “{q}” ·{" "}
                <Link href={href({ q: "" })} className="link">
                  Clear search
                </Link>
              </span>
            )}
          </div>

          {rows.length === 0 ? (
            <div className="panel">
              {q || owner ? (
                <div className="empty-state">
                  <Illo name="empty" size={120} />
                  <b>No enquiries match</b>
                  <p>
                    {q ? `Nothing under “${STATUS_LABEL[status]}” matches “${q}”.` : `Nothing under “${STATUS_LABEL[status]}” for this filter.`} Try another
                    tab, or show everything.
                  </p>
                  <Link className="btn" href={href({ q: "", owner: "" })}>
                    Clear the filters
                  </Link>
                </div>
              ) : (
                <div className="empty-state">
                  <Illo name={status === "new" ? "allclear" : "empty"} size={120} />
                  <b>{EMPTY[status].title}</b>
                  <p>{EMPTY[status].body}</p>
                  <Link className="btn" href={href({ status: EMPTY[status].action.status })}>
                    {EMPTY[status].action.label}
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <ul className="lead-cards" aria-label={`${STATUS_LABEL[status]} enquiries`}>
              {rows.map((r) => {
                const c = clockState(r, now);
                const overdue = c.kind === "running" && c.sla === "overdue";
                const wants =
                  r.kind === "partner"
                    ? PARTNER_TYPE_LABEL[r.partnerType] ?? (r.partnerType || "Join our partner programme")
                    : [r.product, r.interest].filter(Boolean).join(" · ") || "They didn't say";
                const company = r.company || r.name || r.email;
                const person = r.company ? r.name : "";
                return (
                  <li key={r.id}>
                    <Link className={`lead-card${overdue ? " is-overdue" : ""}`} href={`/leads/${r.id}`}>
                      <KindIcon kind={r.kind} size={44} />
                      <span className="lc-main">
                        <span className="lc-kind">
                          {KIND_LABEL[r.kind]} · <span title={fmtTime(r.receivedAt)}>arrived {ago(r.receivedAt, now)}</span>
                        </span>
                        <b className="lc-co">{company}</b>
                        <span className="lc-who">{[person, r.country].filter(Boolean).join(" · ") || r.email}</span>
                        <span className="lc-wants">
                          <span className="mute">Wants: </span>
                          {wants}
                        </span>
                      </span>
                      <span className="lc-end">
                        <LiveClock
                          receivedAt={r.receivedAt.toISOString()}
                          firstTouchAt={r.firstTouchAt?.toISOString() ?? null}
                          status={r.status}
                          country={r.country}
                          now={now.getTime()}
                        />
                        <span className="lc-owner">
                          <Avatar name={r.ownerName} size={24} decorative />
                          <span>{r.ownerName ?? "Nobody yet"}</span>
                        </span>
                        <span className="btn sm dark lc-open">Open</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 0 && (
            <div className="tbl-foot">
              <span>
                <b>{rows.length}</b> shown
              </span>
              {waiting > 0 && (
                <span>
                  <b>{waiting}</b> still waiting for a first reply
                </span>
              )}
              <span>The clock only counts working hours in the sender&apos;s country.</span>
            </div>
          )}
        </div>

        <aside className="side-col">
          <section className="panel" aria-labelledby="rc-h">
            <h2 className="panel-h" id="rc-h">
              How fast we reply<span className="aside">LAST 30 DAYS</span>
            </h2>
            <div className="big-stat">
              <span className="label">Typical first reply</span>
              <span className="v">{stats.medianMs === null ? "—" : fmtClock(stats.medianMs)}</span>
              <span className="small mute">
                {stats.answered30
                  ? `The middle value across ${plural(stats.answered30, "answered enquiry", "answered enquiries")}, in working hours.`
                  : "No replies logged in the last 30 days."}
              </span>
            </div>
            <div className="stat-row">
              <div>
                <span className="label">Waiting</span>
                <span className="v">{stats.unanswered}</span>
              </div>
              <div>
                <span className="label">Waited too long</span>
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
              How the reply clock works
            </h2>
            <div className="panel-b">
              <ul className="sla-key">
                <li>
                  <span className="rclock wait">
                    <HourglassMediumIcon size={16} weight="duotone" aria-hidden />
                    Waiting 2 h
                  </span>
                  On time. Reply within 4 working hours.
                </li>
                <li>
                  <span className="rclock late">
                    <HourglassMediumIcon size={16} weight="duotone" aria-hidden />
                    Waiting 6 h
                  </span>
                  Late. Reply today.
                </li>
                <li>
                  <span className="rclock overdue">
                    <WarningCircleIcon size={16} weight="fill" aria-hidden />
                    Waiting 30 h
                  </span>
                  Over a working day. Reply now.
                </li>
                <li>
                  <span className="rclock replied">
                    <CheckCircleIcon size={16} weight="duotone" aria-hidden />
                    Replied in 2 h
                  </span>
                  Done. The clock stopped.
                </li>
              </ul>
              <p className="small mute" style={{ marginTop: 10 }}>
                Only working hours count: Pakistan Mon–Sat 9 am–6 pm; UAE, Oman, Qatar and Saudi Arabia Mon–Fri 9 am–6 pm local time. The clock
                stops when someone presses “I&apos;ve replied”.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
