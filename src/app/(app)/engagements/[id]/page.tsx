import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  FileText,
  Globe,
  Info,
  Key,
  Lock,
  LockKey,
  PhoneCall,
  SealCheck,
  ShieldWarning,
  Signature,
  Warning,
  XCircle,
} from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { requireUser, requestMeta } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { LIFECYCLES, type EngType } from "@/lib/stages";
import { daysFrom, fmtDate, fmtFull, fmtTime, initials } from "@/lib/format";
import { Due } from "@/components/marks";
import { PageGuide, Term, Visibility } from "@/components/help";
import { FlashFromUrl } from "@/components/feedback";
import { Illo } from "@/components/illustrations";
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
  statusBadge,
  stepInfo,
  stepOf,
  type EngDetail,
  type GoCheck,
} from "@/lib/data/engagements";
import { dayNum, isoOf, d1 } from "@/lib/data/bench";
import { Journey, Progress, StatusBadge, TypeChip } from "../_components/bits";
import {
  ActualsForm,
  AddAssignmentForm,
  AddFindingForm,
  AddSocItem,
  DeliveredForm,
  FindingStatus,
  FindingFix,
  GoForm,
  RemoveAssignment,
  RetestForm,
  ScopeEditor,
  ServiceDatesForm,
  SocItem,
  StateControl,
} from "../_components/forms";
import "../engagements.css";

export const metadata = { title: "Project" };

