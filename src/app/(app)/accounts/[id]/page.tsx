import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CalendarBlankIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  EnvelopeSimpleIcon,
  FileTextIcon,
  FlagIcon,
  GlobeIcon,
  HandshakeIcon,
  MapPinIcon,
  NotePencilIcon,
  PencilSimpleIcon,
  PhoneIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SignatureIcon,
  SealCheckIcon,
  SirenIcon,
  SmileyIcon,
  SmileyMehIcon,
  SmileySadIcon,
  UserCirclePlusIcon,
  UserCircleIcon,
  UsersThreeIcon,
  WrenchIcon,
  PathIcon,
  ArrowsClockwiseIcon,
} from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import {
  activePeople,
  CONTACT_ROLES,
  getAccountDetail,
  HEALTH_HINT,
  HEALTH_WORD,
  KIND_NAME,
  KIND_TITLE,
  ROLE_HINT,
  ROLE_LABEL,
  THREAD_PLAIN,
  type AccountDetail,
  type ContactRole,
} from "@/lib/data/accounts";
import {
  logAccountTouchAction,
  deleteAccountAction,
  deleteContactAction,
  saveContactAction,
  updateAccountAction,
  updateHealthAction,
  updateNextStepAction,
} from "@/lib/actions/accounts";
import { BALLS, THREAD, type Ball, type Line } from "@/lib/stages";
import { fmtDate, fmtFull, fmtTime, money, short, toPkr } from "@/lib/format";
import { BallLegend, BallMark, Due, LineChip, Over } from "@/components/marks";
import { PageGuide, Term, Visibility } from "@/components/help";
import { FlashFromUrl } from "@/components/feedback";
import { Illo } from "@/components/illustrations";
import { ActionForm, SheetForm } from "../../leads/_ui/form-kit";
import { Avatar, HealthBadge, Monogram, plural, renewsIn } from "../../leads/_ui/visual";
import "../../leads/_ui/kit.css";
import "../accounts.css";

export const metadata = { title: "Client" };

const ENG_TYPE: Record<string, string> = { pentest: "Security test (pentest)", redteam: "Red team exercise", grc: "Compliance audit", soc: "Managed monitoring (SOC)", licence: "Product licence" };

const ROLE_ICON: Record<ContactRole, typeof WrenchIcon> = {
  technical: WrenchIcon,
  emergency: SirenIcon,
  report_recipient: FileTextIcon,
  approver: SealCheckIcon,
  auth_signer: SignatureIcon,
  procurement: ShoppingCartIcon,
  ciso: ShieldCheckIcon,
};
const KEY_ROLES = new Set<string>(["emergency", "auth_signer"]);

const BALL_PLAIN: Record<Ball, string> = {
  ".": "No reply from them",
  "1": "A small step forward",
  "2": "A good step forward",
  "4": "We had a meeting",
  "6": "They signed or accepted",
  W: "They've gone quiet",
};

const FLASH = {
  "client-created": {
    ok: "Client added.",
    next: "What happens next: add the people you talk to there, and set a next step so it shows on someone's Today page.",
  },
};

type Contact = NonNullable<AccountDetail["contacts"]>[number];

function RoleChip({ role }: { role: string }) {
  const r = role as ContactRole;
  const I = ROLE_ICON[r];
  if (!I) return <span className="role-chip">{role}</span>;
  return (
    <span className={`role-chip${KEY_ROLES.has(r) ? " key" : ""}`} title={ROLE_HINT[r]}>
      <I size={14} weight="duotone" aria-hidden />
      {ROLE_LABEL[r]}
    </span>
  );
}

