import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Check, Info, Lock, Phone, ShieldAlert, X } from "lucide-react";
import { z } from "zod";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, type EngType } from "@/lib/stages";
import { daysFrom, fmtDate, fmtFull, fmtTime, initials } from "@/lib/format";
import { Due } from "@/components/marks";
import {
  APPROACHES,
  ASSET_TYPES,
  canWorkOn,
  exposureDays,
  gateMissing,
  getEngagementDetail,
  getEngagementStatus,
  goChecks,
  isOffensive,
  pastTesting,
  qaChecks,
  TYPE_LABEL,
  type EngDetail,
  type GoCheck,
} from "@/lib/data/engagements";
import { dayNum, isoOf, d1 } from "@/lib/data/bench";
import { StateTag, ThreadStepper, TypeChip } from "../_components/bits";
import {
  ActualsForm,
  AddAssignmentForm,
  AddFindingForm,
  AddSocItem,
  DeliveredForm,
  FindingStatus,
  GoForm,
  RemoveAssignment,
  RetestForm,
  ScopeEditor,
  ServiceDatesForm,
  SocItem,
  StateControl,
} from "../_components/forms";
import "../engagements.css";

export const metadata = { title: "Engagement" };

export default async function EngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  requireCan(user, "engagements");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const access = can(user.role, "engagementDetail") ? await canWorkOn(user, id) : { ok: false, isLead: false };
  if (!access.ok) {
    const s = await getEngagementStatus(id);
    if (!s) notFound();
    return <StatusOnly s={s} role={user.role} />;
  }

  const d = await getEngagementDetail(id);
  if (!d) notFound();
  const { e } = d;
  const type = e.type as EngType;
  const states = LIFECYCLES[type].map((s) => s.state);
  const ctx = { handover: d.deal?.handover ?? null, contact: d.contact };
  const blocked = Object.fromEntries(states.filter((s) => s !== e.state).map((s) => [s, gateMissing(e, s, ctx)]));
  const live = e.state === "Testing live";
  const showFindings = can(user.role, "findings") && (isOffensive(type) || type === "grc");
  const here = `/engagements/${e.id}`;

  if (showFindings) {
    // Findings views are watched (Watchtower): one entry per page view.
    await audit({
      actorId: user.id,
      actorEmail: user.email,
      action: "findings.view",
      entityType: "engagement",
      entityId: e.id,
      detail: `${e.ref} · ${d.findings.length} findings`,
      ...(await requestMeta()),
    });
  }

  return (
    <div className="eng eng-detail">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Engagements</Link>
        <span aria-hidden>/</span>
        <span>{e.ref}</span>
      </nav>
      <div className="page-head">
        <div className="head-main">
          <h1>{e.title}</h1>
          <div className="head-meta">
            <Link className="acct-link" href={`/accounts/${d.account.id}`}>
              {d.account.name}
            </Link>
            <span className="num ref-big">{e.ref}</span>
            <TypeChip type={type} />
            <StateTag state={e.state} />
          </div>
        </div>
        {live && (
          <div className="actions">
            <span className="pill-live">LIVE</span>
            {d.contact?.phone && (
              <a className="btn danger" href={`tel:${d.contact.phone.replace(/[^\d+]/g, "")}`}>
                <Phone aria-hidden /> Stop: {d.contact.name}
              </a>
            )}
          </div>
        )}
      </div>

      <ThreadStepper type={type} state={e.state} />

      {e.overrideReason && (
        <p className="msg warn override-note">
          <ShieldAlert aria-hidden />
          <span>
            <b>A gate on this engagement was overridden by an admin.</b> Reason on record: {e.overrideReason}
          </span>
        </p>
      )}

      <div className="grid-2 eng-grid">
        <div className="stack">
          <section className="panel" aria-labelledby="lc-h">
            <h2 className="panel-h" id="lc-h">
              Lifecycle
              <span className="aside">
                Step {states.indexOf(e.state) + 1} of {states.length} · {TYPE_LABEL[type]}
              </span>
            </h2>
            <div className="panel-b">
              <div className="lc-now">
                <span className="label">Now</span>
                <b>{e.state}</b>
              </div>
              <ol className="lc-steps" aria-label="Lifecycle states">
                {states.map((s, i) => (
                  <li key={s} className={i < states.indexOf(e.state) ? "done" : s === e.state ? "now" : ""} title={s}>
                    <span>{s}</span>
                    {s !== e.state && blocked[s]?.length ? <Lock aria-label="gated" size={11} strokeWidth={2} /> : null}
                  </li>
                ))}
              </ol>
              <StateControl
                id={e.id}
                current={e.state}
                states={states}
                blocked={blocked}
                isAdmin={can(user.role, "override")}
                stepUpFresh={user.stepUpFresh}
                here={here}
              />
            </div>
          </section>

          {isOffensive(type) && <GoBoard d={d} />}
          {(isOffensive(type) || type === "grc") && <ScopeSheet d={d} />}
          {showFindings && <FindingsLedger d={d} />}
          {isOffensive(type) && (
            <div className="grid-halves">
              <RetestPanel d={d} />
              <DeliveredPanel d={d} />
            </div>
          )}
          {type === "soc" && <SocPanel d={d} />}
          {type === "licence" && <LicencePanel d={d} />}
        </div>

        <aside className="side-col">
          <DetailsPanel d={d} />
          <TeamPanel d={d} canManage={access.isLead} />
          <ActualsPanel d={d} />
          <HistoryPanel d={d} />
        </aside>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Go / No-Go board
   --------------------------------------------------------------------------- */

function GateList({ checks }: { checks: GoCheck[] }) {
  return (
    <ul className="gate">
      {checks.map((c) => (
        <li key={c.key} className={c.done ? "done" : ""}>
          <span className="mark" aria-hidden>
            {c.done ? <Check strokeWidth={3} /> : <X strokeWidth={3} />}
          </span>
          <div className="gate-txt">
            <b>
              {c.label}
              <span className="sr-only">{c.done ? ": recorded" : ": missing"}</span>
            </b>
            {c.value && <small className="val">{c.value}</small>}
            {c.missing.map((m) => (
              <small key={m} className="miss">
                {m}
              </small>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function GoBoard({ d }: { d: EngDetail }) {
  const { e } = d;
  const checks = goChecks(e, d.contact);
  const done = checks.filter((c) => c.done).length;
  const go = done === checks.length;
  const live = e.state === "Testing live";
  const after = pastTesting(e.type as EngType, e.state);
  return (
    <section className={`panel go-board${live ? " is-live" : ""}`} aria-labelledby="go-h">
      <h2 className="panel-h" id="go-h">
        Go / No-Go
        <span className="aside">{after ? "Launch record" : "Testing live needs all four"}</span>
      </h2>
      <div className={`gate-verdict ${go ? "go" : "nogo"}`}>
        <span className="verdict-word">{go ? "GO" : "NO-GO"}</span>
        <span className="verdict-sub">
          <b className="num">
            {done}/{checks.length}
          </b>{" "}
          checks recorded
          <br />
          {after ? "Testing has finished; this is the record." : go ? (live ? "Testing is live." : "Cleared to start testing.") : `${checks.length - done} to clear before testing.`}
        </span>
        {live && <span className="pill-live verdict-live">LIVE</span>}
      </div>
      {live && (
        <div className="stop-line">
          <span className="label">Emergency stop</span>
          {d.contact ? (
            <>
              <b>{d.contact.name}</b>
              {d.contact.phone ? (
                <a className="tel num" href={`tel:${d.contact.phone.replace(/[^\d+]/g, "")}`}>
                  <Phone aria-hidden size={15} strokeWidth={1.75} /> {d.contact.phone}
                </a>
              ) : (
                <span className="miss">No phone on file</span>
              )}
            </>
          ) : (
            <span className="miss">No stop contact chosen. Set one below now.</span>
          )}
        </div>
      )}
      <GateList checks={checks} />
      <details className="edit" open={!go && !after}>
        <summary>Edit launch checks</summary>
        <GoForm
          id={e.id}
          contacts={d.contacts}
          values={{
            authSigner: e.authSigner ?? "",
            authDate: e.authDate ?? "",
            sourceIps: e.sourceIps ?? "",
            whitelistConfirmed: e.whitelistConfirmed,
            credsInVault: e.credsInVault ?? "",
            emergencyContactId: e.emergencyContactId ?? "",
          }}
        />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Scope sheet
   --------------------------------------------------------------------------- */

function ScopeSheet({ d }: { d: EngDetail }) {
  const { e } = d;
  const ins = e.scope.filter((a) => a.inScope);
  const outs = e.scope.length - ins.length;
  return (
    <section className="panel" aria-labelledby="scope-h">
      <h2 className="panel-h" id="scope-h">
        Scope sheet
        <span className="count">{e.scope.length}</span>
        <span className="aside">
          {ins.length} in · {outs} out of scope
        </span>
      </h2>
      <ScopeEditor
        id={e.id}
        assetTypes={ASSET_TYPES}
        approaches={APPROACHES}
        values={{ environment: e.environment ?? "", approach: e.approach ?? "", methodology: e.methodology ?? "", assets: e.scope }}
      />
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Findings ledger
   --------------------------------------------------------------------------- */

const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;
const isOpen = (s: string) => s === "open" || s === "retest_failed";

function FindingsLedger({ d }: { d: EngDetail }) {
  const { e, week } = d;
  const today = week.today;
  const rows = [...d.findings].sort(
    (a, b) => Number(isOpen(b.status)) - Number(isOpen(a.status)) || SEV_RANK[a.severity] - SEV_RANK[b.severity] || a.code.localeCompare(b.code),
  );
  const open = rows.filter((f) => isOpen(f.status));
  const chip = (sev: "critical" | "high") => {
    const list = open.filter((f) => f.severity === sev);
    if (!list.length) return null;
    const oldest = Math.max(...list.map((f) => exposureDays(f.reportedAt, today)));
    return (
      <span className={`chip ${sev}`}>
        <b className="num">{list.length}</b> {sev} · <b className="num">{oldest}</b> days open
      </span>
    );
  };
  const prefix = (d.findings[0]?.code.match(/^[A-Za-z]+/)?.[0] ?? e.ref.replace(/[^A-Z]/g, "")).toUpperCase();
  const nextNo = d.findings.reduce((m, f) => Math.max(m, Number(f.code.match(/(\d+)$/)?.[1] ?? 0)), 0) + 1;

  return (
    <section className="panel" aria-labelledby="fl-h">
      <h2 className="panel-h" id="fl-h">
        Findings ledger
        <span className="count">{rows.length}</span>
        <span className="aside">Summary only</span>
      </h2>
      <div className="panel-b stack tight">
        <p className="msg info">
          <Info aria-hidden />
          <span>Evidence and reports stay in the reporting tool. The CRM keeps the code, a one-line title and the clock, nothing else.</span>
        </p>
        <div className="chips">
          {chip("critical")}
          {chip("high")}
          {open.length > 0 && !open.some((f) => f.severity === "critical" || f.severity === "high") && (
            <span className="chip">
              <b className="num">{open.length}</b> open, none critical or high
            </span>
          )}
          {rows.length > open.length && (
            <span className="chip closed">
              <b className="num">{rows.length - open.length}</b> closed
            </span>
          )}
          {rows.length > 0 && open.length === 0 && <span className="chip ok">Nothing open</span>}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="empty">
          <b>No findings logged</b>
          Add each finding as it&apos;s reported so its exposure clock starts the same day.
        </div>
      ) : (
        <div className="table-wrap flush">
          <table className="tbl ledger">
            <thead>
              <tr>
                <th>Code</th>
                <th>Finding</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Reported</th>
                <th className="r">Exposure</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const days = exposureDays(f.reportedAt, today);
                const clocked = isOpen(f.status) && (f.severity === "critical" || f.severity === "high");
                return (
                  <tr key={f.id} className={isOpen(f.status) ? "" : "is-closed"}>
                    <td className="num nowrap">{f.code}</td>
                    <td className="ftitle">{f.title}</td>
                    <td>
                      <span className={`sev ${f.severity}`}>{f.severity}</span>
                    </td>
                    <td>
                      <FindingStatus id={e.id} findingId={f.id} status={f.status} code={f.code} />
                    </td>
                    <td className="nowrap num">{fmtDate(f.reportedAt)}</td>
                    <td className="r nowrap">
                      {clocked ? (
                        <span className={`clock${f.severity === "critical" ? " crit" : ""}`}>
                          <b className="num">{days}</b>
                          <small>days open</small>
                        </span>
                      ) : isOpen(f.status) ? (
                        <span className="small mute num">{days}d open</span>
                      ) : (
                        <span className="small mute">Closed {fmtDate(f.closedAt)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <details className="edit">
        <summary>Add finding</summary>
        <AddFindingForm id={e.id} today={today} suggestCode={`${prefix}-${String(nextNo).padStart(2, "0")}`} />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Retest + Delivered gate
   --------------------------------------------------------------------------- */

function RetestPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const closes = e.deliveredAt ? isoOf(dayNum(e.deliveredAt) + e.retestWindowDays) : null;
  const left = closes ? daysFrom(closes) : null;
  const fixed = d.findings.filter((f) => f.status === "fixed").length;
  const failed = d.findings.filter((f) => f.status === "retest_failed").length;
  const open = d.findings.filter((f) => f.status === "open").length;
  return (
    <section className="panel" aria-labelledby="rt-h">
      <h2 className="panel-h" id="rt-h">
        Retest
        <span className="aside">
          {e.retestsIncluded} included · {e.retestWindowDays}-day window
        </span>
      </h2>
      <div className="countdown">
        {closes === null ? (
          <>
            <span className="label">Window</span>
            <b>Opens on delivery</b>
            <small>Runs {e.retestWindowDays} days from the Delivered date.</small>
          </>
        ) : left! >= 0 ? (
          <>
            <span className="label">Window closes {fmtFull(closes)}</span>
            <b className={`num big${left! <= 7 ? " warn" : ""}`}>
              {left}
              <small>days left</small>
            </b>
          </>
        ) : (
          <>
            <span className="label">Window closed {fmtFull(closes)}</span>
            <b className="num big closed">
              {-left!}
              <small>days ago</small>
            </b>
          </>
        )}
      </div>
      <dl className="dl">
        <dt>Results</dt>
        <dd>
          <span className="num">{fixed}</span> fixed · <span className={`num${failed ? " err" : ""}`}>{failed}</span> retest failed ·{" "}
          <span className="num">{open}</span> open
          <small className="block mute">Record each retest result as the finding&apos;s status in the ledger.</small>
        </dd>
      </dl>
      <details className="edit">
        <summary>Edit entitlement</summary>
        <RetestForm id={e.id} included={e.retestsIncluded} days={e.retestWindowDays} />
      </details>
    </section>
  );
}

function DeliveredPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const checks = qaChecks(e);
  const done = checks.filter((c) => c.done).length;
  const states = LIFECYCLES[e.type as EngType].map((s) => s.state);
  const delivered = states.indexOf(e.state) >= states.indexOf("Delivered");
  return (
    <section className="panel" aria-labelledby="dg-h">
      <h2 className="panel-h" id="dg-h">
        Delivered gate
        <span className="aside">
          {done}/{checks.length} {delivered ? `· delivered ${fmtDate(e.deliveredAt)}` : ""}
        </span>
      </h2>
      <GateList checks={checks.map((c) => (c.key === "signoff" && c.value ? { ...c, value: fmtFull(c.value) } : c))} />
      <details className="edit" open={done < checks.length && !delivered && states.indexOf(e.state) >= states.indexOf("Reporting")}>
        <summary>Edit Delivered gate</summary>
        <DeliveredForm
          id={e.id}
          values={{ qaReviewer: e.qaReviewer ?? "", signoffDate: e.signoffDate ?? "", passwordSeparate: e.passwordSeparate, reportRef: e.reportRef ?? "" }}
        />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   SOC + licence
   --------------------------------------------------------------------------- */

function ContractCountdown({ end, label }: { end: string | null; label: string }) {
  const left = daysFrom(end);
  return (
    <div className="countdown">
      {end === null || left === null ? (
        <>
          <span className="label">{label}</span>
          <b>Not set</b>
          <small>Set the contract end so the renewal radar can see it coming.</small>
        </>
      ) : left >= 0 ? (
        <>
          <span className="label">
            {label} {fmtFull(end)}
          </span>
          <b className={`num big${left <= 30 ? " err" : left <= 90 ? " warn" : ""}`}>
            {left}
            <small>days left</small>
          </b>
        </>
      ) : (
        <>
          <span className="label">
            {label} {fmtFull(end)}
          </span>
          <b className="num big err">
            ! {-left}
            <small>days lapsed</small>
          </b>
        </>
      )}
    </div>
  );
}

function SocPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const list = e.socChecklist ?? [];
  const done = list.filter((i) => i.done).length;
  return (
    <div className="grid-halves">
      <section className="panel" aria-labelledby="soc-h">
        <h2 className="panel-h" id="soc-h">
          Onboarding checklist
          <span className="count">
            {done}/{list.length}
          </span>
        </h2>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={list.length || 1} aria-valuenow={done} aria-label="Onboarding progress">
          <i style={{ width: `${list.length ? (done / list.length) * 100 : 0}%` }} />
        </div>
        {list.length === 0 ? (
          <div className="empty">
            <b>No onboarding items yet</b>
            List each log source, sign-off and cadence the client needs before steady state.
          </div>
        ) : (
          <ul className="soc-list">
            {list.map((it, i) => (
              <SocItem key={`${i}-${it.item}`} id={e.id} index={i} item={it.item} done={it.done} />
            ))}
          </ul>
        )}
        <AddSocItem id={e.id} />
      </section>
      <section className="panel" aria-labelledby="svc-h">
        <h2 className="panel-h" id="svc-h">
          Service
        </h2>
        <ContractCountdown end={e.contractEnd} label="Contract ends" />
        <dl className="dl">
          <dt>Go-live</dt>
          <dd>
            {e.goLive ? (
              <>
                <span className="num">{fmtFull(e.goLive)}</span>
                <small className="block mute">{(daysFrom(e.goLive) ?? 0) > 0 ? `In ${daysFrom(e.goLive)} days` : "Live"}</small>
              </>
            ) : (
              <span className="mute">Not set</span>
            )}
          </dd>
          <dt>Account health</dt>
          <dd>
            <span className={`health ${d.account.health}`}>{d.account.health[0].toUpperCase() + d.account.health.slice(1)}</span>
            {d.account.healthNote && <small className="block mute">{d.account.healthNote}</small>}
            <Link className="link small" href={`/accounts/${d.account.id}`}>
              Update health on the account
            </Link>
          </dd>
        </dl>
        <details className="edit">
          <summary>Edit dates</summary>
          <ServiceDatesForm id={e.id} goLive={e.goLive ?? ""} contractEnd={e.contractEnd ?? ""} showGoLive />
        </details>
      </section>
    </div>
  );
}

function LicencePanel({ d }: { d: EngDetail }) {
  const { e } = d;
  return (
    <section className="panel" aria-labelledby="lic-h">
      <h2 className="panel-h" id="lic-h">
        Licence
        <span className="aside">{d.deal?.product ?? ""}</span>
      </h2>
      <div className="grid-halves lic">
        <ContractCountdown end={e.contractEnd} label="Contract ends" />
        <dl className="dl">
          <dt>Partner</dt>
          <dd>{d.partner ? d.partner.name : <span className="mute">Direct (no partner on the deal)</span>}</dd>
          <dt>Product</dt>
          <dd>{d.deal?.product ?? <span className="mute">Not on the deal</span>}</dd>
          <dt>Account renewal</dt>
          <dd>{d.account.renewalDate ? <Due date={d.account.renewalDate} /> : <span className="mute">Not set</span>}</dd>
        </dl>
      </div>
      <details className="edit">
        <summary>Edit contract end</summary>
        <ServiceDatesForm id={e.id} goLive="" contractEnd={e.contractEnd ?? ""} showGoLive={false} />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Side column
   --------------------------------------------------------------------------- */

const HANDOVER_TAG: Record<string, { cls: string; label: string }> = {
  accepted: { cls: "ok", label: "Handover accepted" },
  pending: { cls: "warn", label: "Handover pending" },
  rejected: { cls: "stalled", label: "Handover rejected" },
  none: { cls: "neutral", label: "No handover" },
};

function DetailsPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const type = e.type as EngType;
  return (
    <section className="panel" aria-labelledby="det-h">
      <h2 className="panel-h" id="det-h">
        Engagement
        <span className="aside num">{e.ref}</span>
      </h2>
      <dl className="dl side-dl">
        <dt>Account</dt>
        <dd>
          <Link className="link" href={`/accounts/${d.account.id}`}>
            {d.account.name}
          </Link>
        </dd>
        <dt>Lead</dt>
        <dd>{d.lead?.name ?? <span className="mute">No lead</span>}</dd>
        {type !== "soc" && type !== "licence" && (
          <>
            <dt>Window</dt>
            <dd className="num">
              {e.windowStart || e.windowEnd ? `${fmtDate(e.windowStart)} – ${fmtDate(e.windowEnd)}` : <span className="mute">Not scheduled</span>}
            </dd>
            <dt>{e.deliveredAt ? "Delivered" : "Report due"}</dt>
            <dd>{e.deliveredAt ? <span className="num">{fmtFull(e.deliveredAt)}</span> : e.reportDue ? <Due date={e.reportDue} /> : <span className="mute">Not set</span>}</dd>
          </>
        )}
        <dt>Deal</dt>
        <dd>
          {d.deal ? (
            <>
              <span className="num">{d.deal.ref}</span> <span className={`tag ${HANDOVER_TAG[d.deal.handover].cls}`}>{HANDOVER_TAG[d.deal.handover].label}</span>
            </>
          ) : (
            <span className="mute">Legacy record, no linked deal</span>
          )}
        </dd>
      </dl>
    </section>
  );
}

function TeamPanel({ d, canManage }: { d: EngDetail; canManage: boolean }) {
  const { e } = d;
  const total = d.team.reduce((s, a) => s + Number(a.daysPerWeek), 0);
  const handoverOk = !d.deal || d.deal.handover === "accepted";
  const today = d.week.today;
  const defStart = e.windowStart && e.windowStart > today ? e.windowStart : today;
  const defEnd = e.windowEnd && e.windowEnd >= defStart ? e.windowEnd : isoOf(dayNum(defStart) + 11);
  return (
    <section className="panel" aria-labelledby="team-h">
      <h2 className="panel-h" id="team-h">
        Team
        <span className="count">{d.team.length}</span>
        <span className="aside">
          <span className="num">{d1(total)}</span> d/wk booked
        </span>
      </h2>
      {d.clashes.map((c) => (
        <p key={c.assignmentId} className="msg warn clash">
          <AlertTriangle aria-hidden />
          <span>
            <b>{c.name}</b> is booked <b className="num">{d1(c.booked)}d</b> in W{c.week} against <span className="num">{d1(c.capacity)}d</span> capacity.{" "}
            <Link className="link" href="/bench">
              See the Bench
            </Link>
          </span>
        </p>
      ))}
      {d.team.length === 0 ? (
        <div className="empty">
          <b>Nobody booked</b>
          {canManage ? "Book the lead and support consultants below." : "The engagement lead books the team."}
        </div>
      ) : (
        <ul>
          {d.team.map((a) => (
            <li key={a.id} className="panel-row">
              <span className="av sm" aria-hidden>
                {initials(a.name)}
              </span>
              <div className="grow">
                <b>
                  {a.name} <span className={`tag ${a.role === "lead" ? "won" : "neutral"}`}>{a.role}</span>
                </b>
                <small className="num">
                  {fmtDate(a.startDate)} – {fmtDate(a.endDate)} · {d1(Number(a.daysPerWeek))}d/wk
                </small>
              </div>
              {canManage && <RemoveAssignment id={e.id} assignmentId={a.id} name={a.name} />}
            </li>
          ))}
        </ul>
      )}
      {canManage &&
        (handoverOk ? (
          <details className="edit">
            <summary>Book a consultant</summary>
            <AddAssignmentForm id={e.id} people={d.delivery} defaults={{ start: defStart, end: defEnd }} />
          </details>
        ) : (
          <p className="msg info side-note">
            <Lock aria-hidden />
            <span>Consultants can be booked once delivery accepts the handover packet on {d.deal?.ref}.</span>
          </p>
        ))}
    </section>
  );
}

function ActualsPanel({ d }: { d: EngDetail }) {
  const { week } = d;
  const friday = new Date(week.today + "T12:00:00+05:00").getUTCDay() === 5;
  return (
    <section className="panel" aria-labelledby="act-h">
      <h2 className="panel-h" id="act-h">
        Actuals · W{week.number}
        <span className="aside">
          {fmtDate(week.mon)} – {fmtDate(week.fri)}
        </span>
      </h2>
      {week.last && (
        <p className="msg ok side-note">
          <Check aria-hidden />
          <span>
            Confirmed {fmtTime(week.last.at)}
            {week.last.by ? ` by ${week.last.by}` : ""}: {week.last.note.replace(/^Actuals W\d+:\s*/, "")}
          </span>
        </p>
      )}
      {week.actuals.length === 0 ? (
        <div className="empty">
          <b>Nobody booked this week</b>
          Actuals appear here for every booking that overlaps this Monday to Friday.
        </div>
      ) : (
        <>
          <p className="small mute pad-x">{friday ? "It's Friday: confirm what the team actually spent." : "Confirm on Friday. Pre-filled from the bookings, in half days."}</p>
          <ActualsForm id={d.e.id} week={week.number} rows={week.actuals} />
        </>
      )}
    </section>
  );
}

function HistoryPanel({ d }: { d: EngDetail }) {
  return (
    <section className="panel" aria-labelledby="hist-h">
      <h2 className="panel-h light" id="hist-h">
        History
      </h2>
      {d.history.length === 0 ? (
        <div className="empty">
          <b>No moves yet</b>
          Every state change is logged here.
        </div>
      ) : (
        <ol className="timeline hist">
          {d.history.map((h) => (
            <li key={h.id}>
              <i className="dot" aria-hidden />
              <div>
                <b>{h.to}</b>
                <small>
                  {h.from ? `from ${h.from}` : "Opened"}
                  {h.by ? ` · ${h.by}` : ""}
                </small>
              </div>
              <time dateTime={h.at.toISOString()}>{fmtDate(h.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Status-only summary (sales, or delivery not on the team)
   --------------------------------------------------------------------------- */

function StatusOnly({ s, role }: { s: NonNullable<Awaited<ReturnType<typeof getEngagementStatus>>>; role: string }) {
  const type = s.type as EngType;
  const service = type === "soc" || type === "licence";
  return (
    <div className="eng eng-detail">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Engagements</Link>
        <span aria-hidden>/</span>
        <span>{s.ref}</span>
      </nav>
      <div className="page-head">
        <div className="head-main">
          <h1>{s.title}</h1>
          <div className="head-meta">
            <Link className="acct-link" href={`/accounts/${s.accountId}`}>
              {s.account}
            </Link>
            <span className="num ref-big">{s.ref}</span>
            <TypeChip type={type} />
            <StateTag state={s.state} />
          </div>
        </div>
      </div>
      <ThreadStepper type={type} state={s.state} />
      <section className="panel status-card" aria-labelledby="st-h">
        <h2 className="panel-h" id="st-h">
          Status
          <span className="aside">Status only</span>
        </h2>
        <dl className="dl">
          <dt>State</dt>
          <dd>
            <b>{s.state}</b>
          </dd>
          <dt>Lead consultant</dt>
          <dd>{s.lead ?? <span className="mute">Not assigned</span>}</dd>
          {service ? (
            <>
              <dt>Contract ends</dt>
              <dd>{s.contractEnd ? <Due date={s.contractEnd} /> : <span className="mute">Not set</span>}</dd>
            </>
          ) : (
            <>
              <dt>Window</dt>
              <dd className="num">{s.windowStart || s.windowEnd ? `${fmtDate(s.windowStart)} – ${fmtDate(s.windowEnd)}` : <span className="mute">Not scheduled</span>}</dd>
              <dt>{s.deliveredAt ? "Delivered" : "Report due"}</dt>
              <dd>{s.deliveredAt ? fmtFull(s.deliveredAt) : s.reportDue ? <Due date={s.reportDue} /> : <span className="mute">Not set</span>}</dd>
            </>
          )}
          <dt>Deal</dt>
          <dd>
            {s.dealRef ? (
              <>
                <span className="num">{s.dealRef}</span>{" "}
                {s.handover && <span className={`tag ${HANDOVER_TAG[s.handover].cls}`}>{HANDOVER_TAG[s.handover].label}</span>}
              </>
            ) : (
              <span className="mute">No linked deal</span>
            )}
          </dd>
        </dl>
        <p className="msg info side-note">
          <Lock aria-hidden />
          <span>
            {role === "delivery"
              ? `You're not on this engagement's team, so scope, Go / No-Go and findings are hidden. Ask ${s.lead ?? "the lead"} to book you if you need them.`
              : "Scope, rules of engagement, Go / No-Go and findings are visible to the engagement's delivery team only."}
          </span>
        </p>
      </section>
    </div>
  );
}
