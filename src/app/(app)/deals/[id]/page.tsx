import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { getDeal, type DealDetail } from "@/lib/data/deals";
import { BallLegend, BallMark, CallMark, Due, LineChip, Over } from "@/components/marks";
import { PIPELINES, THREAD, THREAD_LABEL, LOST, dealThread, engThread, type ThreadStage } from "@/lib/stages";
import { daysFrom, fmtDate, fmtFull, fmtTime, short } from "@/lib/format";
import { DEAL_TYPES, packetChecks, touchLabel, triggerLabel, workingDaysLeft, type Call, type Currency } from "../rules";
import { PacketMeter } from "../form-bits";
import { CallForm, DecideHandover, HandoverForm, NextStepForm, ApproveProposal, ProposalForm, StageForm, TouchForm } from "./deal-forms";
import "../deals.css";

export const metadata = { title: "Deal" };

const n0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const n2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

function currentThread(d: DealDetail): ThreadStage {
  if (d.engagement) return engThread(d.engagement.type, d.engagement.state);
  if (d.deal.stage === LOST) {
    const before = d.events.find((e) => e.toStage === LOST)?.fromStage;
    return before ? dealThread(d.deal.type, before) : "signal";
  }
  return dealThread(d.deal.type, d.deal.stage);
}