function ContactFields({ c, accountId }: { c?: Contact; accountId: string }) {
  return (
    <>
      <input type="hidden" name="accountId" value={accountId} />
      {c && <input type="hidden" name="contactId" value={c.id} />}
      <div className="form-grid">
        <label className="field">
          <span>Name (required)</span>
          <input className="input" name="name" defaultValue={c?.name} required minLength={2} maxLength={120} />
        </label>
        <label className="field">
          <span>Job title</span>
          <input className="input" name="title" defaultValue={c?.title} maxLength={120} placeholder="CISO, IT Manager…" />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" type="email" name="email" defaultValue={c?.email} maxLength={254} />
        </label>
        <label className="field">
          <span>Phone</span>
          <input className="input" type="tel" name="phone" defaultValue={c?.phone} maxLength={40} placeholder="+92 300 1234567" />
        </label>
      </div>
      <fieldset className="role-pick">
        <legend className="label">What do they do for us? Tick all that apply</legend>
        {CONTACT_ROLES.map((r) => {
          const I = ROLE_ICON[r];
          return (
            <label key={r} className={`role-opt${KEY_ROLES.has(r) ? " key" : ""}`}>
              <input type="checkbox" name="roles" value={r} defaultChecked={c?.roles.includes(r)} />
              <I size={18} weight="duotone" aria-hidden />
              <span>
                <b>{ROLE_LABEL[r]}</b>
                <small>{ROLE_HINT[r]}</small>
              </span>
            </label>
          );
        })}
      </fieldset>
    </>
  );
}

