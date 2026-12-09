import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRightIcon,
  ChatCircleTextIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  EnvelopeSimpleOpenIcon,
  HandshakeIcon,
  IdentificationCardIcon,
  ProhibitIcon,
  UserCircleIcon,
} from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { KIND_LABEL, PARTNER_TYPE_LABEL, STATUS_HINT, STATUS_LABEL, getLead, leadActivity, sellers, type LeadStatus } from "@/lib/data/leads";
import {
  assignLeadAction,
  closeLeadAction,
  qualifyLeadAction,
  reopenLeadAction,
  spamLeadAction,
  touchLeadAction,
} from "@/lib/actions/leads";
import { ago, fmtTime } from "@/lib/format";
import { PageGuide, Term, Visibility } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { regionFor } from "../_ui/clock";
import { LiveClock } from "../_ui/live-clock";
import { ActionForm } from "../_ui/form-kit";
import { Avatar, KindIcon } from "../_ui/visual";
import "../_ui/kit.css";
import "../leads.css";

export const metadata = { title: "Enquiry" };

const STATUS_TAG: Record<LeadStatus, string> = {
  new: "warn",
  contacted: "neutral",
  qualified: "ok",
  converted: "won",
  closed: "lost",
  spam: "lost",
};

/** The usual path of an enquiry, shown as a small stepper. */
const PATH: { s: LeadStatus; label: string }[] = [
  { s: "new", label: "Arrived" },
  { s: "contacted", label: "We replied" },
  { s: "qualified", label: "Good fit" },
  { s: "converted", label: "Became a deal" },
];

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
  const firstName = lead.name ? lead.name.split(/\s+/)[0] : "the sender";
  const title = lead.company || who;
  const tel = lead.phone.replace(/[^0-9+]/g, "");
  const pathIdx = PATH.findIndex((p) => p.s === lead.status);

  const details: [string, ReactNode][] = [
    ["Name", lead.name || <span className="mute">Not given</span>],
    ["Email", <a key="e" className="link" href={`mailto:${lead.email}`}>{lead.email}</a>],
    ["Phone", lead.phone ? <a key="p" className="link" href={`tel:${tel}`}>{lead.phone}</a> : <span className="mute">Not given</span>],
    ["Company", lead.company || <span className="mute">Not given</span>],
    ["Company website", lead.website ? <span>{lead.website}</span> : <span className="mute">Not given</span>],
    ["Country", lead.country || <span className="mute">Not given</span>],
    ...(lead.kind === "partner"
      ? ([["Kind of partner", PARTNER_TYPE_LABEL[lead.partnerType] ?? (lead.partnerType || "Not stated")]] as [string, ReactNode][])
      : []),
    ["Service they asked about", lead.interest || <span className="mute">Not stated</span>],
    ["Product(s)", lead.product || <span className="mute">None</span>],
    ["Sent from page", lead.sourcePage || <span className="mute">Unknown</span>],
  ];

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/leads">New enquiries</Link>
        <span aria-hidden>/</span>
        <span>{title}</span>
      </nav>
      <div className="page-head">
        <h1>{title}</h1>
        <p className="sub row" style={{ gap: 10 }}>
          <KindIcon kind={lead.kind} size={24} />
          <span>{KIND_LABEL[lead.kind]}</span>
          <span className={`tag ${STATUS_TAG[lead.status]}`} title={STATUS_HINT[lead.status]}>
            {STATUS_LABEL[lead.status]}
          </span>
          <span>
            arrived {fmtTime(lead.receivedAt)} ({ago(lead.receivedAt, now)})
          </span>
        </p>
        <div className="actions">
          {lead.deal && (
            <Link className="btn dark" href={`/deals/${lead.deal.id}`}>
              Open the deal {lead.deal.ref}
              <ArrowRightIcon aria-hidden />
            </Link>
          )}
        </div>
      </div>

      <PageGuide
        id="lead-detail"
        title="One enquiry, from start to finish"
        art={<Illo name="inbox" size={140} />}
        lead={
          <>
            This is one message that came in through our website. Read it, reply to {firstName} by email or phone (outside the CRM), then tell the
            CRM what you did using the big buttons below.
          </>
        }
        points={[
          "“I've replied” stops the reply clock and moves it to Replied.",
          "“Turn into a deal” when there's real work to price.",
          "“Not a fit” or “It's spam” closes it. You can always reopen it.",
        ]}
      />

      <div className="grid-2">
        <div className="stack">
          <section className="clock-card" aria-label="Reply clock">
            <LiveClock
              size="hero"
              receivedAt={lead.receivedAt.toISOString()}
              firstTouchAt={lead.firstTouchAt?.toISOString() ?? null}
              status={lead.status}
              country={lead.country}
              now={now.getTime()}
            />
            <p className="meta">
              Arrived <b>{fmtTime(lead.receivedAt)}</b>
              {lead.firstTouchAt ? (
                <>
                  {" "}
                  · first reply <b>{fmtTime(lead.firstTouchAt)}</b>
                </>
              ) : open ? (
                " · nobody has replied yet"
              ) : null}
              <br />
              Counting working hours: {region.label}
            </p>
          </section>

          <section className="panel do-panel" aria-labelledby="do-h">
            <h2 className="panel-h" id="do-h">
              What should I do?
            </h2>

            {open && (
              <div className="do-grid">
                <div className="do-tile">
                  <span className="do-ico reply" aria-hidden>
                    <ChatCircleTextIcon size={26} weight="duotone" />
                  </span>
                  <h3>{lead.firstTouchAt ? "Log another reply" : "I've replied"}</h3>
                  <p>
                    {lead.firstTouchAt
                      ? "Called or wrote to them again? Note it so everyone sees the conversation."
                      : `First reply to ${firstName} by email or phone, then tell the CRM how you did it.`}
                  </p>
                  <ActionForm
                    action={touchLeadAction}
                    submit={
                      <>
                        <CheckIcon aria-hidden />
                        {lead.firstTouchAt ? "Save this reply" : "I've replied"}
                      </>
                    }
                    pending="Saving…"
                    tone={lead.firstTouchAt ? "" : "dark"}
                    className="panel-form"
                    resetOnOk
                    inline
                    hint={lead.firstTouchAt ? undefined : "The reply clock stops and the enquiry moves to “Replied”."}
                  >
                    <input type="hidden" name="id" value={lead.id} />
                    <fieldset className="pick-row">
                      <legend className="label">How did you reply?</legend>
                      {(
                        [
                          ["email", "Email"],
                          ["call", "Phone call"],
                          ["meeting", "Meeting"],
                        ] as const
                      ).map(([v, l]) => (
                        <label key={v} className="pick">
                          <input type="radio" name="channel" value={v} defaultChecked={v === "email"} />
                          {l}
                        </label>
                      ))}
                    </fieldset>
                    <label className="field">
                      <span>Note (optional)</span>
                      <textarea className="textarea" name="note" maxLength={1000} rows={2} placeholder="Sent the AppSiege one-pager; call booked for Thursday" />
                    </label>
                  </ActionForm>
                </div>

                <div className="do-tile">
                  <span className="do-ico deal" aria-hidden>
                    <HandshakeIcon size={26} weight="duotone" />
                  </span>
                  <h3>Turn into a deal</h3>
                  <p>
                    There&apos;s real work we can price. Creates the client, the person and the <Term k="deal">deal</Term> in one go.
                  </p>
                  <Link className="btn primary lg block" href={`/leads/${lead.id}/convert`}>
                    Turn into a deal
                    <ArrowRightIcon aria-hidden />
                  </Link>
                  <p className="next-hint">Opens a short 4-step form. Nothing is created until you confirm.</p>
                  {(lead.status === "new" || lead.status === "contacted") && (
                    <div className="do-sub">
                      <span className="small mute">Promising, but not ready to price yet?</span>
                      <ActionForm
                        action={qualifyLeadAction}
                        submit="Mark as a good fit"
                        pending="Saving…"
                        tone="sm"
                        inline
                        hint="Counts as a reply, so the clock stops too."
                      >
                        <input type="hidden" name="id" value={lead.id} />
                      </ActionForm>
                    </div>
                  )}
                </div>

                <div className="do-tile">
                  <span className="do-ico nofit" aria-hidden>
                    <ProhibitIcon size={26} weight="duotone" />
                  </span>
                  <h3>Not for us</h3>
                  <p>Something we don&apos;t do, no budget, or junk. Closing keeps it on record; nothing is deleted.</p>
                  <details className="do-more">
                    <summary className="btn danger block">Not a fit…</summary>
                    <ActionForm
                      action={closeLeadAction}
                      submit="Close as not a fit"
                      pending="Closing…"
                      tone="danger"
                      className="panel-form"
                      inline
                      confirm={{
                        title: "Close this enquiry as not a fit?",
                        body: (
                          <>
                            <p>It moves to the “Not a fit” tab with your reason, and the reply clock stops.</p>
                            <ul>
                              <li>{firstName} is not told; the CRM never emails them.</li>
                              <li>You or anyone in sales can reopen it later.</li>
                            </ul>
                          </>
                        ),
                        confirmLabel: "Yes, close it",
                      }}
                    >
                      <input type="hidden" name="id" value={lead.id} />
                      <label className="field">
                        <span>Why isn&apos;t it a fit? (required)</span>
                        <textarea className="textarea" name="reason" maxLength={300} rows={2} placeholder="Student project, no budget" />
                      </label>
                    </ActionForm>
                  </details>
                  <ActionForm
                    action={spamLeadAction}
                    submit="It's spam"
                    pending="Marking…"
                    tone="ghost sm"
                    inline
                    confirm={{
                      title: "Mark this enquiry as spam?",
                      body: (
                        <>
                          <p>Use this for junk, bots or adverts. It moves to the Spam tab and stops counting on the reply clock.</p>
                          <p>Nothing is deleted, and you can reopen it from the Spam tab if it was a real person.</p>
                        </>
                      ),
                      confirmLabel: "Yes, it's spam",
                    }}
                  >
                    <input type="hidden" name="id" value={lead.id} />
                  </ActionForm>
                </div>
              </div>
            )}

            {lead.status === "converted" && (
              <div className="do-done">
                <Illo name="trophy" size={110} />
                <div>
                  <b>This enquiry became a deal.</b>
                  <p>All the work now happens on the deal page: next steps, calls and the proposal.</p>
                  {lead.deal && (
                    <Link className="btn primary" href={`/deals/${lead.deal.id}`}>
                      Open {lead.deal.ref} · {lead.deal.title}
                      <ArrowRightIcon aria-hidden />
                    </Link>
                  )}
                </div>
              </div>
            )}

            {(lead.status === "closed" || lead.status === "spam") && (
              <div className="do-done">
                <Illo name="empty" size={110} />
                <div>
                  <b>{lead.status === "spam" ? "Marked as spam." : "Closed as not a fit."}</b>
                  <p>
                    Changed your mind? Reopening moves it back to “{lead.firstTouchAt ? STATUS_LABEL.contacted : STATUS_LABEL.new}”
                    {lead.firstTouchAt ? "." : ", and the reply clock counts from when it first arrived."}
                  </p>
                  <div className="row">
                    <ActionForm action={reopenLeadAction} submit="Reopen this enquiry" pending="Reopening…" tone="primary" inline>
                      <input type="hidden" name="id" value={lead.id} />
                    </ActionForm>
                    {lead.status === "closed" && (
                      <ActionForm
                        action={spamLeadAction}
                        submit="It's spam, actually"
                        pending="Marking…"
                        tone="ghost"
                        inline
                        confirm={{
                          title: "Mark this enquiry as spam instead?",
                          body: <p>It moves from “Not a fit” to the Spam tab. You can still reopen it later.</p>,
                          confirmLabel: "Yes, it's spam",
                        }}
                      >
                        <input type="hidden" name="id" value={lead.id} />
                      </ActionForm>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="letter" aria-labelledby="msg-h">
            <header className="letter-h">
              <EnvelopeSimpleOpenIcon size={30} weight="duotone" aria-hidden />
              <div>
                <h2 id="msg-h">Their message</h2>
                <p>
                  From <b>{who}</b>
                  {lead.company ? ` at ${lead.company}` : ""} · {fmtTime(lead.receivedAt)}
                </p>
              </div>
            </header>
            {lead.message ? <p className="pre letter-body">{lead.message}</p> : <p className="letter-body empty-msg">They didn&apos;t write a message, only filled in the form fields below.</p>}
            {lead.name && <p className="letter-sign">— {lead.name}</p>}
          </section>

          <section className="panel" aria-labelledby="det-h">
            <h2 className="panel-h light" id="det-h">
              <IdentificationCardIcon size={18} weight="duotone" aria-hidden />
              Who sent it
              <span className="aside">
                <Visibility>Only sales and admins can see enquiries</Visibility>
              </span>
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
              <ClockCounterClockwiseIcon size={18} weight="duotone" aria-hidden />
              History<span className="aside">{activity.length ? `${activity.length} entries, newest first` : ""}</span>
            </h2>
            {activity.length === 0 ? (
              <div className="empty-state">
                <Illo name="empty" size={100} />
                <b>Nothing has happened yet</b>
                <p>Reply to {firstName}, then press “I&apos;ve replied” above. Every reply and change shows up here.</p>
              </div>
            ) : (
              <ol className="timeline lead-tl panel-b">
                {activity.map((a, i) => (
                  <li key={i}>
                    <time dateTime={a.at.toISOString()}>{fmtTime(a.at)}</time>
                    <div>
                      <b>
                        {a.kind === "status" ? "Status changed: " : ""}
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
          <section className="panel" aria-labelledby="own-h">
            <h2 className="panel-h" id="own-h">
              <UserCircleIcon size={18} weight="duotone" aria-hidden />
              Who&apos;s looking after it
            </h2>
            <div className="panel-b">
              <div className="owner-line">
                <Avatar name={lead.ownerName} size={40} decorative />
                <div>
                  <b>{lead.ownerName ?? "Nobody yet"}</b>
                  <small>
                    The <Term k="owner">owner</Term> replies and sees it on their Today page.
                  </small>
                </div>
              </div>
              <ActionForm action={assignLeadAction} submit="Save" pending="Saving…" tone="sm" className="panel-form" inline>
                <input type="hidden" name="id" value={lead.id} />
                <label className="field">
                  <span>Change who looks after it</span>
                  <select className="select" name="ownerId" defaultValue={lead.ownerId ?? ""}>
                    <option value="">Nobody yet</option>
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
          </section>

          <section className="panel" aria-labelledby="path-h">
            <h2 className="panel-h light" id="path-h">
              Where this enquiry is
            </h2>
            <ol className="vpath">
              {PATH.map((p, i) => {
                const state = pathIdx === -1 ? "" : i < pathIdx ? "done" : i === pathIdx ? "now" : "";
                return (
                  <li key={p.s} className={state} aria-current={state === "now" ? "step" : undefined}>
                    <i aria-hidden>{state === "done" ? <CheckIcon size={12} weight="bold" /> : i + 1}</i>
                    <span>
                      {p.label}
                      {state === "now" && <small>It&apos;s here now</small>}
                    </span>
                  </li>
                );
              })}
            </ol>
            {pathIdx === -1 && (
              <p className="panel-b small mute">
                Off the usual path: it was {lead.status === "spam" ? "marked as spam" : "closed as not a fit"}. {STATUS_HINT[lead.status]}
              </p>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
