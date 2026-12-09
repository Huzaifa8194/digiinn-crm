import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { Flag, HandArrowDown, Trophy, XCircle } from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { getDeal, getDealFormOptions, type DealDetail } from "@/lib/data/deals";
import { canWorkOn } from "@/lib/data/engagements";
import { BallLegend, BallMark, CallMark, Due, LineChip, Over } from "@/components/marks";
import { PageGuide, Term, Visibility } from "@/components/help";
import { FlashFromUrl } from "@/components/feedback";
import { Illo } from "@/components/illustrations";
import { PIPELINES, LOST } from "@/lib/stages";
import { daysFrom, fmtDate, fmtDay, fmtFull, fmtTime, short } from "@/lib/format";
import { DEAL_TYPES, packetChecks, stepMeans, touchLabel, triggerLabel, workingDaysLeft, type Call, type Currency } from "../rules";
import { PacketMeter } from "../form-bits";
import { CallForm, DecideHandover, DeleteDeal, DeleteTouch, EditDealDetails, HandoverForm, NextStepForm, ApproveProposal, ProposalForm, StageForm, TouchForm } from "./deal-forms";
import "../deals.css";

export const metadata = { title: "Deal" };

const n0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const n2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** Toasts for actions that redirect here (keys are fixed; never user text). */
const FLASH = {
  "deal-created": { ok: "Deal created.", next: "Next: log your first contact so the team sees it moving." },
  "lead-converted": {
    ok: "Enquiry turned into a deal.",
    next: "What happens next: the deal starts at its first step. Do the next step you set, and note every call or email on this page.",
  },
};