function SecHead({ id, icon, children, count, aside }: { id: string; icon: React.ReactNode; children: React.ReactNode; count?: number; aside?: React.ReactNode }) {
  return (
    <h2 className="panel-h" id={id}>
      <span className="ph-ico" aria-hidden>
        {icon}
      </span>
      {children}
      {count !== undefined && <span className="count">{count}</span>}
      {aside && <span className="aside">{aside}</span>}
    </h2>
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
  const now = new Date();
  const salesSide = user.role === "admin" || user.role === "sales";
  const canHealth = salesSide || a.ownerId === user.id;
  const canContacts = can(user.role, "contactsAll");
  const people = salesSide ? await activePeople() : [];
  const sellers = people.filter((p) => p.role !== "delivery");
  const where = [a.city, a.country].filter(Boolean).join(", ");
  const openPkr = d.openDeals.reduce((s, x) => s + toPkr(x.value, x.fxRate), 0);
  const rn = renewsIn(a.renewalDate, now);
  const won = d.closedDeals.filter((x) => x.stage === "Won").length;
  const lost = d.closedDeals.filter((x) => x.stage === "Lost").length;

  return (
    <>
      <FlashFromUrl messages={FLASH} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/accounts">Clients</Link>
        <span aria-hidden>/</span>
        <span>{a.name}</span>
      </nav>
      <div className="page-head">
        <div className="acc-title">
          <Monogram name={a.name} size={56} />
          <div>
            <h1>{a.name}</h1>
            <div className="sub acc-head-tags">
              <span className={`type-badge ${a.kind}`} title={KIND_TITLE[a.kind]}>
                {KIND_NAME[a.kind]}
              </span>
              <HealthBadge health={a.health} note={a.healthNote} />
              {(where || a.industry) && (
                <span className="row" style={{ gap: 4 }}>
                  <MapPinIcon size={14} weight="duotone" aria-hidden />
                  {[where, a.industry].filter(Boolean).join(" · ")}
                </span>
              )}
              {a.website && (
                <span className="row mute" style={{ gap: 4 }}>
                  <GlobeIcon size={14} weight="duotone" aria-hidden />
                  {a.website}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="actions">
          {salesSide && (
            <SheetForm
              trigger={
                <>
                  <PencilSimpleIcon aria-hidden />
                  Edit client details
                </>
              }
              triggerTone=""
              title={`Edit ${a.name}`}
              intro="Changes are seen by everyone straight away and noted in the activity record."
              action={updateAccountAction}
              submit="Save details"
              tone="primary"
            >
              <input type="hidden" name="id" value={a.id} />
              <div className="form-grid">
                <label className="field full">
                  <span>Company name (required)</span>
                  <input className="input" name="name" defaultValue={a.name} required minLength={2} maxLength={160} />
                </label>
                <label className="field">
                  <span>What are they to us?</span>
                  <select className="select" name="kind" defaultValue={a.kind}>
                    <option value="client">Client: already paying us</option>
                    <option value="prospect">Prospect: might buy</option>
                    <option value="partner">Partner: sells our work</option>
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
                    <option value="">Nobody yet</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Sales person</span>
                  <select className="select" name="salesOwnerId" defaultValue={a.salesOwnerId ?? ""}>
                    <option value="">Nobody yet</option>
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
                  <span>Next step by</span>
                  <input className="input" type="date" name="nextStepDue" defaultValue={a.nextStepDue ?? ""} />
                </label>
                <label className="field">
                  <span>Contract renews on</span>
                  <input className="input" type="date" name="renewalDate" defaultValue={a.renewalDate ?? ""} />
                </label>
                <label className="field">
                  <span>Their next audit (standard)</span>
                  <input className="input" name="nextAuditFramework" defaultValue={a.nextAuditFramework ?? ""} maxLength={80} placeholder="ISO 27001, PCI DSS 4.0…" />
                </label>
                <label className="field">
                  <span>Their next audit date</span>
                  <input className="input" type="date" name="nextAuditDate" defaultValue={a.nextAuditDate ?? ""} />
                </label>
                <label className="field">
                  <span>Partner level (partners only)</span>
                  <input className="input" name="partnerTier" defaultValue={a.partnerTier ?? ""} maxLength={40} placeholder="Registered, Silver, Gold" />
                </label>
                <label className="field">
                  <span>Partner area (partners only)</span>
                  <input className="input" name="partnerTerritory" defaultValue={a.partnerTerritory ?? ""} maxLength={120} placeholder="Punjab, UAE…" />
                </label>
              </div>
            </SheetForm>
          )}
          {user.role === "admin" && (
            <ActionForm
              action={deleteAccountAction}
              submit="Delete client"
              pending="Deleting…"
              tone="danger"
              inline
              confirm={{
                title: `Delete ${a.name}?`,
                body: (
                  <ul>
                    <li>Only for a client added by mistake, like a duplicate.</li>
                    <li>It works only while the client has no deals or projects.</li>
                    <li>Its people and notes are removed with it. This can&apos;t be undone.</li>
                  </ul>
                ),
                confirmLabel: "Yes, delete this client",
              }}
            >
              <input type="hidden" name="id" value={a.id} />
            </ActionForm>
          )}
          <SheetForm
            trigger={
              <>
                <NotePencilIcon aria-hidden />
                Note a contact
              </>
            }
            triggerTone="primary"
            title="Note a contact with this client"
            intro="Spoke to them, emailed, met, or heard nothing back? Note it here so everyone knows. (Calls about one deal are noted on that deal.)"
            action={logAccountTouchAction}
            submit="Save note"
            pending="Saving…"
            tone="primary"
            resetOnOk
          >
            <input type="hidden" name="accountId" value={a.id} />
            <div className="form-grid">
              <label className="field">
                <span>What happened?</span>
                <select className="select" name="kind" defaultValue="call">
                  <option value="call">Phone call</option>
                  <option value="email">Email</option>
                  <option value="meeting">Meeting</option>
                  <option value="note">Internal note (not with the client)</option>
                </select>
              </label>
              <fieldset className="field full ball-pick">
                <legend className="label">How did it go?</legend>
                <label className="ball-opt">
                  <input type="radio" name="ball" value="" />
                  <span>Don&apos;t count it</span>
                </label>
                {(Object.keys(BALLS) as Ball[]).map((b) => (
                  <label key={b} className="ball-opt">
                    <input type="radio" name="ball" value={b} defaultChecked={b === "1"} />
                    <BallMark ball={b} />
                    <span>{BALL_PLAIN[b]}</span>
                  </label>
                ))}
                <small className="next-hint">This adds a ball to the client&apos;s recent-contact row, so anyone can see at a glance how things are going.</small>
              </fieldset>
              <label className="field full">
                <span>Note (required)</span>
                <textarea className="textarea" name="note" required minLength={2} maxLength={500} placeholder="Quarterly check-in with the CISO; wants the SOC report in Urdu and English" />
              </label>
            </div>
          </SheetForm>
        </div>
      </div>

      <PageGuide
        id="account-detail"
        title="Everything about one client"
        art={<Illo name="people" size={140} />}
        lead="This page is the client's file: who looks after them, how they feel, what we're selling them, the work we're doing, the people we talk to, and everything that has happened."
        points={[
          "Top strip: who's responsible, when the contract renews, and the one next thing to do.",
          "“Where this client is” shows how far along the journey they are.",
          "Note every call, email or meeting with “Note a contact”, so nobody has to ask.",
        ]}
      />

      {/* Fixed furniture: owner · renewal · next step, always first, always in this order. */}
      <section aria-labelledby="resp-h" className="resp">
        <h2 className="sec-title" id="resp-h">
          <UserCircleIcon size={20} weight="duotone" aria-hidden />
          Who&apos;s responsible
        </h2>
        <div className="furniture acc-furniture" role="group" aria-label="Owner, renewal and next step">
          <div>
            <span className="label">
              <Term k="owner">Owner</Term>
            </span>
            <div className="fx">
              <Avatar name={d.ownerName ?? d.salesOwnerName} size={30} decorative />
              <b>{d.ownerName ?? d.salesOwnerName ?? "Nobody yet"}</b>
            </div>
            <span className="small mute">
              {d.ownerName
                ? `Account manager${d.salesOwnerName ? ` · sales: ${d.salesOwnerName}` : ""}`
                : d.salesOwnerName
                  ? "Sales person · no account manager yet"
                  : salesSide
                    ? "Pick one with “Edit client details”."
                    : "Ask sales to pick one."}
            </span>
          </div>
          <div>
            <span className="label">
              <Term k="renewal">Renewal</Term>
            </span>
            <div className="fx">
              <ArrowsClockwiseIcon size={22} weight="duotone" aria-hidden className="fx-ico" />
              <b>{rn.text}</b>
            </div>
            <span className="small mute">{a.renewalDate ? `Contract ends ${fmtFull(a.renewalDate)}` : salesSide ? "Add the date with “Edit client details”." : "No date on record."}</span>
          </div>
          <div>
            <span className="label">
              <Term k="nextStep">Next step</Term>
            </span>
            <div className="fx">
              <FlagIcon size={22} weight="duotone" aria-hidden className="fx-ico" />
              <b title={a.nextStep || undefined}>{a.nextStep || "No next step yet"}</b>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {a.nextStepDue && <Due date={a.nextStepDue} />}
              {salesSide ? (
                <SheetForm
                  trigger={a.nextStep ? "Change next step" : "Set the next step"}
                  triggerTone="sm"
                  title="Next step for this client"
                  intro="The one thing someone has to do next with this client, and by when."
                  action={updateNextStepAction}
                  submit="Save next step"
                  tone="primary"
                  hint="On the date it appears on the owner's Today page."
                >
                  <input type="hidden" name="id" value={a.id} />
                  <label className="field">
                    <span>What happens next? (required)</span>
                    <input className="input" name="nextStep" defaultValue={a.nextStep} required minLength={3} maxLength={300} placeholder="Renewal call with the CIO" />
                  </label>
                  <label className="field">
                    <span>By when?</span>
                    <input className="input" type="date" name="nextStepDue" defaultValue={a.nextStepDue ?? ""} />
                  </label>
                </SheetForm>
              ) : (
                <span className="small mute">Only sales can change this.</span>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="grid-2">
        <div className="stack">
          <section className="panel" aria-labelledby="thr-h">
            <SecHead id="thr-h" icon={<PathIcon size={18} weight="duotone" />}>
              Where this client is
            </SecHead>
            <div className="thread-wrap">
              <ol className="where-steps" aria-label="The client's journey with us">
                {THREAD.map((t, i) => {
                  const state = d.thread ? (i < d.thread.idx ? "done" : i === d.thread.idx ? "now" : "") : "";
                  return (
                    <li key={t} className={state} aria-current={state === "now" ? "step" : undefined}>
                      <i aria-hidden>{state === "done" ? <CheckIcon size={12} weight="bold" /> : i + 1}</i>
                      <span>{THREAD_PLAIN[t]}</span>
                    </li>
                  );
                })}
              </ol>
              <p className="thread-cap">
                {d.thread ? (
                  <>
                    They&apos;re at <b>{THREAD_PLAIN[THREAD[d.thread.idx]]}</b>, because {d.thread.label}.
                  </>
                ) : (
                  "Nothing started yet. The journey begins with the first deal."
                )}
              </p>
              <div className="recent">
                <span className="label">Recent contact (last 6)</span>
                <Over balls={d.balls} />
                <BallLegend />
              </div>
            </div>
          </section>

          <section className="panel" aria-labelledby="deals-h">
            <SecHead id="deals-h" icon={<HandshakeIcon size={18} weight="duotone" />} count={d.openDeals.length} aside={d.openDeals.length > 0 ? `PKR ${short(openPkr)} IN PLAY` : undefined}>
              <Term k="deal">Deals</Term>
            </SecHead>
            {d.openDeals.length === 0 ? (
              <div className="empty-state">
                <Illo name="handshake" size={110} />
                <b>No open deals</b>
                <p>
                  {salesSide
                    ? "A deal is work we're trying to sell them. Deals usually start from a website enquiry, or from the Deals page."
                    : "Sales adds deals here when there's new work to sell."}
                </p>
                {salesSide && (
                  <Link className="btn" href="/pipeline">
                    Go to Deals
                  </Link>
                )}
              </div>
            ) : (
              d.openDeals.map((x) => (
                <div key={x.id} className="deal-row">
                  <div className="t">
                    <Link className="cover" href={`/deals/${x.id}`}>
                      <b>{x.title}</b>
                    </Link>
                    <small className="row" style={{ gap: 8 }}>
                      <span className="num">{x.ref}</span>
                      <LineChip line={x.line as Line} product={x.product} />
                      <span className="step-pill" title="The step this deal is at">
                        {x.stage}
                      </span>
                      {x.ownerName && (
                        <span className="row" style={{ gap: 4 }}>
                          <Avatar name={x.ownerName} size={18} decorative />
                          {x.ownerName}
                        </span>
                      )}
                    </small>
                  </div>
                  <div className="v">
                    <span className="money">{money(x.value, x.currency)}</span>
                    {x.currency !== "PKR" && <small className="small mute">about PKR {short(toPkr(x.value, x.fxRate))}</small>}
                  </div>
                  <div className="ns">
                    <span className="mute">Next:</span>
                    <span>{x.nextStep || <span className="mute">no next step yet</span>}</span>
                    {x.nextStepDue && <Due date={x.nextStepDue} />}
                    <Over balls={x.balls} />
                  </div>
                </div>
              ))
            )}
            {d.closedDeals.length > 0 && (
              <p className="panel-foot">
                Earlier: {plural(won, "deal")} won and {plural(lost, "deal")} lost.
              </p>
            )}
          </section>

          <section className="panel" aria-labelledby="eng-h">
            <SecHead id="eng-h" icon={<BriefcaseIcon size={18} weight="duotone" />} count={d.engagements.length} aside={user.role === "sales" ? "STATUS ONLY" : undefined}>
              <Term k="engagement">Projects</Term>
            </SecHead>
            {d.engagements.length === 0 ? (
              <div className="empty-state">
                <Illo name="shield" size={110} />
                <b>No projects yet</b>
                <p>A project starts when a deal is won and Delivery accepts its handover form. It then shows here with its progress.</p>
                <Link className="btn" href="/guide">
                  How deals become projects
                </Link>
              </div>
            ) : (
              <ul>
                {d.engagements.map((e) => (
                  <li key={e.id} className="eng-row">
                    <span className="eng-ico" aria-hidden>
                      <ShieldCheckIcon size={20} weight="duotone" />
                    </span>
                    <div className="t">
                      {e.canOpen ? (
                        <Link className="cover" href={`/engagements/${e.id}`}>
                          <b>{e.title}</b>
                        </Link>
                      ) : (
                        <b>{e.title}</b>
                      )}
                      <small>
                        <span className="num">{e.ref}</span> · {ENG_TYPE[e.type] ?? e.type}
                        {user.role !== "sales" && e.leadName ? ` · led by ${e.leadName}` : ""}
                        {user.role !== "sales" && (e.windowStart || e.windowEnd) ? ` · testing ${fmtDate(e.windowStart)} to ${fmtDate(e.windowEnd)}` : ""}
                      </small>
                    </div>
                    <span className={`tag ${e.state === "Testing live" ? "live" : e.state === "At risk" ? "stalled" : e.state === "Closed" ? "neutral" : "ok"}`}>{e.state}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="tl-h">
            <SecHead id="tl-h" icon={<ClockCounterClockwiseIcon size={18} weight="duotone" />} aside="NEWEST FIRST">
              History
            </SecHead>
            {d.activity.length === 0 ? (
              <div className="empty-state">
                <Illo name="empty" size={100} />
                <b>Nothing noted yet</b>
                <p>After every call, email or meeting, press “Note a contact”. It shows here and in the recent-contact balls.</p>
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
                      {x.by && <small className="small mute">by {x.by}</small>}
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
            <SecHead id="hl-h" icon={<SmileyIcon size={18} weight="duotone" />}>
              How the client feels
            </SecHead>
            <div className="panel-b health-panel">
              <HealthBadge health={a.health} note={a.healthNote} big />
              <p className="health-note">
                {a.healthNote ? (
                  <>
                    <b>Why: </b>
                    {a.healthNote}
                  </>
                ) : (
                  HEALTH_HINT[a.health]
                )}
              </p>
              {canHealth ? (
                <ActionForm
                  action={updateHealthAction}
                  submit="Save how they feel"
                  pending="Saving…"
                  tone="sm"
                  className="panel-form"
                  inline
                  hint="Everyone sees this on the client's card. Needs attention and Unhappy are flagged on Clients and Renewals."
                >
                  <input type="hidden" name="id" value={a.id} />
                  <fieldset className="health-pick">
                    <legend className="label">Change it</legend>
                    {(["green", "amber", "red"] as const).map((h) => {
                      const I = h === "green" ? SmileyIcon : h === "amber" ? SmileyMehIcon : SmileySadIcon;
                      return (
                        <label key={h} className={`health-opt ${h}`}>
                          <input type="radio" name="health" value={h} defaultChecked={a.health === h} />
                          <I size={22} weight="duotone" aria-hidden />
                          <span>
                            <b>{HEALTH_WORD[h]}</b>
                            <small>{HEALTH_HINT[h]}</small>
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                  <label className="field">
                    <span>Why? (needed unless Happy)</span>
                    <textarea className="textarea" name="healthNote" defaultValue={a.healthNote} maxLength={300} rows={2} placeholder="Report was late; CISO unhappy" />
                  </label>
                </ActionForm>
              ) : (
                <p className="small mute">Only this client&apos;s account manager, sales or an admin can change this.</p>
              )}
            </div>
          </section>

          <section className="panel" aria-labelledby="ren-h">
            <SecHead id="ren-h" icon={<CalendarBlankIcon size={18} weight="duotone" />}>
              Renewal and audits
            </SecHead>
            <dl className="dl">
              <dt>Contract renews</dt>
              <dd>
                {a.renewalDate ? (
                  <>
                    <span className={`renew ${rn.tone}`}>{rn.text}</span>
                    <small className="mute"> ({fmtFull(a.renewalDate)})</small>
                  </>
                ) : (
                  <span className="mute">No date yet</span>
                )}
              </dd>
              <dt>Their next audit</dt>
              <dd>
                {a.nextAuditFramework || a.nextAuditDate ? (
                  <>
                    {a.nextAuditFramework ?? "Audit"} {a.nextAuditDate && <Due date={a.nextAuditDate} />}
                  </>
                ) : (
                  <span className="mute">Not known</span>
                )}
              </dd>
              <dt>Our last security test</dt>
              <dd>{a.lastPentestAt ? fmtDate(a.lastPentestAt) : <span className="mute">None on record</span>}</dd>
            </dl>
          </section>

          <section className="panel" aria-labelledby="ct-h">
            <SecHead id="ct-h" icon={<UsersThreeIcon size={18} weight="duotone" />} count={d.contacts?.length}>
              People at {a.name}
            </SecHead>
            <p className="vis-row">
              <Visibility>Only sales, admins and this client&apos;s project team can see these details</Visibility>
            </p>
            {d.contacts === null ? (
              <div className="empty-state">
                <Illo name="lock" size={100} />
                <b>Hidden for now</b>
                <p>You&apos;ll see the people here once you&apos;re booked on one of this client&apos;s projects. Need someone now? Ask {d.salesOwnerName ?? "the sales person"}.</p>
              </div>
            ) : (
              <>
                {d.contacts.length === 0 ? (
                  <div className="empty-state">
                    <Illo name="people" size={100} />
                    <b>No people yet</b>
                    <p>
                      Before any testing, add at least: a technical contact, an emergency 24/7 contact, and the person who signs permission to test.
                    </p>
                    {!canContacts && <p className="small">Only sales and admins can add people.</p>}
                  </div>
                ) : (
                  d.contacts.map((c) => (
                    <div key={c.id} className="contact-row">
                      <Avatar name={c.name} size={34} decorative />
                      <div className="c-main">
                        <b>{c.name}</b>
                        {c.title && <span className="small mute"> · {c.title}</span>}
                        <div className="ways">
                          {c.email && (
                            <a href={`mailto:${c.email}`}>
                              <EnvelopeSimpleIcon size={14} weight="duotone" aria-hidden />
                              {c.email}
                            </a>
                          )}
                          {c.phone && (
                            <a href={`tel:${c.phone.replace(/[^0-9+]/g, "")}`}>
                              <PhoneIcon size={14} weight="duotone" aria-hidden />
                              {c.phone}
                            </a>
                          )}
                        </div>
                        {c.roles.length > 0 && (
                          <div className="roles">
                            {c.roles.map((r) => (
                              <RoleChip key={r} role={r} />
                            ))}
                          </div>
                        )}
                      </div>
                      {canContacts && (
                        <div className="row" style={{ gap: 4 }}>
                          <SheetForm trigger="Edit" triggerTone="sm ghost" title={`Edit ${c.name}`} action={saveContactAction} submit="Save changes" tone="primary">
                            <ContactFields c={c} accountId={a.id} />
                          </SheetForm>
                          <ActionForm
                            action={deleteContactAction}
                            submit="Remove"
                            pending="Removing…"
                            tone="sm ghost"
                            inline
                            confirm={{
                              title: `Remove ${c.name}?`,
                              body: <p>They leave this client&apos;s list of people. Use this if they left the company or were added by mistake. This can&apos;t be undone.</p>,
                              confirmLabel: "Yes, remove them",
                            }}
                          >
                            <input type="hidden" name="contactId" value={c.id} />
                          </ActionForm>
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
                          <UserCirclePlusIcon aria-hidden />
                          Add a person
                        </>
                      }
                      triggerTone="sm"
                      title={`Add a person at ${a.name}`}
                      intro="Someone who works at the client, e.g. their IT manager. Their roles tell the project team who to call."
                      action={saveContactAction}
                      submit="Add this person"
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
              <SecHead id="pt-h" icon={<HandshakeIcon size={18} weight="duotone" />} aside={(a.partnerTier ?? "No level").toUpperCase()}>
                As a partner
              </SecHead>
              <dl className="dl">
                <dt>Level</dt>
                <dd>{a.partnerTier ?? <span className="mute">Not set</span>}</dd>
                <dt>Area</dt>
                <dd>{a.partnerTerritory ?? <span className="mute">Not set</span>}</dd>
              </dl>
              <div className="panel-h light" style={{ minHeight: 30, fontSize: 11.5 }}>
                Deals they brought us<span className="count">{d.partnerDeals.length}</span>
              </div>
              {d.partnerDeals.length === 0 ? (
                <div className="panel-b small mute">No deals registered through this partner yet. Registering protects a deal for the partner for 90 days.</div>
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
                        <span className="mute">Protected until </span>
                        <Due date={ends} />
                      </span>
                    </div>
                  );
                })
              )}
            </section>
          )}
          <Link className="btn ghost back-link" href="/accounts">
            <ArrowRightIcon aria-hidden style={{ transform: "scaleX(-1)" }} />
            Back to all clients
          </Link>
        </aside>
      </div>
    </>
  );
}
