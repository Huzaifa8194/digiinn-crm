import Link from "next/link";
import { Briefcase, CalendarBlank, ClockCounterClockwise, DeviceMobile, Fingerprint, Key, LockKey, Prohibit } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getPeople } from "@/lib/data/watchtower";
import { ago, fmtTime } from "@/lib/format";
import { PageGuide, Term, Visibility } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { AddPerson, ManagePerson } from "./user-forms";
import { Avatar, ROLE_INFO } from "./people-bits";
import "./users.css";

export const metadata = { title: "People & access" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await requireUser();
  requireCan(user, "users");
  const sp = await searchParams;
  const people = await getPeople();
  const now = new Date();

  const active = people.filter((p) => p.active);
  const admins = active.filter((p) => p.role === "admin");
  const enrolled = active.filter((p) => p.totpEnabled).length;
  const lockedCount = people.filter((p) => p.lockedUntil && p.lockedUntil > now).length;

  return (
    <>
      <div className="page-head">
        <h1>People &amp; access</h1>
        <p className="sub">
          {active.length} {active.length === 1 ? "person can" : "people can"} sign in · {admins.length} admin{admins.length === 1 ? "" : "s"} ·
          phone sign-in on for {enrolled} of {active.length}
          {lockedCount ? ` · ${lockedCount} locked out` : ""} <Visibility>Only admins can see this page</Visibility>
        </p>
        <div className="actions">
          <AddPerson fresh={user.stepUpFresh} autoOpen={sp.new === "1"} />
        </div>
      </div>

      <PageGuide
        id="users"
        title="Who can use the CRM, and what they can see"
        art={<Illo name="people" size={150} />}
        lead="Everyone with a sign-in is listed here. Each person has one role (Admin, Sales or Delivery), and the role decides what they can see."
        points={[
          "Add a person and you get a one-time password to hand them. They choose their own at first sign-in.",
          "Everyone must set up phone sign-in: a code from an app on their phone, so a stolen password isn't enough.",
          "If someone loses their phone or leaves, press Manage access on their card.",
          "Every change asks you to confirm it's you, and is written to the activity record.",
        ]}
      />

      {!user.stepUpFresh && (
        <div className="pa-banner" role="note">
          <Fingerprint size={26} weight="duotone" aria-hidden />
          <p>
            Adding people and changing access are risky, so each one asks for a fresh code from your phone (
            <Term k="stepUp">Confirm it&apos;s you</Term>). Do it once and you have 10 minutes.
          </p>
          <Link className="btn dark sm" href={`/step-up?next=${encodeURIComponent("/users")}&why=${encodeURIComponent("Managing people and access")}`}>
            Confirm it&apos;s you
          </Link>
        </div>
      )}

      {people.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <Illo name="people" size={130} />
            <b>Nobody has a sign-in yet</b>
            <p>Add the first person with the gold Add a person button. They get a one-time password and set up phone sign-in when they first sign in.</p>
          </div>
        </div>
      ) : (
        <ul className="pa-grid" aria-label="People">
          {people.map((p) => {
            const locked = Boolean(p.lockedUntil && p.lockedUntil > now);
            const self = p.id === user.id;
            const lastAdmin = p.role === "admin" && p.active && admins.length <= 1;
            const info = ROLE_INFO[p.role];
            const status = !p.active
              ? { cls: "lost", word: "Switched off", hint: "Can't sign in. Their records are kept." }
              : locked
                ? { cls: "stalled", word: "Locked out", hint: "Too many wrong passwords or codes." }
                : p.mustChangePassword
                  ? { cls: "warn", word: "New: one-time password", hint: "Hasn't chosen their own password yet." }
                  : { cls: "ok", word: "Can sign in", hint: "Account is on and working." };
            return (
              <li key={p.id} className={`pa-card${!p.active ? " is-off" : ""}${locked ? " is-locked" : ""}`}>
                <div className="pa-card-top">
                  <Avatar name={p.name} role={p.role} off={!p.active} />
                  <div className="pa-card-id">
                    <b>
                      {p.name} {self && <span className="tag neutral">You</span>}
                    </b>
                    <small className="pa-email">{p.email}</small>
                  </div>
                  <span className={`tag ${status.cls}`} title={status.hint}>
                    {status.word}
                  </span>
                </div>

                <div className="pa-role-line">
                  <span className={`pa-role ${p.role}`} title={info.short}>
                    {info.name}
                  </span>
                  <span>{info.short.split(" — ")[1]}</span>
                </div>

                <ul className="pa-facts">
                  <li className={p.totpEnabled ? "good" : "warn"}>
                    <DeviceMobile size={18} weight="duotone" aria-hidden />
                    <span>
                      Phone sign-in: <b>{p.totpEnabled ? "On" : "Not set up"}</b>
                      {!p.totpEnabled && <small> · asked at their next sign-in</small>}
                    </span>
                  </li>
                  <li>
                    <ClockCounterClockwise size={18} weight="duotone" aria-hidden />
                    <span>
                      {p.lastLoginAt ? (
                        <>
                          Last signed in <b title={fmtTime(p.lastLoginAt)}>{ago(p.lastLoginAt, now)}</b>
                        </>
                      ) : (
                        "Hasn't signed in yet"
                      )}
                    </span>
                  </li>
                  <li>
                    <Briefcase size={18} weight="duotone" aria-hidden />
                    <span>{p.title || <span className="mute">No job title</span>}</span>
                  </li>
                  <li>
                    <CalendarBlank size={18} weight="duotone" aria-hidden />
                    <span>
                      Works <b>{Number(p.capacityDays)}</b> day{Number(p.capacityDays) === 1 ? "" : "s"} a week
                    </span>
                  </li>
                  {locked && (
                    <li className="bad">
                      <LockKey size={18} weight="duotone" aria-hidden />
                      <span>
                        <b>Locked out until {fmtTime(p.lockedUntil)}</b> after {p.failedLogins} wrong tr{p.failedLogins === 1 ? "y" : "ies"}. Check
                        it&apos;s really them, then unlock.
                      </span>
                    </li>
                  )}
                  {!p.active && (
                    <li className="bad">
                      <Prohibit size={18} weight="duotone" aria-hidden />
                      <span>Switched off: can&apos;t sign in. Their deals and notes are kept.</span>
                    </li>
                  )}
                  {p.active && p.mustChangePassword && (
                    <li className="warn">
                      <Key size={18} weight="duotone" aria-hidden />
                      <span>Waiting for them to sign in with their one-time password and choose their own.</span>
                    </li>
                  )}
                </ul>

                <div className="pa-card-foot">
                  <ManagePerson
                    fresh={user.stepUpFresh}
                    person={{ id: p.id, name: p.name, email: p.email, role: p.role, active: p.active, locked, self, lastAdmin }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="tbl-foot pa-foot">
        Roles are checked by the server on every page and every action, so hiding a menu item is never the only protection. Switching
        someone off signs them out everywhere at once.
      </p>
    </>
  );
}
