import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { KIND_LABEL, PARTNER_TYPE_LABEL, STATUS_LABEL, getLead, leadActivity, sellers, type LeadStatus } from "@/lib/data/leads";
import {
  assignLeadAction,
  closeLeadAction,
  qualifyLeadAction,
  reopenLeadAction,
  spamLeadAction,
  touchLeadAction,
} from "@/lib/actions/leads";
import { ago, fmtTime } from "@/lib/format";
import { regionFor } from "../_ui/clock";
import { LiveClock } from "../_ui/live-clock";
import { ActionForm, SheetForm } from "../_ui/form-kit";
import "../_ui/kit.css";
import "../leads.css";

export const metadata = { title: "Lead" };

const STATUS_TAG: Record<LeadStatus, string> = {
  new: "warn",
  contacted: "neutral",
  qualified: "ok",
  converted: "won",
  closed: "lost",
  spam: "lost",
};

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  requireCan(user, "leads");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const lead = await getLead(id);
  if (!lead) notFound();
  const [activity, people] = await Promise.all([leadActivity(id), sellers()]);
  const now = new Date();
  const region = regionFor(lead.country);
  const open = lead.status === "new" || lead.status === "contacted" || lead.status === "qualified";
  const who = lead.name || lead.email;
  const tel = lead.phone.replace(/[^0-9+]/g, "");

  const details: [string, ReactNode][] = [
    ["Email", <a key="e" className="link" href={`mailto:${lead.email}`}>{lead.email}</a>],
    ["Phone", lead.phone ? <a key="p" className="link" href={`tel:${tel}`}>{lead.phone}</a> : <span className="mute">Not given</span>],
    ["Company", lead.company || <span className="mute">Not given</span>],
    ["Company website", lead.website ? <span>{lead.website}</span> : <span className="mute">Not given</span>],
    ["Country", lead.country ? `${lead.country}` : <span className="mute">Not given</span>],
    ...(lead.kind === "partner"
      ? ([["Partner type", PARTNER_TYPE_LABEL[lead.partnerType] ?? (lead.partnerType || "Not stated")]] as [string, ReactNode][])
      : []),
    ["Service / topic", lead.interest || <span className="mute">Not stated</span>],
    ["Product(s)", lead.product || <span className="mute">None</span>],
    ["Source page", lead.sourcePage || <span className="mute">Unknown</span>],
    ["Owner", lead.ownerName ?? <span className="tag neutral">Unassigned</span>],
  ];

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/leads">Lead inbox</Link>
        <span aria-hidden>/</span>
        <span>{who}</span>
      </nav>
      <div className="page-head">
        <h1>{who}</h1>
        <p className="sub row" style={{ gap: 10 }}>
          <span className={`kind ${lead.kind}`}>{KIND_LABEL[lead.kind]}</span>
          <span className={`tag ${STATUS_TAG[lead.status]}`}>{STATUS_LABEL[lead.status]}</span>
          <span>
            received {fmtTime(lead.receivedAt)} · {ago(lead.receivedAt, now)}
          </span>
        </p>
        <div className="actions">
          {lead.deal ? (
            <Link className="btn dark" href={`/deals/${lead.deal.id}`}>
              Open deal {lead.deal.ref}
              <ArrowRight aria-hidden strokeWidth={1.75} />
            </Link>
          ) : open ? (
            <Link className="btn primary" href={`/leads/${lead.id}/convert`}>
              Convert to deal
              <ArrowRight aria-hidden strokeWidth={1.75} />
            </Link>
          ) : null}
        </div>
      </div>

      <div className="grid-2">
        <div className="stack">
          <section className="panel" aria-labelledby="clock-h">
            <h2 className="panel-h" id="clock-h">
              Response clock<span className="aside">{region.label.toUpperCase()}</span>
            </h2>
            <div className="lead-clock">
              <LiveClock
                size="lg"
                receivedAt={lead.receivedAt.toISOString()}
                firstTouchAt={lead.firstTouchAt?.toISOString() ?? null}
                status={lead.status}
                country={lead.country}
                now={now.getTime()}
              />
              <p className="meta">
                Received <b>{fmtTime(lead.receivedAt)}</b>
                {lead.firstTouchAt ? (
                  <>
                    {" "}
                    · first reply <b>{fmtTime(lead.firstTouchAt)}</b>
                  </>
                ) : open ? (
                  " · nobody has replied yet"
                ) : null}
              </p>
            </div>
          </section>

          <section className="panel" aria-labelledby="msg-h">
            <h2 className="panel-h light" id="msg-h">
              Message
            </h2>
            <div className="lead-msg">
              {lead.message ? <p className="pre">{lead.message}</p> : <p className="empty-msg">The visitor left no message.</p>}
            </div>
          </section>

          <section className="panel" aria-labelledby="det-h">
            <h2 className="panel-h light" id="det-h">
              What they sent
            </h2>
            <dl className="dl">
              {details.map(([k, v]) => (
                <Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </Fragment>
              ))}
            </dl>
          </section>

          <section className="panel" aria-labelledby="act-h">
            <h2 className="panel-h light" id="act-h">
              Activity<span className="aside">{activity.length ? `${activity.length} entries` : ""}</span>
            </h2>
            {activity.length === 0 ? (
              <div className="empty">
                <b>No activity yet</b>
                Reply to {lead.name ? lead.name.split(" ")[0] : "the visitor"}, then log it with “Mark contacted” so the clock stops.
              </div>
            ) : (
              <ol className="timeline lead-tl panel-b">
                {activity.map((a, i) => (
                  <li key={i}>
                    <time dateTime={a.at.toISOString()}>{fmtTime(a.at)}</time>
                    <div>
                      <b>
                        {a.kind === "status" ? "Status · " : ""}
                        {a.title}
                      </b>
                      {a.note && <p>{a.note}</p>}
                      {a.by && <small className="mute small">by {a.by}</small>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="side-col">
          <section className="panel" aria-labelledby="work-h">
            <h2 className="panel-h" id="work-h">
              Work this lead
            </h2>
            {open && (
              <div className="convert-cta">
                <Link className="btn dark block" href={`/leads/${lead.id}/convert`}>
                  Convert to deal
                </Link>
                <p>Creates or matches the account, adds the contact and opens the deal at the first stage of its pipeline.</p>
              </div>
            )}
            {lead.deal && (
              <div className="act-group">
                <span className="label">Converted</span>
                <Link className="link" href={`/deals/${lead.deal.id}`}>
                  {lead.deal.ref} · {lead.deal.title}
                </Link>
              </div>
            )}

            <div className="act-group">
              <span className="label">Owner</span>
              <ActionForm action={assignLeadAction} submit="Save owner" tone="sm" className="panel-form" inline>
                <input type="hidden" name="id" value={lead.id} />
                <label className="field">
                  <span className="sr-only">Owner</span>
                  <select className="select" name="ownerId" defaultValue={lead.ownerId ?? ""}>
                    <option value="">Unassigned</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.id === user.id ? " (you)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </ActionForm>
            </div>

            {open && (
              <div className="act-group">
                <span className="label">{lead.firstTouchAt ? "Log a touch" : "First reply"}</span>
                <ActionForm
                  action={touchLeadAction}
                  submit={lead.firstTouchAt ? "Log touch" : "Mark contacted"}
                  pending="Logging…"
                  tone={lead.firstTouchAt ? "sm" : "dark"}
                  className="panel-form"
                  resetOnOk
                  inline
                >
                  <input type="hidden" name="id" value={lead.id} />
                  <label className="field">
                    <span>How you replied</span>
                    <select className="select" name="channel" defaultValue="email">
                      <option value="email">Email</option>
                      <option value="call">Call</option>
                      <option value="meeting">Meeting</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Note (optional)</span>
                    <textarea className="textarea" name="note" maxLength={1000} rows={2} placeholder="Sent the AppSiege one-pager, call booked Thu" />
                  </label>
                </ActionForm>
              </div>
            )}

            {(lead.status === "new" || lead.status === "contacted") && (
              <div className="act-group">
                <span className="label">Qualify</span>
                <ActionForm action={qualifyLeadAction} submit="Qualify" pending="Qualifying…" tone="sm" className="panel-form" inline>
                  <input type="hidden" name="id" value={lead.id} />
                  <p className="hint-line">Real need, a budget holder or a deadline. Qualifying also counts as a reply.</p>
                </ActionForm>
              </div>
            )}

            {open && (
              <div className="act-group">
                <span className="label">Not for us</span>
                <div className="act-row">
                  <SheetForm
                    trigger="Close (no fit)"
                    title="Close as no fit"
                    intro="The reason stays on the lead and feeds the Leak report. The visitor is not notified."
                    action={closeLeadAction}
                    submit="Close lead"
                    pending="Closing…"
                    tone="danger"
                  >
                    <input type="hidden" name="id" value={lead.id} />
                    <label className="field">
                      <span>Why it&apos;s no fit</span>
                      <textarea className="textarea" name="reason" required minLength={3} maxLength={300} placeholder="Student project, no budget" />
                    </label>
                  </SheetForm>
                  <ActionForm action={spamLeadAction} submit="Mark spam" pending="Marking…" tone="sm danger" inline>
                    <input type="hidden" name="id" value={lead.id} />
                  </ActionForm>
                </div>
              </div>
            )}

            {(lead.status === "closed" || lead.status === "spam") && (
              <div className="act-group">
                <span className="label">{lead.status === "spam" ? "Marked as spam" : "Closed as no fit"}</span>
                <ActionForm action={reopenLeadAction} submit="Reopen lead" pending="Reopening…" tone="sm" className="panel-form" inline>
                  <input type="hidden" name="id" value={lead.id} />
                  <p className="hint-line">Moves it back to {lead.firstTouchAt ? "Contacted" : "New, with the response clock counting from when it arrived"}.</p>
                </ActionForm>
                {lead.status === "closed" && (
                  <ActionForm action={spamLeadAction} submit="Mark spam instead" pending="Marking…" tone="sm ghost" inline>
                    <input type="hidden" name="id" value={lead.id} />
                  </ActionForm>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
