import Link from "next/link";
import { AlertCircle, CheckCircle2, Download, LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { endSessionAction, signOutEverywhereAction } from "@/lib/actions/users";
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
  queryAudit,
} from "@/lib/data/watchtower";
import { ago, fmtTime } from "@/lib/format";
import "./watchtower.css";

export const metadata = { title: "Watchtower" };

const FAIL_LABEL: Record<string, string> = {
  "login.fail": "Wrong password",
  "mfa.fail": "Wrong 2FA code",
  "stepup.fail": "Step-up code failed",
  "login.locked": "Tried while locked",
  "login.rate_limited": "Rate limited",
};

const WT_MSG: Record<string, { tone: "ok" | "error"; text: string }> = {
  ended: { tone: "ok", text: "Session ended. That device is signed out on its next request." },
  ended_all: { tone: "ok", text: "Signed out everywhere. They need their password and a code to get back in." },
  self: { tone: "error", text: "That's your own session. Use Your account to sign out other devices." },
  missing: { tone: "error", text: "That session had already ended." },
};

export default async function WatchtowerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  requireCan(user, "watchtower");
  const sp = await searchParams;
  const f = parseAuditFilters(sp);
  const ready = sp.ready === "1";
  const wt = typeof sp.wt === "string" ? WT_MSG[sp.wt] : undefined;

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
  const exportHref = user.stepUpFresh
    ? `/watchtower/export${q ? `?${q}` : ""}`
    : `/step-up?next=${encodeURIComponent(`/watchtower?${auditQuery(f, { ready: 1 })}#audit`)}&why=${encodeURIComponent("Exporting the audit log")}`;

  const cover = posture.activeUsers ? Math.round((posture.enrolled / posture.activeUsers) * 100) : 100;
  const chainOk = posture.chain.brokenAt === null;

  // Group sessions by person for "Sign out everywhere".
  const byUser = new Map<string, typeof sessions>();
  for (const s of sessions) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);

  const filtered = Boolean(f.action || f.actor || f.from || f.to);
  const pageHref = (p: number) => `/watchtower?${auditQuery(f, { page: p })}#audit`;

  return (
    <>
      <div className="page-head">
        <h1>Watchtower</h1>
        <p className="sub">Who got in, who didn&apos;t, what left the building. The audit chain is re-checked on every load.</p>
        <div className="actions">
          <a className="btn dark" href={exportHref} rel="nofollow">
            <Download strokeWidth={1.75} aria-hidden />
            Export audit log
          </a>
        </div>
      </div>

      {wt && (
        <p className={`msg ${wt.tone} wt-msg`} role={wt.tone === "error" ? "alert" : "status"}>
          {wt.tone === "ok" ? <CheckCircle2 aria-hidden /> : <AlertCircle aria-hidden />}
          {wt.text}
        </p>
      )}
      {ready && user.stepUpFresh && (
        <p className="msg ok wt-msg" role="status">
          <CheckCircle2 aria-hidden />
          <span>
            Confirmed. Your export is ready:{" "}
            <a className="wt-link" href={`/watchtower/export${q ? `?${q}` : ""}`} rel="nofollow">
              download the audit log CSV
            </a>{" "}
            ({filtered ? "filtered as below" : "all entries"}, up to {EXPORT_CAP.toLocaleString("en-GB")} rows). The download is logged.
          </span>
        </p>
      )}

      {/* Posture */}
      <dl className="wt-figs" aria-label="Security posture">
        <div className={cover === 100 ? "good" : "warn"}>
          <dt>2FA coverage</dt>
          <dd>
            {posture.enrolled}
            <small>/{posture.activeUsers}</small>
          </dd>
          <span>{cover === 100 ? "Every active user enrolled" : `${cover}% · ${posture.activeUsers - posture.enrolled} still to enrol`}</span>
        </div>
        <div className={posture.failed24h >= 10 ? "bad" : ""}>
          <dt>Failed sign-ins · 24 h</dt>
          <dd>{posture.failed24h}</dd>
          <span>Password or 2FA code</span>
        </div>
        <div className={posture.failed7d >= 40 ? "bad" : ""}>
          <dt>Failed sign-ins · 7 d</dt>
          <dd>{posture.failed7d}</dd>
          <span>Password or 2FA code</span>
        </div>
        <div className={posture.locked ? "bad" : ""}>
          <dt>Locked now</dt>
          <dd>{posture.locked}</dd>
          <span>{posture.locked ? <Link href="/users">Unlock in People &amp; access</Link> : "No accounts locked"}</span>
        </div>
        <div>
          <dt>Active sessions</dt>
          <dd>{posture.sessions}</dd>
          <span>Signed in, seen in 30 min</span>
        </div>
        <div>
          <dt>Exports · 30 d</dt>
          <dd>{posture.exports30d}</dd>
          <span>Every export is logged</span>
        </div>
        <div className={posture.overrides30d ? "warn" : ""}>
          <dt>Gate overrides · 30 d</dt>
          <dd>{posture.overrides30d}</dd>
          <span>Admin, reason, step-up</span>
        </div>
        <div className={`wt-chain ${chainOk ? "good" : "bad"}`}>
          <dt>Audit chain</dt>
          <dd>
            {chainOk ? <ShieldCheck strokeWidth={1.75} aria-hidden /> : <ShieldAlert strokeWidth={1.75} aria-hidden />}
            {chainOk ? "Intact" : "BROKEN"}
          </dd>
          <span>
            {chainOk
              ? `${posture.chain.entries.toLocaleString("en-GB")} entries verified`
              : `at entry #${posture.chain.brokenAt} — preserve the database and escalate`}
          </span>
        </div>
      </dl>

      {/* Active sessions */}
      <section className="panel wt-block" id="sessions" aria-labelledby="wt-sessions">
        <div className="panel-h">
          <span id="wt-sessions">Active sessions</span>
          <span className="count">{sessions.length}</span>
          <span className="aside">Ending a session needs a fresh 2FA code</span>
        </div>
        {sessions.length === 0 ? (
          <div className="empty">
            <b>No one is signed in</b>
            Sessions appear here while someone is using the CRM and drop off after 30 idle minutes.
          </div>
        ) : (
          <div className="table-wrap wt-flat">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">IP</th>
                  <th scope="col">Device</th>
                  <th scope="col">Signed in</th>
                  <th scope="col">Last seen</th>
                  <th scope="col" className="r">
                    <span className="sr-only">Actions</span>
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
                                {first.email} · {first.role}
                              </small>
                            </>
                          ) : (
                            <small className="wt-cont">same person</small>
                          )}
                        </td>
                        <td className="nowrap num">{s.ip || "—"}</td>
                        <td className="nowrap" title={s.userAgent}>
                          {s.device}
                          {!s.mfaPassed && <span className="tag warn wt-gap">Pre-2FA</span>}
                        </td>
                        <td className="nowrap">{fmtTime(s.createdAt)}</td>
                        <td className="nowrap">{ago(s.lastSeenAt)}</td>
                        <td className="r nowrap">
                          {s.id === user.sessionId ? (
                            <span className="tag ok">This device</span>
                          ) : (
                            <form action={endSessionAction} className="wt-inline">
                              <input type="hidden" name="sessionId" value={s.id} />
                              <button className="btn sm">End session</button>
                            </form>
                          )}
                          {i === 0 && !isMe && (
                            <form action={signOutEverywhereAction} className="wt-inline">
                              <input type="hidden" name="userId" value={first.userId} />
                              <button className="btn sm danger">
                                <LogOut strokeWidth={1.75} aria-hidden />
                                Sign out everywhere{list.length > 1 ? ` (${list.length})` : ""}
                              </button>
                            </form>
                          )}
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
            <span id="wt-failed">Recent failed sign-ins</span>
            <span className="count">{failed.length}</span>
            <span className="aside">Latest 20</span>
          </div>
          {failed.length === 0 ? (
            <div className="empty">
              <b>No failed sign-ins on record</b>
              Wrong passwords, wrong codes, lockouts and rate limits will list here.
            </div>
          ) : (
            <div className="table-wrap wt-flat">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Email</th>
                    <th scope="col">IP</th>
                    <th scope="col">What happened</th>
                  </tr>
                </thead>
                <tbody>
                  {failed.map((r) => (
                    <tr key={r.id} className={r.action === "login.locked" || r.action === "login.rate_limited" ? "is-stalled" : undefined}>
                      <td className="nowrap">{fmtTime(r.at)}</td>
                      <td className="wt-break">{r.email || "—"}</td>
                      <td className="nowrap num">{r.ip || "—"}</td>
                      <td>
                        {FAIL_LABEL[r.action] ?? r.action}
                        {r.detail && <small>{r.detail}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Out-of-team findings views */}
        <section className="panel" aria-labelledby="wt-outside">
          <div className="panel-h">
            <span id="wt-outside">Findings viewed outside the team</span>
            <span className="count">{outside.length}</span>
            <span className="aside">Not assigned, not lead</span>
          </div>
          {outside.length === 0 ? (
            <div className="empty">
              <b>Every findings view came from the engagement team</b>
              A view by anyone not assigned to or leading that engagement shows here.
            </div>
          ) : (
            <div className="table-wrap wt-flat">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Who</th>
                    <th scope="col">Engagement</th>
                    <th scope="col">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {outside.map((r) => (
                    <tr key={r.id} className={r.role !== "admin" ? "is-stalled" : undefined}>
                      <td className="nowrap">{fmtTime(r.at)}</td>
                      <td>
                        <b>{r.name ?? r.email ?? "Unknown"}</b>
                        <small>
                          {r.role ?? "deleted user"}
                          {r.role && r.role !== "admin" ? " · not on this engagement" : ""}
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
                          <small>Engagement removed</small>
                        )}
                      </td>
                      <td className="nowrap num">{r.ip || "—"}</td>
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
          <span id="wt-overrides">Gate overrides</span>
          <span className="count">{overrides.length}</span>
          <span className="aside">Every override also shows on the Leak report</span>
        </div>
        {overrides.length === 0 ? (
          <div className="empty">
            <b>No gate has been overridden</b>
            Overrides need an admin, a written reason and a fresh code. Each one lands here.
          </div>
        ) : (
          <div className="table-wrap wt-flat">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Admin</th>
                  <th scope="col">Record</th>
                  <th scope="col">Reason and gate</th>
                </tr>
              </thead>
              <tbody>
                {overrides.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtTime(r.at)}</td>
                    <td className="wt-break">{r.email}</td>
                    <td className="nowrap">
                      {r.entityType === "engagement" && r.entityId ? (
                        <Link href={`/engagements/${r.entityId}`}>Engagement</Link>
                      ) : r.entityType === "deal" && r.entityId ? (
                        <Link href={`/deals/${r.entityId}`}>Deal</Link>
                      ) : (
                        (r.entityType ?? "—")
                      )}
                    </td>
                    <td className="wt-detail">{r.detail || <span className="mute">No reason recorded</span>}</td>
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
          <h2 id="wt-audit">Audit log</h2>
          <span>
            {log.total.toLocaleString("en-GB")} {filtered ? "matching" : ""} entries · append-only, hash-chained
          </span>
        </div>
        <form className="filters wt-filters" method="get" action="/watchtower" role="search" aria-label="Filter the audit log">
          <label className="field">
            <span>Action starts with</span>
            <input className="input" name="action" defaultValue={f.action} list="wt-actions" placeholder="login., user., export." maxLength={60} />
            <datalist id="wt-actions">
              {actions.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Actor email</span>
            <input className="input" name="actor" defaultValue={f.actor} placeholder="Part of an email" maxLength={120} />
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
            <button className="btn dark">Apply filters</button>
            {filtered && (
              <Link className="btn ghost" href="/watchtower#audit">
                Clear
              </Link>
            )}
          </div>
        </form>

        {log.rows.length === 0 ? (
          <div className="table-wrap">
            <div className="empty">
              <b>{filtered ? "No entries match these filters" : "The audit log is empty"}</b>
              {filtered ? "Widen the date range or shorten the action prefix." : "Every sign-in, change and export will be recorded here."}
            </div>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="tbl wt-audit">
                <thead>
                  <tr>
                    <th scope="col" className="r">
                      #
                    </th>
                    <th scope="col">Time</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Record</th>
                    <th scope="col">Fields</th>
                    <th scope="col">Detail</th>
                    <th scope="col">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {log.rows.map((r) => (
                    <tr key={r.id} className={/fail|locked|rate_limited/.test(r.action) ? "is-stalled" : undefined}>
                      <td className="r num mute">{r.id}</td>
                      <td className="nowrap">{fmtTime(r.at)}</td>
                      <td className="wt-break">{r.actorEmail ?? <span className="mute">system</span>}</td>
                      <td className="nowrap">
                        <code className="wt-code">{r.action}</code>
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
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="tbl-foot wt-pager" aria-label="Audit log pages">
              <span>
                Showing <b>{((f.page - 1) * AUDIT_PAGE + 1).toLocaleString("en-GB")}</b>–
                <b>{Math.min(f.page * AUDIT_PAGE, log.total).toLocaleString("en-GB")}</b> of <b>{log.total.toLocaleString("en-GB")}</b>
              </span>
              <span className="wt-pages">
                {f.page > 1 ? (
                  <Link className="btn sm" href={pageHref(f.page - 1)}>
                    Newer
                  </Link>
                ) : (
                  <span className="btn sm" aria-disabled="true">
                    Newer
                  </span>
                )}
                <span>
                  Page <b>{f.page}</b> of <b>{log.pages}</b>
                </span>
                {f.page < log.pages ? (
                  <Link className="btn sm" href={pageHref(f.page + 1)}>
                    Older
                  </Link>
                ) : (
                  <span className="btn sm" aria-disabled="true">
                    Older
                  </span>
                )}
              </span>
            </nav>
          </>
        )}
      </section>
    </>
  );
}
