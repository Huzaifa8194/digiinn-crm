import Link from "next/link";
import {
  CheckCircle,
  Desktop,
  DeviceMobile,
  DeviceTablet,
  DownloadSimple,
  LockKey,
  Password,
  ShieldCheck,
  ShieldWarning,
  Terminal,
  Users,
  WarningOctagon,
} from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import {
  auditActions,
  auditQuery,
  AUDIT_PAGE,
  EXPORT_CAP,
  getActiveSessions,
  getFailedLogins,
  getOutOfTeamFindingsViews,
  getOverrides,
  getPosture,
  parseAuditFilters,
  plainAction,
  queryAudit,
  type DeviceKind,
} from "@/lib/data/watchtower";
import { ago, fmtTime } from "@/lib/format";
import { PageGuide, Term, Visibility } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { EndSessionForm, ExportForm, SignOutEverywhereForm } from "./watch-forms";
import "./watchtower.css";

export const metadata = { title: "Security log" };

const FAIL_LABEL: Record<string, string> = {
  "login.fail": "Wrong password",
  "mfa.fail": "Wrong phone code",
  "stepup.fail": "Wrong code when confirming it's them",
  "login.locked": "Tried while locked out",
  "login.rate_limited": "Too many tries, slowed down",
};

const ROLE_WORD: Record<string, string> = { admin: "Admin", sales: "Sales", delivery: "Delivery" };

type Tone = "good" | "warn" | "bad" | "info";
const TONE_WORD: Record<Tone, string> = { good: "All good", warn: "Check this", bad: "Act now", info: "For your information" };