const FLASH = {
  "handover-accepted": {
    ok: "Handover accepted. The project is open.",
    next: "Next: book the team and tick the four safety checks before testing.",
  },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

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
  const locked = Object.fromEntries(Object.entries(blocked).map(([s, m]) => [s, m.length]));
  const live = e.state === "Testing live";
  const showFindings = can(user.role, "findings") && (isOffensive(type) || type === "grc");
  const here = `/engagements/${e.id}`;
  const goDone = isOffensive(type) ? goChecks(e, d.contact).filter((c) => c.done).length : undefined;
  const badge = statusBadge({ type, state: e.state, reportDue: e.reportDue, deliveredAt: e.deliveredAt, retestWindowDays: e.retestWindowDays, contractEnd: e.contractEnd, goDone });
  const step = stepOf(type, e.state);

  if (showFindings) {
    // Viewing problems found is watched (Security log): one entry per page view.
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
      <FlashFromUrl messages={FLASH} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Projects</Link>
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
            <TypeChip type={type} />
            <span className="num ref-big">{e.ref}</span>
          </div>
          <StatusBadge badge={badge} big />
        </div>
        {live && d.contact?.phone && (
          <div className="actions">
            <a className="btn danger-solid lg" href={tel(d.contact.phone)}>
              <PhoneCall size={18} weight="duotone" aria-hidden /> Emergency stop: call {d.contact.name}
            </a>
          </div>
        )}
      </div>

      <PageGuide
        id="engagement"
        title="One project, start to finish"
        art={<Illo name="shield" size={150} />}
        lead={
          <>
            Everything about this piece of work for <b>{d.account.name}</b>: where it is in its journey, whether it&apos;s safe to test, what
            we found and who&apos;s working on it.
          </>
        }
        points={[
          "The line of circles shows every step. Gold is where the project is now; ticks are done.",
          "A padlock means a step needs checks first. Nobody can skip them, except an admin with a written reason.",
          "Every change you make pops up a message saying what happened and what comes next.",
        ]}
      />

      <Journey type={type} state={e.state} locked={locked} />

      {e.overrideReason && (
        <p className="msg warn override-note">
          <ShieldWarning weight="duotone" aria-hidden />
          <span>
            <b>An admin skipped a safety lock on this project.</b> Their reason, saved permanently: {e.overrideReason}
          </span>
        </p>
      )}

      <div className="grid-2 eng-grid">
        <div className="stack">
          <section className="panel" aria-labelledby="lc-h">
            <h2 className="panel-h" id="lc-h">
              Move this project
              <span className="aside">
                Step {step.n} of {step.of}
              </span>
            </h2>
            <div className="panel-b">
              <StateControl
                id={e.id}
                current={e.state}
                steps={states.map((s) => ({ state: s, ...stepInfo(type, s) }))}
                blocked={blocked}
                isAdmin={can(user.role, "override")}
                stepUpFresh={user.stepUpFresh}
                here={here}
                stopName={d.contact?.name ?? null}
                retestDays={e.retestWindowDays}
              />
            </div>
          </section>

          {isOffensive(type) && <ReadyBoard d={d} />}
          {(isOffensive(type) || type === "grc") && <ScopeSheet d={d} />}
          {showFindings && <Problems d={d} />}
          {isOffensive(type) && (
            <div className="grid-halves">
              <RetestPanel d={d} />
              <ReportChecks d={d} />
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
   A friendly checklist row (used by "Ready to test?" and "Report ready to send?")
   --------------------------------------------------------------------------- */

const CHECK_ICON = { auth: Signature, ips: Globe, vault: LockKey, stop: PhoneCall, qa: SealCheck, signoff: CalendarCheck, pw: Key, ref: FileText } as const;

function CheckRows({ checks }: { checks: GoCheck[] }) {
  return (
    <ul className="checks">
      {checks.map((c) => {
        const Icon = CHECK_ICON[c.key as keyof typeof CHECK_ICON] ?? CheckCircle;
        return (
          <li key={c.key} className={c.done ? "done" : "todo"}>
            <span className="check-ico" aria-hidden>
              <Icon size={24} weight="duotone" />
            </span>
            <div className="check-txt">
              <div className="check-head">
                <b>{c.label}</b>
                <span className={`check-state ${c.done ? "ok" : "no"}`}>
                  {c.done ? <CheckCircle size={16} weight="fill" aria-hidden /> : <XCircle size={16} weight="fill" aria-hidden />}
                  {c.done ? "Done" : "Not yet"}
                </span>
              </div>
              <small className="why">{c.why}</small>
              {c.value && <small className="val">{c.value}</small>}
              {c.missing.map((m) => (
                <small key={m} className="miss">
                  <ArrowRight size={13} weight="bold" aria-hidden /> {m}
                </small>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------------------------------------------------------------------
   Ready to test? (Go / No-Go)
   --------------------------------------------------------------------------- */

function ReadyBoard({ d }: { d: EngDetail }) {
  const { e } = d;
  const checks = goChecks(e, d.contact).map((c) => (c.key === "auth" && e.authDate ? { ...c, value: [e.authSigner, fmtFull(e.authDate)].filter(Boolean).join(" · signed ") } : c));
  const done = checks.filter((c) => c.done).length;
  const go = done === checks.length;
  const live = e.state === "Testing live";
  const after = pastTesting(e.type as EngType, e.state);
  return (
    <section className={`panel go-board${live ? " is-live" : ""}`} aria-labelledby="go-h">
      <h2 className="panel-h" id="go-h">
        Ready to test?
        <span className="aside">
          <Visibility>Project team and admins only</Visibility>
        </span>
      </h2>
      <div className={`verdict ${go ? "go" : "nogo"}`}>
        <span className="verdict-ico" aria-hidden>
          {go ? <CheckCircle size={44} weight="duotone" /> : <XCircle size={44} weight="duotone" />}
        </span>
        <div className="verdict-body">
          <span className="verdict-word">{go ? "READY TO TEST" : "NOT READY YET"}</span>
          <span className="verdict-sub">
            {after
              ? `Testing has finished. This is the record of the ${checks.length} safety checks.`
              : go
                ? live
                  ? "All four safety checks are green. Testing is running now."
                  : "All four safety checks are green. Testing can start on the booked dates."
                : `${done} of ${checks.length} safety checks done. ${plural(checks.length - done, "check")} still to do before anyone may start testing.`}
          </span>
          <span className="verdict-dots" aria-hidden>
            {checks.map((c) => (
              <i key={c.key} className={c.done ? "on" : ""} />
            ))}
          </span>
        </div>
        {live && <span className="pill-live verdict-live">LIVE</span>}
      </div>
      {live && (
        <div className="stop-line">
          <span className="label">If anything goes wrong, call</span>
          {d.contact ? (
            <>
              <b>{d.contact.name}</b>
              {d.contact.phone ? (
                <a className="tel num" href={tel(d.contact.phone)}>
                  <PhoneCall size={17} weight="duotone" aria-hidden /> {d.contact.phone}
                </a>
              ) : (
                <span className="miss">No phone number saved. Add one on the client&apos;s page now.</span>
              )}
            </>
          ) : (
            <span className="miss">Nobody chosen. Pick someone in the form below now.</span>
          )}
        </div>
      )}
      <p className="board-why">
        <Term k="goNoGo">Why these checks?</Term> They make sure every test is legal, expected by the client, and can be stopped at once.
      </p>
      <CheckRows checks={checks} />
      <details className="edit" open={!go && !after}>
        <summary>Fill in the safety checks</summary>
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
   What we're testing (scope sheet)
   --------------------------------------------------------------------------- */

function ScopeSheet({ d }: { d: EngDetail }) {
  const { e } = d;
  const ins = e.scope.filter((a) => a.inScope);
  const outs = e.scope.length - ins.length;
  return (
    <section className="panel" aria-labelledby="scope-h">
      <h2 className="panel-h" id="scope-h">
        What we&apos;re testing
        <span className="count">{e.scope.length}</span>
        <span className="aside">
          <Visibility>Project team and admins only</Visibility>
        </span>
      </h2>
      <p className="panel-lead">
        The exact list the client agreed. Testers work only from this list: {ins.length} to test, {outs} never to touch.
      </p>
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
   Security problems found (findings)
   --------------------------------------------------------------------------- */

const SEVS = ["critical", "high", "medium", "low"] as const;
const SEV_WORD = { critical: "Critical", high: "High", medium: "Medium", low: "Low" } as const;
const SEV_HINT = {
  critical: "Critical: could cause serious harm right now. Fix immediately.",
  high: "High: serious. Fix soon.",
  medium: "Medium: fix in the normal course of work.",
  low: "Low: minor. Fix when convenient.",
} as const;
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;
const isOpen = (s: string) => s === "open" || s === "retest_failed";

function SevBadge({ sev }: { sev: (typeof SEVS)[number] }) {
  return (
    <span className={`sevb ${sev}`} title={SEV_HINT[sev]}>
      {SEV_WORD[sev]}
    </span>
  );
}

function Problems({ d }: { d: EngDetail }) {
  const { e, week } = d;
  const today = week.today;
  const rows = [...d.findings].sort(
    (a, b) => Number(isOpen(b.status)) - Number(isOpen(a.status)) || SEV_RANK[a.severity] - SEV_RANK[b.severity] || a.code.localeCompare(b.code),
  );
  const open = rows.filter((f) => isOpen(f.status));
  const prefix = (d.findings[0]?.code.match(/^[A-Za-z]+/)?.[0] ?? e.ref.replace(/[^A-Z]/g, "")).toUpperCase();
  const nextNo = d.findings.reduce((m, f) => Math.max(m, Number(f.code.match(/(\d+)$/)?.[1] ?? 0)), 0) + 1;

  return (
    <section className="panel" aria-labelledby="fl-h">
      <h2 className="panel-h" id="fl-h">
        Security problems found
        <span className="count">{rows.length}</span>
        <span className="aside">
          <Visibility>Project team and admins only</Visibility>
        </span>
      </h2>
      <div className="panel-b stack tight">
        <p className="msg info">
          <Info weight="duotone" aria-hidden />
          <span>
            <b>Only one-line summaries live here. Full details stay in the report.</b> Each <Term k="finding">problem</Term> counts the days
            it&apos;s been open, so nothing serious is forgotten.
          </span>
        </p>
        <ul className="sev-tiles" aria-label="Open problems by how serious they are">
          {SEVS.map((s) => {
            const list = open.filter((f) => f.severity === s);
            const oldest = list.length ? Math.max(...list.map((f) => exposureDays(f.reportedAt, today))) : 0;
            return (
              <li key={s} className={`sev-tile ${s}${list.length ? " has" : ""}`}>
                <SevBadge sev={s} />
                <b className="num">{list.length}</b>
                <small>{list.length ? `open · oldest ${plural(oldest, "day")}` : "none open"}</small>
              </li>
            );
          })}
          <li className="sev-tile closed">
            <span className="sevb closed">Closed</span>
            <b className="num">{rows.length - open.length}</b>
            <small>fixed or accepted</small>
          </li>
        </ul>
      </div>
      {rows.length === 0 ? (
        <div className="empty-state">
          <Illo name="allclear" size={120} />
          <b>No problems logged yet</b>
          <p>When testing finds a problem, log it the same day with &ldquo;Log a new problem&rdquo; below, so its days-open counter starts on time.</p>
        </div>
      ) : (
        <div className="table-wrap flush">
          <table className="tbl ledger">
            <thead>
              <tr>
                <th>How serious</th>
                <th>Problem</th>
                <th>Status</th>
                <th className="r">Days open</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const days = exposureDays(f.reportedAt, today);
                const loud = isOpen(f.status) && (f.severity === "critical" || f.severity === "high");
                return (
                  <tr key={f.id} className={isOpen(f.status) ? "" : "is-closed"}>
                    <td className="nowrap">
                      <SevBadge sev={f.severity} />
                    </td>
                    <td className="ftitle">
                      {f.title}
                      <small className="num mute block">
                        {f.code} · found {fmtDate(f.reportedAt)}
                      </small>
                      <FindingFix id={e.id} today={today} finding={{ id: f.id, code: f.code, title: f.title, severity: f.severity, reportedAt: String(f.reportedAt) }} />
                    </td>
                    <td>
                      <FindingStatus id={e.id} findingId={f.id} status={f.status} code={f.code} />
                    </td>
                    <td className="r nowrap">
                      {isOpen(f.status) ? (
                        <span className={`open-for${loud ? " loud" : ""}${f.severity === "critical" ? " crit" : ""}`}>
                          open for <b className="num">{days}</b> {days === 1 ? "day" : "days"}
                        </span>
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
      <details className="edit" open={rows.length === 0}>
        <summary>Log a new problem</summary>
        <AddFindingForm id={e.id} today={today} suggestCode={`${prefix}-${String(nextNo).padStart(2, "0")}`} />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Re-check + report checks
   --------------------------------------------------------------------------- */

function RetestPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const closes = e.deliveredAt ? isoOf(dayNum(e.deliveredAt) + e.retestWindowDays) : null;
  const left = closes ? (daysFrom(closes) ?? 0) : null;
  const fixed = d.findings.filter((f) => f.status === "fixed" || f.status === "risk_accepted").length;
  const failed = d.findings.filter((f) => f.status === "retest_failed").length;
  const open = d.findings.filter((f) => f.status === "open").length;
  const used = closes && e.retestWindowDays > 0 ? Math.min(e.retestWindowDays, Math.max(0, e.retestWindowDays - (left ?? 0))) : 0;
  return (
    <section className="panel" aria-labelledby="rt-h">
      <h2 className="panel-h" id="rt-h">
        <Term k="retest">Re-check</Term>
        <span className="aside">
          {plural(e.retestsIncluded, "re-check")} included
        </span>
      </h2>
      <div className="countdown">
        {closes === null ? (
          <>
            <b>Starts when the report is sent</b>
            <small>The client then has {plural(e.retestWindowDays, "day")} to fix problems and ask us to re-check them.</small>
          </>
        ) : left! >= 0 ? (
          <>
            <span className={`cd-words${left! <= 14 ? " warn" : ""}`}>
              Re-check window closes in <b className="num">{left}</b> {left === 1 ? "day" : "days"}
            </span>
            <small>On {fmtFull(closes)}.</small>
            <Progress done={used} total={e.retestWindowDays} label="days of the window used" tone={left! <= 14 ? "red" : "green"} />
          </>
        ) : (
          <>
            <span className="cd-words closed">Re-check window closed {plural(-left!, "day")} ago</span>
            <small>It closed on {fmtFull(closes)}. New re-checks would need a new agreement.</small>
          </>
        )}
      </div>
      <div className="panel-b">
        <Progress done={fixed} total={d.findings.length} label="problems fixed or accepted" />
        <p className="small mute" style={{ marginTop: 6 }}>
          {failed ? <b className="err">{plural(failed, "re-check")} failed · </b> : null}
          {plural(open, "problem")} still open. Record each re-check result as the problem&apos;s status above.
        </p>
      </div>
      <details className="edit">
        <summary>Change the re-check terms</summary>
        <RetestForm id={e.id} included={e.retestsIncluded} days={e.retestWindowDays} />
      </details>
    </section>
  );
}

function ReportChecks({ d }: { d: EngDetail }) {
  const { e } = d;
  const checks = qaChecks(e).map((c) => (c.key === "signoff" && c.value ? { ...c, value: fmtFull(c.value) } : c));
  const done = checks.filter((c) => c.done).length;
  const states = LIFECYCLES[e.type as EngType].map((s) => s.state);
  const delivered = states.indexOf(e.state) >= states.indexOf("Delivered");
  return (
    <section className="panel" aria-labelledby="dg-h">
      <h2 className="panel-h" id="dg-h">
        Report ready to send?
        <span className="aside">{delivered ? `Sent ${fmtDate(e.deliveredAt)}` : ""}</span>
      </h2>
      <div className="panel-b">
        <Progress done={done} total={checks.length} label="report checks done" tone={done === checks.length ? "green" : "red"} />
        <p className="small mute" style={{ marginTop: 6 }}>
          All four must be done before the project can move to &ldquo;Report sent&rdquo;.
        </p>
      </div>
      <CheckRows checks={checks} />
      <details className="edit" open={done < checks.length && !delivered && states.indexOf(e.state) >= states.indexOf("Reporting")}>
        <summary>Fill in the report checks</summary>
        <DeliveredForm
          id={e.id}
          values={{ qaReviewer: e.qaReviewer ?? "", signoffDate: e.signoffDate ?? "", passwordSeparate: e.passwordSeparate, reportRef: e.reportRef ?? "" }}
        />
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------------------
   Monitoring + licence
   --------------------------------------------------------------------------- */

function ContractCountdown({ end }: { end: string | null }) {
  const left = daysFrom(end);
  return (
    <div className="countdown">
      {end === null || left === null ? (
        <>
          <b>Contract end date not set</b>
          <small>Add it below so Renewals can remind the team in good time.</small>
        </>
      ) : left >= 0 ? (
        <>
          <span className={`cd-words${left <= 30 ? " err" : left <= 90 ? " warn" : ""}`}>
            Contract ends in <b className="num">{left}</b> {left === 1 ? "day" : "days"}
          </span>
          <small>On {fmtFull(end)}.</small>
        </>
      ) : (
        <>
          <span className="cd-words err">Contract ended {plural(-left, "day")} ago</span>
          <small>It ended on {fmtFull(end)}. Renew it or close the service.</small>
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
          Getting the service running
          <span className="count">
            {done}/{list.length}
          </span>
        </h2>
        <div className="panel-b">
          <Progress done={done} total={list.length} label="set-up steps done" tone="teal" />
          <p className="small mute" style={{ marginTop: 6 }}>
            Everything the client needs before monitoring runs normally. Tap a step to tick it.
          </p>
        </div>
        {list.length === 0 ? (
          <div className="empty-state compact">
            <Illo name="radar" size={110} />
            <b>No set-up steps yet</b>
            <p>List each system to connect, each sign-off and each regular report the client needs. Add the first one below.</p>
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
          Service dates
        </h2>
        <ContractCountdown end={e.contractEnd} />
        <dl className="dl">
          <dt>Started</dt>
          <dd>
            {e.goLive ? (
              <>
                <span className="num">{fmtFull(e.goLive)}</span>
                <small className="block mute">{(daysFrom(e.goLive) ?? 0) > 0 ? `Starts in ${plural(daysFrom(e.goLive) ?? 0, "day")}` : "Running"}</small>
              </>
            ) : (
              <span className="mute">Not set yet</span>
            )}
          </dd>
          <dt>Client mood</dt>
          <dd>
            <span className={`health ${d.account.health}`}>{d.account.health === "green" ? "Happy" : d.account.health === "amber" ? "Some worries" : "Unhappy"}</span>
            {d.account.healthNote && <small className="block mute">{d.account.healthNote}</small>}
            <Link className="link small" href={`/accounts/${d.account.id}`}>
              Update it on the client&apos;s page
            </Link>
          </dd>
        </dl>
        <details className="edit">
          <summary>Change the dates</summary>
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
        <ContractCountdown end={e.contractEnd} />
        <dl className="dl">
          <dt>Sold through</dt>
          <dd>{d.partner ? d.partner.name : <span className="mute">Sold directly (no partner)</span>}</dd>
          <dt>Product</dt>
          <dd>{d.deal?.product ?? <span className="mute">Not on the deal</span>}</dd>
          <dt>Client renewal</dt>
          <dd>{d.account.renewalDate ? <Due date={d.account.renewalDate} /> : <span className="mute">Not set</span>}</dd>
        </dl>
      </div>
      <details className="edit">
        <summary>Change the contract end date</summary>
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
  pending: { cls: "warn", label: "Handover waiting" },
  rejected: { cls: "stalled", label: "Handover sent back" },
  none: { cls: "neutral", label: "No handover" },
};
const ROLE_WORD: Record<string, string> = { lead: "Lead", support: "Support", analyst: "Analyst" };

function DetailsPanel({ d }: { d: EngDetail }) {
  const { e } = d;
  const type = e.type as EngType;
  return (
    <section className="panel" aria-labelledby="det-h">
      <h2 className="panel-h" id="det-h">
        About this project
        <span className="aside num">{e.ref}</span>
      </h2>
      <dl className="dl side-dl">
        <dt>Client</dt>
        <dd>
          <Link className="link" href={`/accounts/${d.account.id}`}>
            {d.account.name}
          </Link>
        </dd>
        <dt>In charge</dt>
        <dd>{d.lead?.name ?? <span className="mute">Nobody yet</span>}</dd>
        {type !== "soc" && type !== "licence" && (
          <>
            <dt>{type === "grc" ? "Work dates" : "Testing dates"}</dt>
            <dd className="num">{e.windowStart || e.windowEnd ? `${fmtDate(e.windowStart)} – ${fmtDate(e.windowEnd)}` : <span className="mute">Not booked yet</span>}</dd>
            <dt>{e.deliveredAt ? "Report sent" : "Report due"}</dt>
            <dd>{e.deliveredAt ? <span className="num">{fmtFull(e.deliveredAt)}</span> : e.reportDue ? <Due date={e.reportDue} /> : <span className="mute">Not set</span>}</dd>
          </>
        )}
        <dt>Deal</dt>
        <dd>
          {d.deal ? (
            <>
              <span className="num">{d.deal.ref}</span>{" "}
              <span className={`tag ${HANDOVER_TAG[d.deal.handover].cls}`} title="The handover form sales fills in when the deal is won">
                {HANDOVER_TAG[d.deal.handover].label}
              </span>
            </>
          ) : (
            <span className="mute">Older project, no linked deal</span>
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
        Who&apos;s working on it
        <span className="count">{d.team.length}</span>
        <span className="aside">{d1(total)} days a week in total</span>
      </h2>
      {d.clashes.map((c) => (
        <p key={c.assignmentId} className="msg warn clash">
          <Warning weight="duotone" aria-hidden />
          <span>
            <b>Too much work:</b> {c.name} is booked for {d1(c.booked)} days in week {c.week}, but can only work {d1(c.capacity)}.{" "}
            <Link className="link" href="/bench">
              Check the Team schedule
            </Link>
          </span>
        </p>
      ))}
      {d.team.length === 0 ? (
        <div className="empty-state compact">
          <Illo name="team" size={110} />
          <b>Nobody booked yet</b>
          <p>{canManage ? "Book the people who'll do the work below. They'll appear on the Team schedule." : "The project lead books the team."}</p>
        </div>
      ) : (
        <ul>
          {d.team.map((a) => (
            <li key={a.id} className="panel-row">
              <span className={`av${a.role === "lead" ? "" : " sm"}`} aria-hidden>
                {initials(a.name)}
              </span>
              <div className="grow">
                <b>
                  {a.name} <span className={`tag ${a.role === "lead" ? "won" : "neutral"}`}>{ROLE_WORD[a.role] ?? a.role}</span>
                </b>
                <small>
                  Booked {d1(Number(a.daysPerWeek))} {Number(a.daysPerWeek) === 1 ? "day" : "days"} a week · {fmtDate(a.startDate)} – {fmtDate(a.endDate)}
                </small>
              </div>
              {canManage && <RemoveAssignment id={e.id} assignmentId={a.id} name={a.name} />}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        handoverOk ? (
          <details className="edit" open={d.team.length === 0}>
            <summary>Book someone onto this project</summary>
            <AddAssignmentForm id={e.id} people={d.delivery} defaults={{ start: defStart, end: defEnd }} />
          </details>
        ) : (
          <p className="msg info side-note">
            <Lock weight="duotone" aria-hidden />
            <span>
              You can book people once delivery accepts the <Term k="handover">handover form</Term> on deal {d.deal?.ref}.
            </span>
          </p>
        )
      ) : (
        <p className="small mute pad-x pad-b">Only the project lead or an admin can change who&apos;s booked.</p>
      )}
    </section>
  );
}

function ActualsPanel({ d }: { d: EngDetail }) {
  const { week } = d;
  const friday = new Date(week.today + "T12:00:00+05:00").getUTCDay() === 5;
  return (
    <section className="panel" aria-labelledby="act-h">
      <h2 className="panel-h" id="act-h">
        Confirm this week&apos;s days
        <span className="aside">
          Week {week.number} · {fmtDate(week.mon)} – {fmtDate(week.fri)}
        </span>
      </h2>
      {week.last && (
        <p className="msg ok side-note">
          <CheckCircle weight="duotone" aria-hidden />
          <span>
            Confirmed {fmtTime(week.last.at)}
            {week.last.by ? ` by ${week.last.by}` : ""}: {week.last.note.replace(/^Actuals W\d+:\s*/, "")}
          </span>
        </p>
      )}
      {week.actuals.length === 0 ? (
        <div className="empty-state compact">
          <Illo name="empty" size={100} />
          <b>Nobody booked this week</b>
          <p>When someone is booked on this project for this Monday to Friday, you confirm their real days here.</p>
        </div>
      ) : (
        <>
          <p className="small mute pad-x">
            {friday ? "It's Friday: confirm how many days each person really worked on this project." : "Each Friday, confirm how many days each person really worked. It's filled in from their booking; use − and + to change it."}
          </p>
          <ActualsForm id={d.e.id} week={week.number} rows={week.actuals} />
        </>
      )}
    </section>
  );
}

function HistoryPanel({ d }: { d: EngDetail }) {
  const type = d.e.type as EngType;
  return (
    <section className="panel" aria-labelledby="hist-h">
      <h2 className="panel-h light" id="hist-h">
        What&apos;s happened so far
      </h2>
      {d.history.length === 0 ? (
        <div className="empty-state compact">
          <b>No moves yet</b>
          <p>Every time the project moves to a new step, it&apos;s noted here with who did it.</p>
        </div>
      ) : (
        <ol className="timeline hist">
          {d.history.map((h) => (
            <li key={h.id}>
              <i className="dot" aria-hidden />
              <div>
                <b>{stepInfo(type, h.to).label}</b>
                <small>
                  {h.from ? `from ${stepInfo(type, h.from).label}` : "Project opened"}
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
   Status only (sales, or delivery not on the team). Never checks, scope or problems.
   --------------------------------------------------------------------------- */

function StatusOnly({ s, role }: { s: NonNullable<Awaited<ReturnType<typeof getEngagementStatus>>>; role: string }) {
  const type = s.type as EngType;
  const service = type === "soc" || type === "licence";
  const badge = statusBadge({ type, state: s.state, reportDue: s.reportDue, deliveredAt: s.deliveredAt, retestWindowDays: s.retestWindowDays, contractEnd: s.contractEnd });
  return (
    <div className="eng eng-detail">
      <FlashFromUrl messages={FLASH} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Projects</Link>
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
            <TypeChip type={type} />
            <span className="num ref-big">{s.ref}</span>
          </div>
          <StatusBadge badge={badge} big />
        </div>
      </div>
      <PageGuide
        id="engagement-status"
        title="How this project is going"
        art={<Illo name="shield" size={150} />}
        lead={
          <>
            A summary of the work we&apos;re doing for <b>{s.account}</b>: where it is, who leads it and the key dates.
          </>
        }
        points={[
          "The line of circles shows every step. Gold is where the project is now.",
          "Test details (what's tested, safety checks, problems found) stay with the project team to keep client information safe.",
        ]}
      />
      <Journey type={type} state={s.state} />
      <section className="panel status-card" aria-labelledby="st-h">
        <h2 className="panel-h" id="st-h">
          At a glance
        </h2>
        <dl className="dl">
          <dt>Right now</dt>
          <dd>
            <b>{stepInfo(type, s.state).label}</b>
          </dd>
          <dt>In charge</dt>
          <dd>{s.lead ?? <span className="mute">Nobody yet</span>}</dd>
          {service ? (
            <>
              <dt>Contract ends</dt>
              <dd>{s.contractEnd ? <Due date={s.contractEnd} /> : <span className="mute">Not set</span>}</dd>
            </>
          ) : (
            <>
              <dt>{type === "grc" ? "Work dates" : "Testing dates"}</dt>
              <dd className="num">{s.windowStart || s.windowEnd ? `${fmtDate(s.windowStart)} – ${fmtDate(s.windowEnd)}` : <span className="mute">Not booked yet</span>}</dd>
              <dt>{s.deliveredAt ? "Report sent" : "Report due"}</dt>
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
          <Lock weight="duotone" aria-hidden />
          <span>
            {role === "delivery"
              ? `You're not on this project's team, so what's tested, the safety checks and problems found are hidden. Ask ${s.lead ?? "the project lead"} to book you if you need them.`
              : "What's tested, the safety checks and problems found are only visible to the project's delivery team."}
          </span>
        </p>
      </section>
    </div>
  );
}