function clockText(due: Date | null): { text: string; overdue: boolean } {
  if (!due) return { text: "No clock set", overdue: false };
  const left = workingDaysLeft(due);
  if (left < 0) return { text: `! Overdue ${-left} day${left === -1 ? "" : "s"}`, overdue: true };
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
  const canDecide = can(user.role, "handoverDecide");
  const isWon = deal.stage === "Won";
  const isLost = deal.stage === LOST;
  const foreign = deal.currency !== "PKR";
  const thread = currentThread(d);
  const threadIdx = THREAD.indexOf(thread);
  const lastVersion = d.proposals[0]?.version ?? 0;

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/pipeline">Pipeline</Link>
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
              {account.industry ? ` · ${account.industry}` : ""} · {deal.ref}
            </span>
          </p>
        </div>
        <div className="actions">
          {isWon && deal.handover === "pending" && <span className="tag won">Won · handover pending</span>}
          {isWon && deal.handover === "accepted" && <span className="tag won">Won · handed over</span>}
          {isWon && deal.handover === "rejected" && <span className="tag stalled">Handover rejected</span>}
          {isLost && <span className="tag lost">Lost</span>}
          {d.stalled !== null && <span className="tag stalled">Stalled {d.stalled} days</span>}
          {!isWon && !isLost && <span className="tag neutral">{deal.stage}</span>}
        </div>
      </div>

      <ol className="thread dd-thread" aria-label="Where this client is, Signal to Renew">
        {THREAD.map((t, i) => (
          <li key={t} className={i < threadIdx ? "done" : i === threadIdx ? "now" : undefined} aria-current={i === threadIdx ? "step" : undefined}>
            {THREAD_LABEL[t]}
          </li>
        ))}
      </ol>

      <div className="furniture dd-furniture">
        <div>
          <span className="label">Owner</span>
          <b>{d.ownerName ?? "Unowned"}</b>
        </div>
        <div>
          <span className="label">Expected close</span>
          <b>{deal.expectedClose ? fmtFull(deal.expectedClose) : "Not set"}</b>
        </div>
        <div>
          <span className="label">Next step</span>
          <b title={deal.nextStep || undefined}>{deal.nextStep || "None set"}</b>
          {deal.nextStep && <Due date={deal.nextStepDue} />}
        </div>
      </div>

      <div className="grid-2 dd-grid">
        <div className="stack">
          {d.stalled !== null && (
            <p className="msg warn">
              Stalled {d.stalled} days: the last two touches went quiet or the next step is more than 3 days overdue. Log what happens next, or reset the next step.
            </p>
          )}

          {isWon && <HandoverSection d={d} canEdit={canEdit} canDecide={canDecide} />}

          <section className="panel" aria-labelledby="dd-details">
            <h2 className="panel-h light" id="dd-details">
              Deal
            </h2>
            <dl className="dl">
              <dt>Type</dt>
              <dd>{DEAL_TYPES.find((t) => t.value === deal.type)?.label}</dd>
              <dt>Line</dt>
              <dd>
                <LineChip line={deal.line} product={deal.product} />
              </dd>
              <dt>Stage</dt>
              <dd>
                {deal.stage}
                {isLost && deal.lostReason && <span className="dd-note">Lost because: {deal.lostReason}</span>}
              </dd>
              <dt>Call</dt>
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
                    FX {n2.format(Number(deal.fxRate))} PKR per {deal.currency}, frozen · ≈ PKR {short(d.pkr)}
                  </span>
                )}
              </dd>
              <dt>Trigger</dt>
              <dd>
                {deal.triggerKind || deal.triggerFramework ? (
                  <>
                    {triggerLabel(deal.triggerKind)}
                    {deal.triggerFramework ? ` · ${deal.triggerFramework}` : ""}
                    {deal.triggerDeadline && (
                      <span className="dd-note">
                        Deadline {fmtFull(deal.triggerDeadline)} · <Due date={deal.triggerDeadline} />
                      </span>
                    )}
                  </>
                ) : (
                  <span className="mute">No buying trigger recorded</span>
                )}
              </dd>
              <dt>Budget holder</dt>
              <dd>{deal.budgetHolder || <span className="mute">—</span>}</dd>
              <dt>Procurement</dt>
              <dd>{deal.procurementRoute || <span className="mute">—</span>}</dd>
              <dt>Effort</dt>
              <dd>{deal.effortDays ? `${Number(deal.effortDays)} days (scope sizer)` : <span className="mute">Not sized yet</span>}</dd>
              <dt>Sourced / closed</dt>
              <dd>
                {d.sourcedName ?? "—"} <span className="mute">sourced</span>
                {d.closedName && (
                  <>
                    {" · "}
                    {d.closedName} <span className="mute">closed</span>
                  </>
                )}
              </dd>
              {d.partnerName && (
                <>
                  <dt>Partner</dt>
                  <dd>{d.partnerName} (deal registration)</dd>
                </>
              )}
              {deal.type === "tender" && (
                <>
                  <dt>Tender</dt>
                  <dd>
                    {deal.tenderNumber || <span className="mute">No tender number</span>}
                    <span className="dd-note">
                      Pre-bid {fmtDate(deal.tenderPrebid)} · Submission {fmtDate(deal.tenderSubmission)} · Bid security back {fmtDate(deal.tenderBondReturn)}
                    </span>
                  </dd>
                </>
              )}
              {deal.pocCriteria && deal.pocCriteria.length > 0 && (
                <>
                  <dt>POC</dt>
                  <dd>
                    <PocBlock criteria={deal.pocCriteria} ends={deal.pocEnds} />
                  </dd>
                </>
              )}
              <dt>Opened</dt>
              <dd>
                {fmtFull(deal.createdAt)} <span className="mute">· updated {fmtTime(deal.updatedAt)}</span>
              </dd>
            </dl>
          </section>

          {canEdit ? (
            <section className="panel" aria-labelledby="dd-move">
              <h2 className="panel-h light" id="dd-move">
                Move the deal
              </h2>
              <div className="panel-b dd-move">
                {deal.handover === "accepted" ? (
                  <p className="msg info">Delivery accepted this win. The engagement carries it now; the deal&apos;s stage is fixed.</p>
                ) : (
                  <StageForm dealId={deal.id} stages={PIPELINES[deal.type].map((s) => s.stage)} current={deal.stage} />
                )}
                <CallForm dealId={deal.id} call={deal.call as Call} />
                <NextStepForm dealId={deal.id} nextStep={deal.nextStep} due={deal.nextStepDue} />
              </div>
            </section>
          ) : (
            <p className="msg info">You can read this deal. Sales and admins move it.</p>
          )}
        </div>

        <aside className="side-col" aria-label="Touches, proposals and history">
          <section className="panel" aria-labelledby="dd-over">
            <h2 className="panel-h" id="dd-over">
              This over <span className="aside">last six balls</span>
            </h2>
            <div className="panel-b stack">
              <div className="dd-over-big">
                <Over balls={d.balls} />
              </div>
              <BallLegend />
              {canEdit && !isLost && <TouchForm dealId={deal.id} />}
            </div>
          </section>

          <section className="panel" aria-labelledby="dd-touches">
            <h2 className="panel-h light" id="dd-touches">
              Touches <span className="count">{d.touches.length}</span>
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
                  </li>
                ))}
              </ol>
            ) : (
              <div className="empty">
                <b>No touches yet</b>
                Log the first email, call or meeting and it becomes the first ball of this over.
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="dd-props">
            <h2 className="panel-h light" id="dd-props">
              Proposals <span className="count">{d.proposals.length}</span>
            </h2>
            {d.proposals.length ? (
              <ul className="dd-props">
                {d.proposals.map((p) => {
                  const overLimit = Number(p.discountPct) > 15;
                  return (
                    <li key={p.id} className={p.status === "superseded" ? "old" : undefined}>
                      <div className="dd-prop-top">
                        <b className="num">v{p.version}</b>
                        <span className="num dd-prop-total">
                          {p.currency} {short(Number(p.total))}
                        </span>
                        <ProposalStatus status={p.status} pendingApproval={p.status === "draft" && overLimit && !p.approvedById} />
                      </div>
                      <small>
                        {p.lines.length} line{p.lines.length === 1 ? "" : "s"}
                        {Number(p.discountPct) > 0 ? ` · ${Number(p.discountPct)}% off` : ""}
                        {p.currency !== "PKR" ? ` · FX ${n2.format(Number(p.fxRate))}` : ""}
                        {p.validUntil ? ` · valid to ${fmtDate(p.validUntil)}` : ""}
                        {p.approverName ? ` · approved by ${p.approverName}` : ""}
                      </small>
                      <details>
                        <summary>Line items</summary>
                        <table className="dd-prop-lines">
                          <tbody>
                            {p.lines.map((l, i) => (
                              <tr key={i}>
                                <td>{l.item}</td>
                                <td className="r mute">{l.days ? `${l.days}d` : ""}</td>
                                <td className="r num">{short(l.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                      {p.status === "draft" && overLimit && user.role === "admin" && <ApproveProposal proposalId={p.id} />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty">
                <b>No proposal yet</b>
                {canEdit && d.open ? "Record the first version below; FX freezes on the day you record it." : "Proposals appear here once sales records one."}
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
              Stage history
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
              <div className="empty">No stage changes recorded.</div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

function ProposalStatus({ status, pendingApproval }: { status: string; pendingApproval: boolean }) {
  if (pendingApproval) return <span className="tag warn">Needs approval</span>;
  if (status === "accepted") return <span className="tag won">Accepted</span>;
  if (status === "sent") return <span className="tag ok">Sent</span>;
  if (status === "superseded") return <span className="tag lost">Superseded</span>;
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
        criteria met
        {ends && (
          <span className={left !== null && left < 0 ? "due overdue" : "due"}>
            {" · "}
            {left === null ? "" : left < 0 ? `! POC ended ${-left} days ago` : left === 0 ? "POC ends today" : `${left} days left (ends ${fmtDate(ends)})`}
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

const PACKET_LABELS: [keyof NonNullable<DealDetail["packet"]>["data"], string][] = [
  ["sowRef", "SOW / PO"],
  ["paymentTerms", "Payment terms"],
  ["contractedStart", "Contracted start"],
  ["hardDeadline", "Hard deadline"],
  ["deadlineWhy", "Why that deadline"],
  ["scopeSummary", "Scope"],
  ["exclusions", "Exclusions"],
  ["complianceDriver", "Compliance driver"],
  ["restrictions", "Restrictions"],
  ["access", "Access provided"],
  ["authSigner", "Authorisation signer"],
  ["retestsIncluded", "Retests included"],
  ["reportFormat", "Report format"],
  ["readout", "Readout"],
  ["salesPromises", "Sales promised"],
];

function HandoverSection({ d, canEdit, canDecide }: { d: DealDetail; canEdit: boolean; canDecide: boolean }) {
  const { deal, packet } = d;
  const data = packet?.data ?? {};
  const submitted = !!packet?.submittedAt;
  const status = deal.handover;
  const clock = clockText(deal.handoverDue);
  const editable = canEdit && (status === "rejected" || (status === "pending" && !submitted));
  const decidable = canDecide && status === "pending" && submitted;

  const aside =
    status === "accepted"
      ? "Accepted"
      : status === "rejected"
        ? "Back with sales"
        : submitted
          ? `With Delivery · ${clock.text}`
          : `Sales to submit · ${clock.text}`;

  return (
    <section className="panel dd-handover" aria-labelledby="dd-handover">
      <h2 className="panel-h" id="dd-handover">
        Handover packet <span className={`aside${clock.overdue && status === "pending" ? " dd-late" : ""}`}>{aside}</span>
      </h2>
      <div className="panel-b stack">
        {status === "accepted" && (
          <p className="msg ok">
            <span>
              Accepted by {packet?.decidedName ?? "Delivery"} on {fmtFull(packet?.decidedAt)}.
              {d.engagement && (
                <>
                  {" "}
                  <Link href={`/engagements/${d.engagement.id}`} className="dd-msg-link">
                    Open {d.engagement.ref}
                  </Link>{" "}
                  ({d.engagement.state})
                </>
              )}
            </span>
          </p>
        )}
        {status === "rejected" && (
          <p className="msg error" role="status">
            <span>
              Rejected by {packet?.decidedName ?? "Delivery"} on {fmtFull(packet?.decidedAt)}: {packet?.rejectReason}. Fix the packet and submit it again; Delivery gets a fresh 3-working-day clock.
            </span>
          </p>
        )}
        {status === "pending" && submitted && (
          <p className={`msg ${clock.overdue ? "error" : "info"}`}>
            Submitted by {packet?.submittedName ?? "sales"} on {fmtTime(packet?.submittedAt)}. Delivery accepts or rejects by {fmtTime(deal.handoverDue)}:{" "}
            <b>{clock.text}</b>.
          </p>
        )}
        {status === "pending" && !submitted && !editable && (
          <p className="msg info">Sales hasn&apos;t submitted the packet yet. Delivery&apos;s clock: {clock.text}.</p>
        )}

        {editable ? (
          <HandoverForm dealId={deal.id} data={data} />
        ) : (
          <>
            <PacketMeter checks={packetChecks(data)} compact />
            <dl className="dl dd-packet">
              {PACKET_LABELS.map(([k, label]) => {
                const v = data[k];
                const shown =
                  k === "readout"
                    ? v
                      ? "Included"
                      : "Not included"
                    : k === "salesPromises" && !v && data.promisesConfirmed
                      ? "Nothing outside the SOW (confirmed)"
                      : k === "contractedStart" || k === "hardDeadline"
                        ? v
                          ? fmtFull(String(v))
                          : ""
                        : v === undefined || v === ""
                          ? ""
                          : String(v);
                return (
                  <PacketRow key={k} label={label} value={shown} />
                );
              })}
            </dl>
          </>
        )}

        {decidable && <DecideHandover dealId={deal.id} />}
      </div>
    </section>
  );
}

function PacketRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value ? <span className="dd-pre">{value}</span> : <span className="mute">—</span>}</dd>
    </>
  );
}
