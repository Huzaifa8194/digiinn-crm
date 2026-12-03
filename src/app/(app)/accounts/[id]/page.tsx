import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { activePeople, CONTACT_ROLES, getAccountDetail, KIND_NAME, ROLE_LABEL, type AccountDetail } from "@/lib/data/accounts";
import {
  logAccountTouchAction,
  saveContactAction,
  updateAccountAction,
  updateHealthAction,
  updateNextStepAction,
} from "@/lib/actions/accounts";
import { BALLS, THREAD, THREAD_LABEL, type Ball, type Line } from "@/lib/stages";
import { fmtDate, fmtTime, money, short, toPkr } from "@/lib/format";
import { BallLegend, BallMark, Due, LineChip, Over } from "@/components/marks";
import { ActionForm, SheetForm } from "../../leads/_ui/form-kit";
import "../../leads/_ui/kit.css";
import "../accounts.css";

export const metadata = { title: "Account" };

const ENG_TYPE: Record<string, string> = { pentest: "Pentest", redteam: "Red team", grc: "GRC audit", soc: "Managed SOC", licence: "Product licence" };
const HEALTH_LABEL = { green: "Green", amber: "Amber", red: "Red" } as const;

type Contact = NonNullable<AccountDetail["contacts"]>[number];

function ContactFields({ c, accountId }: { c?: Contact; accountId: string }) {
  return (
    <>
      <input type="hidden" name="accountId" value={accountId} />
      {c && <input type="hidden" name="contactId" value={c.id} />}
      <div className="form-grid">
        <label className="field">
          <span>Name</span>
          <input className="input" name="name" defaultValue={c?.name} required minLength={2} maxLength={120} />
        </label>
        <label className="field">
          <span>Title</span>
          <input className="input" name="title" defaultValue={c?.title} maxLength={120} placeholder="CISO, IT Manager…" />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" defaultValue={c?.email} maxLength={254} />
        </label>
        <label className="field">
          <span>Phone</span>
          <input className="input" type="tel" name="phone" defaultValue={c?.phone} maxLength={40} />
        </label>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ marginBottom: 8 }}>
          Roles on engagements
        </legend>
        <div className="checks">
          {CONTACT_ROLES.map((r) => (
            <label key={r} className="check">
              <input type="checkbox" name="roles" value={r} defaultChecked={c?.roles.includes(r)} />
              {ROLE_LABEL[r]}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  requireCan(user, "accounts");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await getAccountDetail({ id: user.id, role: user.role }, id);
  if (!d) notFound();
  const a = d.account;
  const salesSide = user.role === "admin" || user.role === "sales";
  const canHealth = salesSide || a.ownerId === user.id;
  const canContacts = can(user.role, "contactsAll");
  const people = salesSide ? await activePeople() : [];
  const sellers = people.filter((p) => p.role !== "delivery");
  const where = [a.city, a.country].filter(Boolean).join(", ");
  const openPkr = d.openDeals.reduce((s, x) => s + toPkr(x.value, x.fxRate), 0);

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/accounts">Accounts</Link>
        <span aria-hidden>/</span>
        <span>{a.name}</span>
      </nav>
      <div className="page-head">
        <h1>{a.name}</h1>
        <div className="sub acc-head-tags">
          <span className={`acc-kind ${a.kind}`}>{KIND_NAME[a.kind]}</span>
          <span className={`health ${a.health}`}>{HEALTH_LABEL[a.health]} health</span>
          <span>{[a.industry, where].filter(Boolean).join(" · ")}</span>
          {a.website && <span className="mute">{a.website}</span>}
        </div>
        <div className="actions">
          {salesSide && (
            <SheetForm
              trigger={
                <>
                  <Pencil aria-hidden strokeWidth={1.75} />
                  Edit account
                </>
              }
              triggerTone=""
              title={`Edit ${a.name}`}
              action={updateAccountAction}
              submit="Save account"
              tone="primary"
            >
              <input type="hidden" name="id" value={a.id} />
              <div className="form-grid">
                <label className="field full">
                  <span>Name</span>
                  <input className="input" name="name" defaultValue={a.name} required minLength={2} maxLength={160} />
                </label>
                <label className="field">
                  <span>Kind</span>
                  <select className="select" name="kind" defaultValue={a.kind}>
                    <option value="client">Client</option>
                    <option value="prospect">Prospect</option>
                    <option value="partner">Partner</option>
                  </select>
                </label>
                <label className="field">
                  <span>Industry</span>
                  <input className="input" name="industry" defaultValue={a.industry} maxLength={80} />
                </label>
                <label className="field">
                  <span>City</span>
                  <input className="input" name="city" defaultValue={a.city} maxLength={80} />
                </label>
                <label className="field">
                  <span>Country</span>
                  <input className="input" name="country" defaultValue={a.country} maxLength={80} />
                </label>
                <label className="field full">
                  <span>Website</span>
                  <input className="input" name="website" defaultValue={a.website} maxLength={200} />
                </label>
                <label className="field">
                  <span>Account manager</span>
                  <select className="select" name="ownerId" defaultValue={a.ownerId ?? ""}>
                    <option value="">None yet</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Sales owner</span>
                  <select className="select" name="salesOwnerId" defaultValue={a.salesOwnerId ?? ""}>
                    <option value="">None</option>
                    {sellers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field full">
                  <span>Next step</span>
                  <input className="input" name="nextStep" defaultValue={a.nextStep} maxLength={300} />
                </label>
                <label className="field">
                  <span>Next step due</span>
                  <input className="input" type="date" name="nextStepDue" defaultValue={a.nextStepDue ?? ""} />
                </label>
                <label className="field">
                  <span>Renewal date</span>
                  <input className="input" type="date" name="renewalDate" defaultValue={a.renewalDate ?? ""} />
                </label>
                <label className="field">
                  <span>Next audit framework</span>
                  <input className="input" name="nextAuditFramework" defaultValue={a.nextAuditFramework ?? ""} maxLength={80} placeholder="ISO 27001, PCI DSS 4.0, SBP ETGRMF…" />
                </label>
                <label className="field">
                  <span>Next audit date</span>
                  <input className="input" type="date" name="nextAuditDate" defaultValue={a.nextAuditDate ?? ""} />
                </label>
                <label className="field">
                  <span>Partner tier (partners)</span>
                  <input className="input" name="partnerTier" defaultValue={a.partnerTier ?? ""} maxLength={40} placeholder="Registered, Silver, Gold" />
                </label>
                <label className="field">
                  <span>Partner territory (partners)</span>
                  <input className="input" name="partnerTerritory" defaultValue={a.partnerTerritory ?? ""} maxLength={120} />
                </label>
              </div>
            </SheetForm>
          )}
          <SheetForm
            trigger="Log a touch"
            triggerTone="primary"
            title="Log a touch"
            intro="A touch on the account itself. Touches on a deal are logged on the deal."
            action={logAccountTouchAction}
            submit="Log touch"
            pending="Logging…"
            tone="primary"
            resetOnOk
          >
            <input type="hidden" name="accountId" value={a.id} />
            <div className="form-grid">
              <label className="field">
                <span>What happened</span>
                <select className="select" name="kind" defaultValue="call">
                  <option value="call">Call</option>
                  <option value="email">Email</option>
                  <option value="meeting">Meeting</option>
                  <option value="note">Internal note</option>
                </select>
              </label>
              <label className="field">
                <span>Ball (this over)</span>
                <select className="select" name="ball" defaultValue="1">
                  <option value="">No ball</option>
                  {(Object.keys(BALLS) as Ball[]).map((b) => (
                    <option key={b} value={b}>
                      {b === "." ? "•" : b} · {BALLS[b].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field full">
                <span>Note</span>
                <textarea className="textarea" name="note" required minLength={2} maxLength={500} placeholder="Quarterly check-in with the CISO; wants SOC report in Urdu and English" />
              </label>
            </div>
          </SheetForm>
        </div>
      </div>

      {/* Fixed furniture: owner · renewal · next step, always first, always in this order. */}
      <div className="furniture acc-furniture" role="group" aria-label="Owner, renewal and next step">
        <div>
          <span className="label">Owner</span>
          <b>{d.ownerName ?? d.salesOwnerName ?? "Nobody — assign one"}</b>
          <span className="small mute">
            {d.ownerName ? `Account manager${d.salesOwnerName ? ` · sales: ${d.salesOwnerName}` : ""}` : d.salesOwnerName ? "Sales owner · no AM yet" : ""}
          </span>
        </div>
        <div>
          <span className="label">Renewal</span>
          <div className="fx">
            <b>{a.renewalDate ? fmtDate(a.renewalDate) : "No renewal date"}</b>
            {a.renewalDate && <Due date={a.renewalDate} />}
          </div>
        </div>
        <div>
          <span className="label">Next step</span>
          <div className="fx">
            <b title={a.nextStep || undefined}>{a.nextStep || "No next step set"}</b>
            {a.nextStepDue && <Due date={a.nextStepDue} />}
          </div>
          {salesSide && (
            <div className="edit">
              <SheetForm trigger={a.nextStep ? "Change next step" : "Set next step"} triggerTone="sm ghost" title="Next step" action={updateNextStepAction} submit="Save next step" tone="primary">
                <input type="hidden" name="id" value={a.id} />
                <label className="field">
                  <span>Next step</span>
                  <input className="input" name="nextStep" defaultValue={a.nextStep} required minLength={3} maxLength={300} placeholder="Renewal call with the CIO" />
                </label>
                <label className="field">
                  <span>Due</span>
                  <input className="input" type="date" name="nextStepDue" defaultValue={a.nextStepDue ?? ""} />
                </label>
              </SheetForm>
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="stack">
          <section className="panel" aria-labelledby="thr-h">
            <h2 className="panel-h" id="thr-h">
              The thread<span className="aside">SIGNAL → RENEW</span>
            </h2>
            <div className="thread-wrap">
              <ol className="thread" aria-label="Where this account sits">
                {THREAD.map((t, i) => (
                  <li key={t} className={d.thread ? (i < d.thread.idx ? "done" : i === d.thread.idx ? "now" : "") : ""} aria-current={d.thread?.idx === i ? "step" : undefined}>
                    {THREAD_LABEL[t]}
                  </li>
                ))}
              </ol>
              <p className="thread-cap">
                {d.thread ? (
                  <>
                    Furthest live record: <b>{d.thread.label}</b>
                  </>
                ) : (
                  "No deals or engagements yet. The thread starts with the first deal."
                )}
              </p>
              <div className="row" style={{ marginTop: 12, gap: 12 }}>
                <span className="label">This over</span>
                <Over balls={d.balls} />
                <BallLegend />
              </div>
            </div>
          </section>

          <section className="panel" aria-labelledby="deals-h">
            <h2 className="panel-h" id="deals-h">
              Open deals<span className="count">{d.openDeals.length}</span>
              {d.openDeals.length > 0 && <span className="aside">PKR {short(openPkr)} OPEN</span>}
            </h2>
            {d.openDeals.length === 0 ? (
              <div className="empty">
                <b>No open deals</b>
                {salesSide ? (
                  <>
                    Open one from{" "}
                    <Link className="link" href="/pipeline">
                      Pipeline
                    </Link>{" "}
                    or convert a website lead for this company.
                  </>
                ) : (
                  "Sales opens deals here when there is new work to scope."
                )}
              </div>
            ) : (
              d.openDeals.map((x) => (
                <div key={x.id} className="deal-row">
                  <div className="t">
                    <Link className="cover" href={`/deals/${x.id}`}>
                      <b>
                        <span className="num mute">{x.ref}</span> {x.title}
                      </b>
                    </Link>
                    <small className="row" style={{ gap: 8 }}>
                      <LineChip line={x.line as Line} product={x.product} />
                      <span>{x.stage}</span>
                      {x.ownerName && <span>· {x.ownerName}</span>}
                    </small>
                  </div>
                  <div className="v">
                    <span className="money">{money(x.value, x.currency)}</span>
                    {x.currency !== "PKR" && <small className="small mute">≈ PKR {short(toPkr(x.value, x.fxRate))}</small>}
                  </div>
                  <div className="ns">
                    <span className="mute">Next:</span>
                    <span>{x.nextStep || <span className="mute">none set</span>}</span>
                    {x.nextStepDue && <Due date={x.nextStepDue} />}
                    <Over balls={x.balls} />
                  </div>
                </div>
              ))
            )}
            {d.closedDeals.length > 0 && (
              <p className="small mute" style={{ padding: "8px 12px", borderTop: "1px solid var(--rule-2)" }}>
                Plus {d.closedDeals.filter((x) => x.stage === "Won").length} won and {d.closedDeals.filter((x) => x.stage === "Lost").length} lost.
              </p>
            )}
          </section>

          <section className="panel" aria-labelledby="eng-h">
            <h2 className="panel-h" id="eng-h">
              Engagements<span className="count">{d.engagements.length}</span>
              {user.role === "sales" && <span className="aside">STATUS ONLY</span>}
            </h2>
            {d.engagements.length === 0 ? (
              <div className="empty">
                <b>No engagements</b>
                An engagement opens when Delivery accepts the handover packet of a won deal.
              </div>
            ) : (
              <div className="table-wrap" style={{ border: 0, borderRadius: 0 }}>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Engagement</th>
                      <th>State</th>
                      {user.role !== "sales" && <th>Window</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {d.engagements.map((e) => (
                      <tr key={e.id} className={e.canOpen ? "row-link" : undefined}>
                        <td className="nowrap">
                          {e.canOpen ? (
                            <Link className="cover num" href={`/engagements/${e.id}`}>
                              {e.ref}
                            </Link>
                          ) : (
                            <span className="num">{e.ref}</span>
                          )}
                        </td>
                        <td className="who">
                          <b>{e.title}</b>
                          <small>
                            {ENG_TYPE[e.type] ?? e.type}
                            {user.role !== "sales" && e.leadName ? ` · lead ${e.leadName}` : ""}
                          </small>
                        </td>
                        <td>
                          <span className={`tag ${e.state === "Testing live" ? "live" : e.state === "At risk" ? "stalled" : e.state === "Closed" ? "neutral" : "ok"}`}>{e.state}</span>
                        </td>
                        {user.role !== "sales" && (
                          <td className="nowrap small">
                            {e.windowStart || e.windowEnd ? `${fmtDate(e.windowStart)} – ${fmtDate(e.windowEnd)}` : <span className="mute">—</span>}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="tl-h">
            <h2 className="panel-h light" id="tl-h">
              Activity<span className="aside">TOUCHES AND STAGE CHANGES</span>
            </h2>
            {d.activity.length === 0 ? (
              <div className="empty">
                <b>Nothing logged yet</b>
                Log a touch after every call, email or meeting; it fills this account&apos;s over.
              </div>
            ) : (
              <ol className="timeline acc-tl">
                {d.activity.map((x, i) => (
                  <li key={i}>
                    <span className="glyph" aria-hidden>
                      {x.ball ? <BallMark ball={x.ball} /> : x.kind === "stage" ? <i className="stage-mark" /> : <i className="note-mark" />}
                    </span>
                    <div>
                      <b>{x.title}</b>
                      {x.ref && <span className="ref">{x.ref}</span>}
                      {x.ball && <span className="sr-only"> ({BALLS[x.ball].label})</span>}
                      {x.note && <p>{x.note}</p>}
                      {x.by && <small className="small mute">{x.by}</small>}
                    </div>
                    <time dateTime={x.at.toISOString()}>{fmtTime(x.at)}</time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="side-col">
          <section className="panel" aria-labelledby="hl-h">
            <h2 className="panel-h" id="hl-h">
              Health
            </h2>
            <div className="panel-b">
              <span className={`health ${a.health}`}>{HEALTH_LABEL[a.health]}</span>
              <p className="health-note">{a.healthNote || (a.health === "green" ? "No concerns noted." : "No note yet.")}</p>
              {canHealth && (
                <ActionForm action={updateHealthAction} submit="Save health" tone="sm" className="panel-form" inline>
                  <input type="hidden" name="id" value={a.id} />
                  <div className="seg seg-radio" role="radiogroup" aria-label="Health">
                    {(["green", "amber", "red"] as const).map((h) => (
                      <label key={h}>
                        <input type="radio" name="health" value={h} defaultChecked={a.health === h} />
                        {HEALTH_LABEL[h]}
                      </label>
                    ))}
                  </div>
                  <label className="field">
                    <span>Why (required for amber or red)</span>
                    <textarea className="textarea" name="healthNote" defaultValue={a.healthNote} maxLength={300} rows={2} />
                  </label>
                </ActionForm>
              )}
            </div>
          </section>

          <section className="panel" aria-labelledby="ren-h">
            <h2 className="panel-h light" id="ren-h">
              Renewal &amp; audits
            </h2>
            <dl className="dl">
              <dt>Renewal</dt>
              <dd>{a.renewalDate ? <Due date={a.renewalDate} /> : <span className="mute">Not set</span>}</dd>
              <dt>Next audit</dt>
              <dd>
                {a.nextAuditFramework || a.nextAuditDate ? (
                  <>
                    {a.nextAuditFramework ?? "Audit"} {a.nextAuditDate && <Due date={a.nextAuditDate} />}
                  </>
                ) : (
                  <span className="mute">Not known</span>
                )}
              </dd>
              <dt>Last pentest</dt>
              <dd>{a.lastPentestAt ? fmtDate(a.lastPentestAt) : <span className="mute">None on record</span>}</dd>
            </dl>
          </section>

          <section className="panel" aria-labelledby="ct-h">
            <h2 className="panel-h" id="ct-h">
              Contacts{d.contacts && <span className="count">{d.contacts.length}</span>}
            </h2>
            {d.contacts === null ? (
              <div className="panel-b small mute">
                Contacts show for delivery once you&apos;re assigned to an engagement on this account. Ask the account&apos;s sales owner if you need one now.
              </div>
            ) : (
              <>
                {d.contacts.length === 0 ? (
                  <div className="empty">
                    <b>No contacts yet</b>
                    Add the technical lead, a 24/7 emergency contact and who signs the authorisation before any testing is booked.
                  </div>
                ) : (
                  d.contacts.map((c) => (
                    <div key={c.id} className="contact-row">
                      <div>
                        <b>{c.name}</b>
                        {c.title && <span className="small mute"> · {c.title}</span>}
                        <div className="ways">
                          {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
                          {c.phone && <a href={`tel:${c.phone.replace(/[^0-9+]/g, "")}`}>{c.phone}</a>}
                        </div>
                      </div>
                      {canContacts && (
                        <SheetForm trigger="Edit" triggerTone="sm ghost" title={`Edit ${c.name}`} action={saveContactAction} submit="Save contact" tone="primary">
                          <ContactFields c={c} accountId={a.id} />
                        </SheetForm>
                      )}
                      {c.roles.length > 0 && (
                        <div className="roles">
                          {c.roles.map((r) => (
                            <span key={r} className={`tag ${r === "emergency" || r === "auth_signer" ? "won" : "neutral"}`}>
                              {ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {canContacts && (
                  <div className="panel-b" style={{ borderTop: "1px solid var(--rule-2)" }}>
                    <SheetForm
                      trigger={
                        <>
                          <Plus aria-hidden strokeWidth={1.75} />
                          Add contact
                        </>
                      }
                      triggerTone="sm"
                      title={`New contact at ${a.name}`}
                      action={saveContactAction}
                      submit="Add contact"
                      tone="primary"
                      resetOnOk
                    >
                      <ContactFields accountId={a.id} />
                    </SheetForm>
                  </div>
                )}
              </>
            )}
          </section>

          {a.kind === "partner" && (
            <section className="panel" aria-labelledby="pt-h">
              <h2 className="panel-h" id="pt-h">
                Partner<span className="aside">{(a.partnerTier ?? "No tier").toUpperCase()}</span>
              </h2>
              <dl className="dl">
                <dt>Tier</dt>
                <dd>{a.partnerTier ?? <span className="mute">Not set</span>}</dd>
                <dt>Territory</dt>
                <dd>{a.partnerTerritory ?? <span className="mute">Not set</span>}</dd>
              </dl>
              <div className="panel-h light" style={{ minHeight: 30, fontSize: 11.5 }}>
                Registered deals<span className="count">{d.partnerDeals.length}</span>
              </div>
              {d.partnerDeals.length === 0 ? (
                <div className="panel-b small mute">No deals registered through this partner yet. Registration protects a deal for 90 days.</div>
              ) : (
                d.partnerDeals.map((p) => {
                  const ends = new Date(p.createdAt.getTime() + 90 * 86_400_000);
                  return (
                    <div key={p.id} className="panel-row">
                      <div style={{ minWidth: 0 }}>
                        <Link className="link" href={`/deals/${p.id}`}>
                          {p.ref} · {p.title}
                        </Link>
                        <small>
                          {p.client} · {p.stage}
                        </small>
                      </div>
                      <span className="end small">
                        <span className="mute">Protected to </span>
                        <Due date={ends} />
                      </span>
                    </div>
                  );
                })
              )}
            </section>
          )}

        </aside>
      </div>
    </>
  );
}