function clockText(due: Date | null): { text: string; overdue: boolean } {
  if (!due) return { text: "No deadline set", overdue: false };
  const left = workingDaysLeft(due);
  if (left < 0) return { text: `! ${-left} day${left === -1 ? "" : "s"} late`, overdue: true };
  if (left === 0) return { text: "Due today", overdue: false };
  return { text: `${left} working day${left === 1 ? "" : "s"} left`, overdue: false };
}

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  requireCan(user, "pipeline");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await getDeal(id);
  if (!d) notFound();

  const { deal, account } = d;
  const canEdit = can(user.role, "dealEdit");
  const owners = canEdit ? (await getDealFormOptions()).owners : [];
  const canDelete = canEdit && (user.role === "admin" || deal.ownerId === user.id) && deal.handover !== "accepted" && !d.engagement;
  const canDecide = can(user.role, "handoverDecide");
  // Once accepted, the handover form (access, restrictions, who approves testing, scope, promises) is
  // for admins and the project team only. Before that, Delivery must read it to decide.
  const packetVisible =
    deal.handover !== "accepted" || user.role === "admin" || (d.engagement ? (await canWorkOn(user, d.engagement.id)).ok : false);
  const isWon = deal.stage === "Won";
  const isLost = deal.stage === LOST;
  const foreign = deal.currency !== "PKR";
  const steps = PIPELINES[deal.type].map((s) => s.stage);
  const lostFrom = isLost ? (d.events.find((e) => e.toStage === LOST)?.fromStage ?? null) : null;
  const lastVersion = d.proposals[0]?.version ?? 0;

  return (
    <>
      <FlashFromUrl messages={FLASH} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/pipeline">Deals</Link>
        <span aria-hidden>/</span>
        <span aria-current="page">{deal.ref}</span>
      </nav>
      <div className="page-head dd-head">
        <div>
          <h1>{deal.title}</h1>
          <p className="dd-sub">
            <Link href={`/accounts/${account.id}`} className="dd-acct">
              {account.name}
            </Link>
            <span className="mute">
              {[account.city, account.country].filter(Boolean).join(", ")}
              {account.industry ? ` · ${account.industry}` : ""} · deal {deal.ref}
            </span>
          </p>
        </div>
        <div className="actions">
          {isWon && deal.handover === "pending" && (
            <span className="tag won" title="The client said yes; Delivery hasn't taken it over yet">
              Won · waiting for handover
            </span>
          )}
          {isWon && deal.handover === "accepted" && (
            <span className="tag won" title="Delivery accepted the handover and the project is running">
              Won · handed over
            </span>
          )}
          {isWon && deal.handover === "rejected" && (
            <span className="tag stalled" title="Delivery sent the handover form back with a reason">
              Handover sent back
            </span>
          )}
          {isLost && <span className="tag lost">Lost</span>}
          {d.stalled !== null && (
            <span className="tag stalled" title="No reply to the last two contacts, or the next step is more than 3 days late">
              Stalled {d.stalled} days
            </span>
          )}
        </div>
      </div>

      <PageGuide
        id="deal"
        title="What is a deal page?"
        art={<Illo name="handshake" size={150} />}
        lead={
          <>
            Everything about one piece of work we&apos;re trying to sell to {account.name}: where it is, what has happened, and what has to happen
            next. Anyone in the team can open it and pick it up.
          </>
        }
        points={[
          "The steps at the top show how far it has got. Move it forward as things happen.",
          "Log every email, call or meeting under Recent contact, so nobody has to ask.",
          "Always keep one next step with a date. It shows on the owner's to-do list.",
          "When it's won, fill in the handover form so the Delivery team can start the work.",
        ]}
      />

      <WhereIsThisDeal d={d} steps={steps} lostFrom={lostFrom} />

      <div className="furniture dd-furniture">
        <div>
          <span className="label">
            <Term k="owner" />
          </span>
          <b>{d.ownerName ?? "Nobody yet"}</b>
        </div>
        <div>
          <span className="label">Expected to sign</span>
          <b>{deal.expectedClose ? fmtFull(deal.expectedClose) : "Not set"}</b>
        </div>
        <div>
          <span className="label">
            <Term k="nextStep" />
          </span>
          <b title={deal.nextStep || undefined}>{deal.nextStep || "None set"}</b>
          {deal.nextStep && <Due date={deal.nextStepDue} />}
        </div>
      </div>

      <div className="grid-2 dd-grid">
        <div className="stack">
          {d.stalled !== null && (
            <p className="msg warn">
              This deal has gone quiet for {d.stalled} days: the last two contacts got no reply, or the next step is more than 3 days late. Log a
              contact or set a new next step to get it moving.
            </p>
          )}

          {isWon && <HandoverSection d={d} canEdit={canEdit} canDecide={canDecide} packetVisible={packetVisible} />}

          {canEdit ? (
            <section className="panel" aria-labelledby="dd-move">
              <h2 className="panel-h light" id="dd-move">
                Update this deal
              </h2>
              <div className="panel-b dd-move">
                {deal.handover === "accepted" ? (
                  <p className="msg info">Delivery accepted this win, so its step is locked. The project page carries it from here.</p>
                ) : (
                  <StageForm dealId={deal.id} stages={steps} current={deal.stage} handover={deal.handover} />
                )}
                <CallForm dealId={deal.id} call={deal.call as Call} />
                <NextStepForm dealId={deal.id} nextStep={deal.nextStep} due={deal.nextStepDue} />
              </div>
            </section>
          ) : (
            <p className="msg info">You can read this deal. Only sales and admins can change it.</p>
          )}

          <section className="panel" aria-labelledby="dd-details">
            <h2 className="panel-h light" id="dd-details">
              About this deal
            </h2>
            <dl className="dl">
              <dt>Kind of deal</dt>
              <dd>
                {DEAL_TYPES.find((t) => t.value === deal.type)?.label}
                <span className="dd-note">{DEAL_TYPES.find((t) => t.value === deal.type)?.plain}</span>
              </dd>
              <dt>Service</dt>
              <dd>
                <LineChip line={deal.line} product={deal.product} />
              </dd>
              <dt>
                <Term k="stage" />
              </dt>
              <dd>
                {deal.stage}
                {isLost && deal.lostReason && <span className="dd-note">Lost because: {deal.lostReason}</span>}
              </dd>
              <dt>
                <Term k="call" />
              </dt>
              <dd>
                <CallMark call={deal.call} />
              </dd>
              <dt>Value</dt>
              <dd>
                <b className="num dd-value">
                  {deal.currency} {n0.format(Number(deal.value))}
                </b>
                {foreign && (
                  <span className="dd-note">
                    ≈ PKR {short(d.pkr)} at {n2.format(Number(deal.fxRate))} PKR per {deal.currency} (rate locked when the price was set)
                  </span>
                )}
              </dd>
              <dt>Why they&apos;re buying</dt>
              <dd>
                {deal.triggerKind || deal.triggerFramework ? (
                  <>
                    {triggerLabel(deal.triggerKind)}
                    {deal.triggerFramework ? ` · ${deal.triggerFramework}` : ""}
                    {deal.triggerDeadline && (
                      <span className="dd-note">
                        Their deadline: {fmtFull(deal.triggerDeadline)} · <Due date={deal.triggerDeadline} />
                      </span>
                    )}
                  </>
                ) : (
                  <span className="mute">Not known yet</span>
                )}
              </dd>
              <dt>Who holds the budget</dt>
              <dd>{deal.budgetHolder || <span className="mute">Not known yet</span>}</dd>
              <dt>How they buy</dt>
              <dd>{deal.procurementRoute || <span className="mute">Not known yet</span>}</dd>
              <dt>Size of the work</dt>
              <dd>{deal.effortDays ? `${Number(deal.effortDays)} days of work` : <span className="mute">Not sized yet</span>}</dd>
              <dt>Found by / won by</dt>
              <dd>
                {d.sourcedName ?? "—"} <span className="mute">found it</span>
                {d.closedName && (
                  <>
                    {" · "}
                    {d.closedName} <span className="mute">won it</span>
                  </>
                )}
              </dd>
              {d.partnerName && (
                <>
                  <dt>Partner</dt>
                  <dd>{d.partnerName} (registered this deal with us)</dd>
                </>
              )}
              {deal.type === "tender" && (
                <>
                  <dt>Tender</dt>
                  <dd>
                    {deal.tenderNumber || <span className="mute">No tender number</span>}
                    <span className="dd-note">
                      Pre-bid meeting {fmtDate(deal.tenderPrebid)} · Submit by {fmtDate(deal.tenderSubmission)} · Bid security back by{" "}
                      {fmtDate(deal.tenderBondReturn)}
                    </span>
                  </dd>
                </>
              )}
              {deal.pocCriteria && deal.pocCriteria.length > 0 && (
                <>
                  <dt>Trial (proof of concept)</dt>
                  <dd>
                    <PocBlock criteria={deal.pocCriteria} ends={deal.pocEnds} />
                  </dd>
                </>
              )}
              <dt>Opened</dt>
              <dd>
                {fmtFull(deal.createdAt)} <span className="mute">· last changed {fmtTime(deal.updatedAt)}</span>
              </dd>
            </dl>
            {canEdit && (
              <div className="panel-b dd-fix">
                <EditDealDetails
                  owners={owners}
                  deal={{
                    id: deal.id,
                    ref: deal.ref,
                    title: deal.title,
                    value: String(deal.value),
                    currency: deal.currency as Currency,
                    fxRate: String(deal.fxRate),
                    expectedClose: deal.expectedClose,
                    ownerId: deal.ownerId,
                    budgetHolder: deal.budgetHolder,
                    procurementRoute: deal.procurementRoute,
                    effortDays: deal.effortDays,
                    triggerFramework: deal.triggerFramework,
                    triggerDeadline: deal.triggerDeadline,
                    tenderNumber: deal.tenderNumber,
                    isTender: deal.type === "tender",
                  }}
                />
                {canDelete && <DeleteDeal dealId={deal.id} dealRef={deal.ref} title={deal.title} />}
              </div>
            )}
          </section>
        </div>

        <aside className="side-col" aria-label="Contact, proposals and history">
          <section className="panel" aria-labelledby="dd-over">
            <h2 className="panel-h" id="dd-over">
              Recent contact <span className="aside">last 6, newest on the right</span>
            </h2>
            <div className="panel-b stack">
              <div className="dd-over-big">
                <Over balls={d.balls} />
              </div>
              <BallLegend />
              {canEdit && !isLost && (
                <>
                  <h3 className="dd-sub-h">Log a contact</h3>
                  <TouchForm dealId={deal.id} />
                </>
              )}
            </div>
          </section>

          <section className="panel" aria-labelledby="dd-touches">
            <h2 className="panel-h light" id="dd-touches">
              Contact history <span className="count">{d.touches.length}</span>
            </h2>
            {d.touches.length ? (
              <ol className="timeline dd-timeline">
                {d.touches.map((t) => (
                  <li key={t.id}>
                    {t.ball ? <BallMark ball={t.ball} /> : <i className="ball empty" aria-hidden />}
                    <div>
                      <b>{touchLabel(t.kind)}</b>
                      {t.note && <p>{t.note}</p>}
                      {t.userName && <small>{t.userName}</small>}
                    </div>
                    <time dateTime={t.at.toISOString()}>{fmtDate(t.at)}</time>
                    {canEdit && t.kind !== "stage" && (user.role === "admin" || t.userId === user.id) && <DeleteTouch touchId={t.id} label={touchLabel(t.kind)} />}
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty-state">
                <Illo name="empty" size={110} />
                <b>No contact logged yet</b>
                <p>{canEdit ? "Log the first email, call or meeting above. It becomes the first ball under Recent contact." : "When sales logs an email, call or meeting, it shows here."}</p>
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="dd-props">
            <h2 className="panel-h light" id="dd-props">
              Proposals (prices sent) <span className="count">{d.proposals.length}</span>
            </h2>
            {d.proposals.length ? (
              <ul className="dd-props">
                {d.proposals.map((p) => {
                  const overLimit = Number(p.discountPct) > 15;
                  return (
                    <li key={p.id} className={p.status === "superseded" ? "old" : undefined}>
                      <div className="dd-prop-top">
                        <b className="num">Version {p.version}</b>
                        <span className="num dd-prop-total">
                          {p.currency} {short(Number(p.total))}
                        </span>
                        <ProposalStatus status={p.status} pendingApproval={p.status === "draft" && overLimit && !p.approvedById} />
                      </div>
                      <small>
                        {p.lines.length} line{p.lines.length === 1 ? "" : "s"}
                        {Number(p.discountPct) > 0 ? ` · ${Number(p.discountPct)}% off` : ""}
                        {p.currency !== "PKR" ? ` · rate ${n2.format(Number(p.fxRate))}` : ""}
                        {p.validUntil ? ` · valid until ${fmtDate(p.validUntil)}` : ""}
                        {p.approverName ? ` · approved by ${p.approverName}` : ""}
                      </small>
                      <details>
                        <summary>What&apos;s in it</summary>
                        <table className="dd-prop-lines">
                          <tbody>
                            {p.lines.map((l, i) => (
                              <tr key={i}>
                                <td>{l.item}</td>
                                <td className="r mute">{l.days ? `${l.days} days` : ""}</td>
                                <td className="r num">{short(l.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                      {p.status === "draft" && overLimit && !p.approvedById && user.role === "admin" && (
                        <ApproveProposal proposalId={p.id} version={p.version} discount={Number(p.discountPct)} total={Number(p.total)} currency={p.currency} />
                      )}
                      {p.status === "draft" && overLimit && !p.approvedById && user.role !== "admin" && (
                        <span className="small mute">Waiting for an admin to approve the discount.</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty-state">
                <Illo name="report" size={100} />
                <b>No price sent yet</b>
                <p>
                  {canEdit && d.open
                    ? "When you send the client a price, record it below. The total becomes the deal's value."
                    : "Proposals appear here once sales records one."}
                </p>
              </div>
            )}
            {canEdit && d.open && (
              <ProposalForm
                dealId={deal.id}
                currency={deal.currency as Currency}
                fxRate={Number(deal.fxRate)}
                nextVersion={lastVersion + 1}
                isAdmin={user.role === "admin"}
              />
            )}
          </section>

          <section className="panel" aria-labelledby="dd-history">
            <h2 className="panel-h light" id="dd-history">
              Step history
            </h2>
            {d.events.length ? (
              <ol className="dd-history">
                {d.events.map((e) => (
                  <li key={e.id}>
                    <span>
                      {e.fromStage ? (
                        <>
                          <span className="mute">{e.fromStage}</span>
                          <ArrowRight strokeWidth={1.75} aria-hidden />
                          <span className="sr-only">to</span>
                        </>
                      ) : (
                        <span className="mute">Opened at </span>
                      )}
                      <b>{e.toStage}</b>
                    </span>
                    <small>
                      {fmtDate(e.at)}
                      {e.byName ? ` · ${e.byName}` : ""}
                    </small>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty-state">
                <Illo name="journey" size={100} />
                <b>No step changes yet</b>
                <p>Each time the deal moves to a new step, it&apos;s recorded here with who moved it.</p>
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

/** "Where is this deal": the type's steps as a stepper, plus one plain sentence on where it is and what's next. */
function WhereIsThisDeal({ d, steps, lostFrom }: { d: DealDetail; steps: string[]; lostFrom: string | null }) {
  const { deal } = d;
  const isLost = deal.stage === LOST;
  const isWon = deal.stage === "Won";
  const at = isLost ? (lostFrom ? steps.indexOf(lostFrom) : -1) : steps.indexOf(deal.stage);
  const late = deal.nextStepDue ? (daysFrom(deal.nextStepDue) ?? 0) < 0 : false;
  const submitted = !!d.packet?.submittedAt;

  let Icon = Flag;
  let tone = "";
  let line1: React.ReactNode;
  let line2: React.ReactNode = null;
  if (isLost) {
    Icon = XCircle;
    tone = "lost";
    line1 = (
      <>
        This deal was lost{lostFrom ? ` at step ${at + 1} of ${steps.length}: ${lostFrom}` : ""}.
      </>
    );
    line2 = <>It no longer counts toward the sales goal. To reopen it, move it back to any step.</>;
  } else if (isWon) {
    Icon = deal.handover === "accepted" ? Trophy : HandArrowDown;
    tone = "won";
    line1 = <>This deal is won: step {steps.length} of {steps.length}.</>;
    line2 =
      deal.handover === "accepted" ? (
        <>
          Delivery has taken over.{" "}
          {d.engagement && (
            <Link href={`/engagements/${d.engagement.id}`} className="dd-msg-link">
              Open the project {d.engagement.ref}
            </Link>
          )}
        </>
      ) : deal.handover === "rejected" ? (
        <>Next: Delivery sent the handover form back. Fix what they asked for below and send it again.</>
      ) : submitted ? (
        <>Next: Delivery accepts the handover form or sends it back by {fmtDay(deal.handoverDue)}.</>
      ) : (
        <>Next: fill in the handover form below so Delivery can start.</>
      );
  } else {
    line1 = (
      <>
        This deal is at step {at + 1} of {steps.length}: <b>{deal.stage}</b>. <span className="mute">{stepMeans(deal.stage)}</span>
      </>
    );
    line2 = deal.nextStep ? (
      <>
        Next: <b>{deal.nextStep}</b> by <span className={late ? "dd-late-text" : undefined}>{late ? `! ${fmtDay(deal.nextStepDue)} (late)` : fmtDay(deal.nextStepDue)}</span>
        {d.ownerName ? ` (${d.ownerName})` : ""}.
      </>
    ) : (
      <span className="dd-late-text">! No next step yet. Add one below so someone owns what happens next.</span>
    );
  }

  return (
    <section className={`dd-where ${tone}`} aria-label="Where this deal is">
      <ol className="dd-steps">
        {steps.map((s, i) => {
          const done = isWon ? true : i < at;
          const now = !isWon && i === at;
          const cls = done ? "done" : now ? (isLost ? "now lost" : "now") : "";
          return (
            <li key={s} className={cls || undefined} aria-current={now ? "step" : undefined}>
              <span className="dd-step-dot" aria-hidden>
                {done ? <Check strokeWidth={3} /> : now && isLost ? <X strokeWidth={3} /> : i + 1}
              </span>
              <span className="dd-step-name">
                {s}
                <span className="sr-only">{done ? " (done)" : now ? (isLost ? " (lost here)" : " (now)") : ""}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="dd-where-text">
        <span className="dd-where-icon" aria-hidden>
          <Icon size={26} weight="duotone" />
        </span>
        <p>
          {line1}
          {line2 && (
            <>
              <br />
              {line2}
            </>
          )}
        </p>
      </div>
    </section>
  );
}

function ProposalStatus({ status, pendingApproval }: { status: string; pendingApproval: boolean }) {
  if (pendingApproval)
    return (
      <span className="tag warn" title="The discount is above 15%, so an admin must approve it first">
        Waiting for approval
      </span>
    );
  if (status === "accepted")
    return (
      <span className="tag won" title="The client signed this version">
        Signed
      </span>
    );
  if (status === "sent")
    return (
      <span className="tag ok" title="This is the live price the client has">
        Live price
      </span>
    );
  if (status === "superseded")
    return (
      <span className="tag lost" title="A newer version replaced this one">
        Replaced
      </span>
    );
  return <span className="tag neutral">Draft</span>;
}

function PocBlock({ criteria, ends }: { criteria: { text: string; met: boolean }[]; ends: string | null }) {
  const met = criteria.filter((c) => c.met).length;
  const left = daysFrom(ends);
  return (
    <div className="dd-poc">
      <p className="dd-poc-head">
        <b className="num">
          {met}/{criteria.length}
        </b>{" "}
        success points met
        {ends && (
          <span className={left !== null && left < 0 ? "due overdue" : "due"}>
            {" · "}
            {left === null ? "" : left < 0 ? `! Trial ended ${-left} days ago` : left === 0 ? "Trial ends today" : `${left} days left (ends ${fmtDate(ends)})`}
          </span>
        )}
      </p>
      <ul className="gate">
        {criteria.map((c, i) => (
          <li key={i} className={c.met ? "done" : undefined}>
            <span className="mark" aria-hidden>
              {c.met ? <Check strokeWidth={2.5} /> : <X strokeWidth={2.5} />}
            </span>
            <span>
              {c.text}
              <span className="sr-only">{c.met ? ": met" : ": not met yet"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Read-only view of the handover form, in the same three groups as the form. */
const PACKET_GROUPS: { title: string; rows: [keyof NonNullable<DealDetail["packet"]>["data"], string][] }[] = [
  {
    title: "What we sold",
    rows: [
      ["scopeSummary", "What we're doing"],
      ["exclusions", "Must not touch"],
      ["complianceDriver", "Rule or standard"],
      ["retestsIncluded", "Free re-checks"],
      ["reportFormat", "Report style"],
      ["readout", "Report walk-through"],
    ],
  },
  {
    title: "When and who",
    rows: [
      ["sowRef", "Contract or PO number"],
      ["paymentTerms", "How they pay"],
      ["contractedStart", "Agreed start"],
      ["hardDeadline", "Must finish by"],
      ["deadlineWhy", "Why that date"],
      ["authSigner", "Approves testing"],
      ["restrictions", "Can't test when"],
      ["access", "Access they'll give"],
    ],
  },
  { title: "Anything promised", rows: [["salesPromises", "Extra promises"]] },
];

function HandoverSection({ d, canEdit, canDecide, packetVisible }: { d: DealDetail; canEdit: boolean; canDecide: boolean; packetVisible: boolean }) {
  const { deal, packet } = d;
  // Hidden fields never leave the server: when the viewer may not see the form, render nothing from it.
  const data = packetVisible ? (packet?.data ?? {}) : {};
  const submitted = !!packet?.submittedAt;
  const status = deal.handover;
  const clock = clockText(deal.handoverDue);
  const editable = canEdit && (status === "rejected" || (status === "pending" && !submitted));
  const decidable = canDecide && status === "pending" && submitted;

  const aside =
    status === "accepted"
      ? "Accepted"
      : status === "rejected"
        ? "Sent back to sales"
        : submitted
          ? `With Delivery · ${clock.text}`
          : `Sales to fill in · ${clock.text}`;

  const shown = (k: keyof typeof data): string => {
    const v = data[k];
    if (k === "readout") return v ? "Included" : "Not included";
    if (k === "salesPromises" && !v && data.promisesConfirmed) return "Nothing beyond the contract (confirmed)";
    if (k === "contractedStart" || k === "hardDeadline") return v ? fmtFull(String(v)) : "";
    return v === undefined || v === "" ? "" : String(v);
  };

  return (
    <section className="panel dd-handover" aria-labelledby="dd-handover">
      <h2 className="panel-h" id="dd-handover">
        <Term k="handover">Handover form</Term>{" "}
        <span className={`aside${clock.overdue && status === "pending" ? " dd-late" : ""}`}>{aside}</span>
      </h2>
      <div className="panel-b stack">
        <div className="dd-why">
          <Illo name="handover" size={110} />
          <div>
            <p>
              <b>Why this form?</b> The Delivery team wasn&apos;t in the sales meetings. This form tells them exactly what we sold, when it starts,
              who approves the testing, and anything we promised, so the client gets what they paid for.
            </p>
            <p className="dd-why-steps">
              Sales fills it in and sends it <span aria-hidden>→</span> Delivery has 3 working days to accept it <span aria-hidden>→</span> the
              project opens.
            </p>
            <Visibility>
              {status === "accepted" ? "Admins and the project team can see this form" : "Sales, Delivery and admins can see this form"}
            </Visibility>
          </div>
        </div>

        {status === "accepted" && (
          <p className="msg ok">
            <span>
              Accepted by {packet?.decidedName ?? "Delivery"} on {fmtFull(packet?.decidedAt)}.
              {d.engagement && (
                <>
                  {" "}
                  <Link href={`/engagements/${d.engagement.id}`} className="dd-msg-link">
                    Open the project {d.engagement.ref}
                  </Link>{" "}
                  (now: {d.engagement.state})
                </>
              )}
            </span>
          </p>
        )}
        {status === "rejected" && (
          <p className="msg error" role="status">
            <span>
              {packet?.decidedName ?? "Delivery"} sent it back on {fmtFull(packet?.decidedAt)} because: <b>{packet?.rejectReason}</b>. Fix that below
              and send it again; Delivery then gets a fresh 3 working days.
            </span>
          </p>
        )}
        {status === "pending" && submitted && (
          <p className={`msg ${clock.overdue ? "error" : "info"}`}>
            Sent by {packet?.submittedName ?? "sales"} on {fmtTime(packet?.submittedAt)}. Delivery accepts it or sends it back by{" "}
            {fmtTime(deal.handoverDue)}: <b>{clock.text}</b>.
          </p>
        )}
        {status === "pending" && !submitted && !editable && (
          <p className="msg info">Sales hasn&apos;t sent the form yet. Delivery&apos;s clock: {clock.text}. You can decide once it arrives.</p>
        )}

        {!packetVisible ? (
          <p className="msg info">The handover form is visible to the project team.</p>
        ) : editable ? (
          <HandoverForm dealId={deal.id} data={data} />
        ) : (
          <>
            <PacketMeter checks={packetChecks(data)} compact />
            {PACKET_GROUPS.map((g) => (
              <div key={g.title}>
                <h3 className="dd-sub-h">{g.title}</h3>
                <dl className="dl dd-packet">
                  {g.rows.map(([k, label]) => (
                    <PacketRow key={k} label={label} value={shown(k)} />
                  ))}
                </dl>
              </div>
            ))}
          </>
        )}

        {decidable && <DecideHandover dealId={deal.id} client={d.account.name} />}
        {canDecide && status === "pending" && !submitted && (
          <p className="small mute">The Accept button appears here once sales sends the form.</p>
        )}
      </div>
    </section>
  );
}

function PacketRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value ? <span className="dd-pre">{value}</span> : <span className="mute">Not filled in</span>}</dd>
    </>
  );
}