function Tile({
  tone,
  icon,
  label,
  figure,
  verdict,
  extra,
}: {
  tone: Tone;
  icon: React.ReactNode;
  label: string;
  figure: React.ReactNode;
  verdict: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <li className={`wt-tile ${tone}`}>
      <div className="wt-tile-top">
        <span className="wt-tile-icon" aria-hidden>
          {icon}
        </span>
        <span className="wt-tile-label">{label}</span>
        <span className={`wt-tone ${tone}`}>{TONE_WORD[tone]}</span>
      </div>
      <div className="wt-tile-fig num">{figure}</div>
      <p className="wt-tile-verdict">{verdict}</p>
      {extra && <p className="wt-tile-extra">{extra}</p>}
    </li>
  );
}

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const p = { size: 18, weight: "duotone" as const, "aria-hidden": true };
  if (kind === "phone") return <DeviceMobile {...p} />;
  if (kind === "tablet") return <DeviceTablet {...p} />;
  if (kind === "script") return <Terminal {...p} />;
  return <Desktop {...p} />;
}

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export default async function WatchtowerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  requireCan(user, "watchtower");
  const sp = await searchParams;
  const f = parseAuditFilters(sp);
  const ready = sp.ready === "1";

  const [posture, failed, sessions, outside, overrides, log, actions] = await Promise.all([
    getPosture(),
    getFailedLogins(20),
    getActiveSessions(),
    getOutOfTeamFindingsViews(25),
    getOverrides(20),
    queryAudit(f),
    auditActions(),
  ]);

  const q = auditQuery(f);
  const filterValues: Record<string, string> = {};
  if (f.action) filterValues.action = f.action;
  if (f.actor) filterValues.actor = f.actor;
  if (f.from) filterValues.from = f.from;
  if (f.to) filterValues.to = f.to;

  const missing = Math.max(0, posture.activeUsers - posture.enrolled);
  const chainOk = posture.chain.brokenAt === null;

  // Group sessions by person for "Sign out everywhere".
  const byUser = new Map<string, typeof sessions>();
  for (const s of sessions) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);

  const filtered = Boolean(f.action || f.actor || f.from || f.to);
  const pageHref = (p: number) => `/watchtower?${auditQuery(f, { page: p })}#audit`;

  return (
    <>
      <div className="page-head">
        <h1>Security log</h1>
        <p className="sub">
          Who signed in, who couldn&apos;t, and who downloaded what (Watchtower). Checked fresh every time you open this page.{" "}
          <Visibility>Only admins can see this page</Visibility>
        </p>
        <div className="actions">
          <ExportForm filters={filterValues} filtered={filtered} cap={EXPORT_CAP} fresh={user.stepUpFresh} />
        </div>
      </div>

      <PageGuide
        id="watchtower"
        title="What the security log is for"
        art={<Illo name="lock" size={150} />}
        lead="This page watches the doors of the CRM: who is signed in right now, who typed a wrong password, and every change anyone made. We hold sensitive client information, so it matters that only the right people get in."
        points={[
          "Green tiles mean all is well. Amber means take a look; red means act now.",
          "If a laptop or phone is lost, use Sign out everywhere next to that person.",
          "The activity record below lists every sign-in, change and download, and nobody can edit it.",
          "Downloading the activity record asks you to confirm it's you, and is itself recorded.",
        ]}
      />

      {ready && user.stepUpFresh && (
        <div className="msg ok wt-msg" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden />
          <span>
            Thanks, that was you. Your file is ready:{" "}
            <a className="wt-link" href={`/watchtower/export${q ? `?${q}` : ""}`} rel="nofollow">
              download the activity record (CSV)
            </a>{" "}
            ({filtered ? "only the entries matching your filters" : "every entry"}, up to {EXPORT_CAP.toLocaleString("en-GB")} rows). The
            download is recorded with your name.
          </span>
        </div>
      )}

      {/* Health */}
      <section className="wt-health" aria-label="Security health at a glance">
        <div className={`wt-chain ${chainOk ? "good" : "bad"}`} role={chainOk ? undefined : "alert"}>
          <span className="wt-chain-icon" aria-hidden>
            {chainOk ? <ShieldCheck size={38} weight="duotone" /> : <WarningOctagon size={38} weight="duotone" />}
          </span>
          <div>
            <h2>
              {chainOk
                ? "Activity record is intact — nobody has tampered with it"
                : `Activity record has been changed at entry #${posture.chain.brokenAt}`}
            </h2>
            <p>
              {chainOk ? (
                <>
                  We just re-checked all {posture.chain.entries.toLocaleString("en-GB")} entries of the{" "}
                  <Term k="audit">activity record</Term>. Each entry is sealed to the one before it, so any edit or deletion would show up here
                  in red.
                </>
              ) : (
                <>
                  Someone may have edited the <Term k="audit">activity record</Term> directly in the database. Don&apos;t delete or change
                  anything, keep the database as it is, and tell the owner straight away.
                </>
              )}
            </p>
          </div>
          <span className={`wt-tone ${chainOk ? "good" : "bad"}`}>{chainOk ? "All good" : "Act now"}</span>
        </div>

        <ul className="wt-tiles">
          <Tile
            tone={missing === 0 ? "good" : "warn"}
            icon={<DeviceMobile size={22} weight="duotone" />}
            label="Phone sign-in (two-step)"
            figure={
              <>
                {posture.enrolled}
                <small> of {posture.activeUsers}</small>
              </>
            }
            verdict={
              missing === 0
                ? "Everyone has phone sign-in turned on."
                : `${missing === 1 ? "1 person hasn't" : `${missing} people haven't`} set up their phone yet.`
            }
            extra={
              missing === 0 ? (
                "A stolen password alone can't get anyone in."
              ) : (
                <>
                  They&apos;re asked to at their next sign-in. <Link href="/users">See who in People &amp; access</Link>
                </>
              )
            }
          />
          <Tile
            tone={posture.failed24h === 0 ? "good" : posture.failed24h >= 10 ? "bad" : "info"}
            icon={<Password size={22} weight="duotone" />}
            label="Wrong passwords or codes"
            figure={
              <>
                {posture.failed24h}
                <small> today</small>
              </>
            }
            verdict={
              posture.failed24h === 0
                ? "No wrong passwords or codes in the last day."
                : posture.failed24h >= 10
                  ? `${posture.failed24h} wrong tries in the last day. Someone may be guessing; check the list below.`
                  : `${posture.failed24h} wrong ${posture.failed24h === 1 ? "try" : "tries"} in the last day. A few typos are normal.`
            }
            extra={`${posture.failed7d} in the last 7 days.`}
          />
          <Tile
            tone={posture.locked ? "bad" : "good"}
            icon={<LockKey size={22} weight="duotone" />}
            label="Locked out"
            figure={posture.locked}
            verdict={
              posture.locked
                ? `${people(posture.locked)} ${posture.locked === 1 ? "is" : "are"} locked out after too many wrong tries.`
                : "Nobody is locked out."
            }
            extra={
              posture.locked ? (
                <>
                  Check it&apos;s really them, then <Link href="/users">unlock in People &amp; access</Link>
                </>
              ) : (
                "After several wrong tries the CRM locks the account for a while."
              )
            }
          />
          <Tile
            tone="info"
            icon={<Users size={22} weight="duotone" />}
            label="Signed in right now"
            figure={posture.sessions}
            verdict={
              posture.sessions === 1 ? "1 device is using the CRM right now." : `${posture.sessions} devices are using the CRM right now.`
            }
            extra="Anyone idle for 30 minutes is signed out automatically."
          />
          <Tile
            tone={posture.exports30d ? "info" : "good"}
            icon={<DownloadSimple size={22} weight="duotone" />}
            label="Data downloads (30 days)"
            figure={posture.exports30d}
            verdict={
              posture.exports30d
                ? `${posture.exports30d} ${posture.exports30d === 1 ? "download" : "downloads"} in the last 30 days.`
                : "No data was downloaded in the last 30 days."
            }
            extra="Every download is recorded with who and when."
          />
          <Tile
            tone={posture.overrides30d ? "warn" : "good"}
            icon={<ShieldWarning size={22} weight="duotone" />}
            label="Safety checks skipped (30 days)"
            figure={posture.overrides30d}
            verdict={
              posture.overrides30d
                ? `An admin skipped a safety check ${posture.overrides30d === 1 ? "once" : `${posture.overrides30d} times`}.`
                : "No safety check was skipped."
            }
            extra={
              posture.overrides30d
                ? "Each one needed a written reason; read them below."
                : "Skipping one needs an admin, a written reason and a fresh phone code."
            }
          />
        </ul>
      </section>

      {/* Active sessions */}
      <section className="panel wt-block" id="sessions" aria-labelledby="wt-sessions">
        <div className="panel-h">
          <span id="wt-sessions">Who&apos;s signed in right now</span>
          <span className="count">{sessions.length}</span>
          <span className="aside">
            <Visibility>Admins only</Visibility>
          </span>
        </div>
        <p className="wt-desc">
          Every device using the CRM at the moment. If a device is lost or something looks wrong, sign it out; the person just signs in
          again. Each one asks you to <Term k="stepUp">confirm it&apos;s you</Term> first.
        </p>
        {sessions.length === 0 ? (
          <div className="empty-state">
            <Illo name="people" size={120} />
            <b>Nobody else is signed in</b>
            <p>People appear here while they use the CRM, and drop off after 30 minutes without activity.</p>
          </div>
        ) : (
          <div className="table-wrap wt-flat">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Device</th>
                  <th scope="col">Internet address (IP)</th>
                  <th scope="col">Signed in at</th>
                  <th scope="col">Last active</th>
                  <th scope="col" className="r">
                    <span className="sr-only">What you can do</span>
                  </th>
                </tr>
              </thead>
              {[...byUser.values()].map((list) => {
                const first = list[0];
                const isMe = first.userId === user.id;
                return (
                  <tbody key={first.userId} className="wt-group">
                    {list.map((s, i) => (
                      <tr key={s.id}>
                        <td>
                          {i === 0 ? (
                            <>
                              <b>
                                {first.name} {isMe && <span className="tag neutral">You</span>}
                              </b>
                              <small>
                                {first.email} · {ROLE_WORD[first.role] ?? first.role}
                              </small>
                            </>
                          ) : (
                            <small className="wt-cont">same person, another device</small>
                          )}
                        </td>
                        <td className="nowrap" title={s.userAgent}>
                          <span className="wt-device">
                            <DeviceIcon kind={s.kind} />
                            {s.device}
                          </span>
                          {!s.mfaPassed && (
                            <span className="tag warn wt-gap" title="They typed the right password but haven't entered the phone code yet.">
                              Phone code not entered yet
                            </span>
                          )}
                        </td>
                        <td className="nowrap num">{s.ip || "Unknown"}</td>
                        <td className="nowrap">{fmtTime(s.createdAt)}</td>
                        <td className="nowrap">{ago(s.lastSeenAt)}</td>
                        <td className="r nowrap">
                          {s.id === user.sessionId ? (
                            <span className="tag ok">This device (you)</span>
                          ) : (
                            <EndSessionForm sessionId={s.id} name={first.name} device={s.device} />
                          )}
                          {i === 0 && !isMe && <SignOutEverywhereForm userId={first.userId} name={first.name} count={list.length} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </div>
        )}
      </section>

      <div className="grid-halves wt-block">
        {/* Failed sign-ins */}
        <section className="panel" aria-labelledby="wt-failed">
          <div className="panel-h">
            <span id="wt-failed">Failed sign-in attempts</span>
            <span className="count">{failed.length}</span>
            <span className="aside">Latest 20</span>
          </div>
          <p className="wt-desc">
            Wrong passwords and codes. One or two are usually typos; many for the same email in a short time may mean someone is guessing.
          </p>
          {failed.length === 0 ? (
            <div className="empty-state">
              <Illo name="allclear" size={120} />
              <b>No failed sign-ins</b>
              <p>Wrong passwords, wrong phone codes and lock-outs will be listed here as they happen.</p>
            </div>
          ) : (
            <div className="table-wrap wt-flat">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Email they typed</th>
                    <th scope="col">Internet address</th>
                    <th scope="col">What happened</th>
                  </tr>
                </thead>
                <tbody>
                  {failed.map((r) => {
                    const serious = r.action === "login.locked" || r.action === "login.rate_limited";
                    return (
                      <tr key={r.id} className={serious ? "is-stalled" : undefined}>
                        <td className="nowrap">{fmtTime(r.at)}</td>
                        <td className="wt-break">{r.email || "Not given"}</td>
                        <td className="nowrap num">{r.ip || "Unknown"}</td>
                        <td>
                          <span className={`wt-what${serious ? " serious" : ""}`}>
                            <i aria-hidden />
                            {FAIL_LABEL[r.action] ?? plainAction(r.action)}
                          </span>
                          {r.detail && <small>{r.detail}</small>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Out-of-team findings views */}
        <section className="panel" aria-labelledby="wt-outside">
          <div className="panel-h">
            <span id="wt-outside">Security problems seen by someone outside the project</span>
            <span className="count">{outside.length}</span>
            <span className="aside">
              <Visibility>Admins only</Visibility>
            </span>
          </div>
          <p className="wt-desc">
            Each client&apos;s <Term k="finding">security problems found</Term> should only be opened by the people working on that project.
            Anyone else who looks shows up here.
          </p>
          {outside.length === 0 ? (
            <div className="empty-state">
              <Illo name="allclear" size={120} />
              <b>Only the project teams have looked</b>
              <p>If someone not on a project opens its security problems, their name appears here so you can ask why.</p>
            </div>
          ) : (
            <div className="table-wrap wt-flat">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Who looked</th>
                    <th scope="col">Which project</th>
                    <th scope="col">Internet address</th>
                  </tr>
                </thead>
                <tbody>
                  {outside.map((r) => (
                    <tr key={r.id} className={r.role !== "admin" ? "is-stalled" : undefined}>
                      <td className="nowrap">{fmtTime(r.at)}</td>
                      <td>
                        <b>{r.name ?? r.email ?? "Unknown"}</b>
                        <small>
                          {r.role ? (ROLE_WORD[r.role] ?? r.role) : "Person since removed"}
                          {r.role && r.role !== "admin" ? " · not on this project" : r.role === "admin" ? " · admins may look" : ""}
                        </small>
                      </td>
                      <td>
                        {r.engagementId ? (
                          <>
                            <Link href={`/engagements/${r.engagementId}`}>
                              <b>{r.ref}</b>
                            </Link>
                            <small>
                              {r.account} · {r.title}
                            </small>
                          </>
                        ) : (
                          <small>Project since removed</small>
                        )}
                      </td>
                      <td className="nowrap num">{r.ip || "Unknown"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Overrides */}
      <section className="panel wt-block" aria-labelledby="wt-overrides">
        <div className="panel-h">
          <span id="wt-overrides">Safety checks skipped (overrides)</span>
          <span className="count">{overrides.length}</span>
          <span className="aside">Also listed on the Leak report</span>
        </div>
        <p className="wt-desc">
          Some steps, like the <Term k="goNoGo">ready-to-test check</Term> or the <Term k="handover">handover</Term>, can only be skipped by
          an admin with a written reason. Every time it happens, it&apos;s listed here.
        </p>
        {overrides.length === 0 ? (
          <div className="empty-state">
            <Illo name="allclear" size={120} />
            <b>No safety check has been skipped</b>
            <p>Every deal and project went through its checks the normal way.</p>
          </div>
        ) : (
          <div className="table-wrap wt-flat">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Admin who skipped it</th>
                  <th scope="col">On which record</th>
                  <th scope="col">Reason they gave</th>
                </tr>
              </thead>
              <tbody>
                {overrides.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtTime(r.at)}</td>
                    <td className="wt-break">{r.email}</td>
                    <td className="nowrap">
                      {r.entityType === "engagement" && r.entityId ? (
                        <Link href={`/engagements/${r.entityId}`}>A project</Link>
                      ) : r.entityType === "deal" && r.entityId ? (
                        <Link href={`/deals/${r.entityId}`}>A deal</Link>
                      ) : (
                        (r.entityType ?? "Unknown")
                      )}
                    </td>
                    <td className="wt-detail">{r.detail || <span className="mute">No reason was recorded</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Audit log */}
      <section className="wt-block" id="audit" aria-labelledby="wt-audit">
        <div className="section-h">
          <h2 id="wt-audit">
            Activity record (<Term k="audit">audit log</Term>)
          </h2>
          <span>
            {log.total.toLocaleString("en-GB")} {filtered ? "matching " : ""}
            {log.total === 1 ? "entry" : "entries"} · can only be added to, never edited
          </span>
        </div>
        <p className="wt-desc wt-desc-flat">
          Every sign-in, change and download, newest first. Use the boxes below to find something specific, such as everything one person
          did last week.
        </p>
        <form className="filters wt-filters" method="get" action="/watchtower" role="search" aria-label="Search the activity record">
          <label className="field">
            <span>Kind of activity</span>
            <input className="input" name="action" defaultValue={f.action} list="wt-actions" placeholder="e.g. login, user, export" maxLength={60} />
            <datalist id="wt-actions">
              {actions.map((a) => (
                <option key={a} value={a}>
                  {plainAction(a)}
                </option>
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Person&apos;s email</span>
            <input className="input" name="actor" defaultValue={f.actor} placeholder="Part of an email is fine" maxLength={120} />
          </label>
          <label className="field">
            <span>From</span>
            <input className="input" type="date" name="from" defaultValue={f.from} />
          </label>
          <label className="field">
            <span>To</span>
            <input className="input" type="date" name="to" defaultValue={f.to} />
          </label>
          <div className="wt-filter-actions">
            <button className="btn dark">Show matching entries</button>
            {filtered && (
              <Link className="btn ghost" href="/watchtower#audit">
                Show everything
              </Link>
            )}
          </div>
        </form>

        {log.rows.length === 0 ? (
          <div className="table-wrap">
            <div className="empty-state">
              <Illo name="empty" size={120} />
              <b>{filtered ? "Nothing matches these filters" : "Nothing has been recorded yet"}</b>
              <p>
                {filtered
                  ? "Try a wider date range, a shorter kind of activity (like “login”), or part of the email."
                  : "Every sign-in, change and download will be recorded here, permanently."}
              </p>
              {filtered && (
                <Link className="btn" href="/watchtower#audit">
                  Show everything
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="tbl wt-audit">
                <thead>
                  <tr>
                    <th scope="col" className="r">
                      No.
                    </th>
                    <th scope="col">When</th>
                    <th scope="col">Who</th>
                    <th scope="col">What they did</th>
                    <th scope="col">On what</th>
                    <th scope="col">What changed</th>
                    <th scope="col">Details</th>
                    <th scope="col">Internet address</th>
                  </tr>
                </thead>
                <tbody>
                  {log.rows.map((r) => {
                    const bad = /fail|locked|rate_limited|denied/.test(r.action);
                    return (
                      <tr key={r.id} className={bad ? "is-stalled" : undefined}>
                        <td className="r num mute">{r.id}</td>
                        <td className="nowrap">{fmtTime(r.at)}</td>
                        <td className="wt-break">{r.actorEmail ?? <span className="mute">The CRM itself</span>}</td>
                        <td>
                          <span className={`wt-what${bad ? " serious" : ""}`}>
                            <i aria-hidden />
                            {plainAction(r.action)}
                          </span>
                          <code className="wt-code" title="The technical name for this activity, useful for searching">
                            {r.action}
                          </code>
                        </td>
                        <td className="nowrap small">
                          {r.entityType ? (
                            <>
                              {r.entityType}
                              {r.entityId && <small title={r.entityId}>{r.entityId.slice(0, 8)}</small>}
                            </>
                          ) : (
                            <span className="mute">—</span>
                          )}
                        </td>
                        <td className="small">{r.fields.length ? r.fields.join(", ") : <span className="mute">—</span>}</td>
                        <td className="wt-detail">{r.detail || <span className="mute">—</span>}</td>
                        <td className="nowrap num">{r.ip || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <nav className="tbl-foot wt-pager" aria-label="Activity record pages">
              <span>
                Showing <b>{((f.page - 1) * AUDIT_PAGE + 1).toLocaleString("en-GB")}</b>–
                <b>{Math.min(f.page * AUDIT_PAGE, log.total).toLocaleString("en-GB")}</b> of <b>{log.total.toLocaleString("en-GB")}</b>
              </span>
              <span className="wt-pages">
                {f.page > 1 ? (
                  <Link className="btn sm" href={pageHref(f.page - 1)}>
                    Newer entries
                  </Link>
                ) : (
                  <span className="small mute">You&apos;re on the newest page</span>
                )}
                <span>
                  Page <b>{f.page}</b> of <b>{log.pages}</b>
                </span>
                {f.page < log.pages ? (
                  <Link className="btn sm" href={pageHref(f.page + 1)}>
                    Older entries
                  </Link>
                ) : (
                  <span className="small mute">No older entries</span>
                )}
              </span>
            </nav>
          </>
        )}
      </section>
    </>
  );
}
