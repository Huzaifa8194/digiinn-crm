import { eq } from "drizzle-orm";
import { Desktop, DeviceMobile, DeviceTablet, Key, ShieldCheck, Terminal } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { changePasswordAction } from "@/lib/auth/actions";
import { getMySessions, type DeviceKind } from "@/lib/data/watchtower";
import { getDb, schema } from "@/db";
import { ago, fmtFull, fmtTime } from "@/lib/format";
import { PasswordForm } from "@/components/auth-forms";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { RecoveryCodes, SignOutOthers } from "./recovery-form";
import "./account.css";

export const metadata = { title: "Your account" };

const ROLE_LABEL = { admin: "Admin", sales: "Sales", delivery: "Delivery" } as const;
const ROLE_SCOPE = {
  admin: "You can see and change everything, including people, the security log and data downloads.",
  sales: "You see new enquiries, clients and deals, and how projects are going. Security problems found stay with the delivery team.",
  delivery: "You see the projects you work on (including problems found), the team schedule and the clients you look after.",
} as const;

const KIND_WORD: Record<DeviceKind, string> = { phone: "Phone", tablet: "Tablet", desktop: "Computer", script: "Script or tool" };

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const p = { size: 24, weight: "duotone" as const, "aria-hidden": true };
  if (kind === "phone") return <DeviceMobile {...p} />;
  if (kind === "tablet") return <DeviceTablet {...p} />;
  if (kind === "script") return <Terminal {...p} />;
  return <Desktop {...p} />;
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ change?: string }> }) {
  const user = await requireUser({ allowMustChange: true });
  const sp = await searchParams;
  const db = await getDb();
  const [[me], sessions] = await Promise.all([
    db
      .select({ recoveryCodes: schema.users.recoveryCodes, createdAt: schema.users.createdAt, capacityDays: schema.users.capacityDays })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1),
    getMySessions(user.id),
  ]);
  const codesLeft = me?.recoveryCodes.length ?? 0;
  const others = sessions.filter((s) => s.id !== user.sessionId).length;
  const askedToChange = sp.change === "1" || user.mustChangePassword;

  return (
    <>
      <div className="page-head">
        <h1>Your account</h1>
        <p className="sub">Signed in as {user.email}</p>
      </div>

      <PageGuide
        id="account"
        title="Keeping your account safe"
        art={<Illo name="lock" size={150} />}
        lead="Your sign-in, phone codes and devices, all in one place. Because the CRM holds sensitive client information, signing in takes your password and a code from your phone."
        points={[
          "Change your password here any time; at least 12 characters, ideally a short sentence.",
          "Backup codes let you in if your phone is lost. Keep them somewhere safe.",
          "Where you're signed in lists every device using your account. Sign out any you don't recognise.",
        ]}
      />

      {askedToChange && (
        <div className="ac-banner" role="alert">
          <span className="ac-banner-icon" aria-hidden>
            <Key size={28} weight="duotone" />
          </span>
          <div>
            <b>Please choose your own password before you carry on</b>
            <p>
              An admin gave you a one-time password so you could get in. Only you should know your password, so pick a new one in{" "}
              <a href="#password">Your password</a> below. When you change it, any other devices signed in as you are signed out.
            </p>
          </div>
          <a className="btn primary" href="#password">
            Choose my password
          </a>
        </div>
      )}

      <div className="grid-2">
        <div className="stack">
          <section className="panel" aria-labelledby="ac-profile">
            <div className="panel-h">
              <span id="ac-profile">About you</span>
            </div>
            <dl className="dl">
              <dt>Name</dt>
              <dd>{user.name}</dd>
              <dt>Email</dt>
              <dd>{user.email}</dd>
              <dt>Role</dt>
              <dd>
                <span className={`ac-role ${user.role}`}>{ROLE_LABEL[user.role]}</span>
                <div className="small mute">{ROLE_SCOPE[user.role]}</div>
              </dd>
              <dt>Job title</dt>
              <dd>{user.title || <span className="mute">Not set</span>}</dd>
              <dt>Days a week</dt>
              <dd className="num">{Number(me?.capacityDays ?? 5)} days a week</dd>
              <dt>Member since</dt>
              <dd>{fmtFull(me?.createdAt)}</dd>
            </dl>
            <p className="panel-b small mute">Your name, role and job title are set by an admin in People &amp; access. Ask them if something is wrong.</p>
          </section>

          <section className={`panel${askedToChange ? " ac-focus" : ""}`} id="password" aria-labelledby="ac-password">
            <div className="panel-h">
              <span id="ac-password">Your password</span>
              <span className="aside">12+ characters, not a common one</span>
            </div>
            <div className="panel-b">
              <p className="small ac-lead">
                Type your current password once, then the new one twice. A short sentence you&apos;ll remember (like
                &ldquo;green kettle at 7 every morning&rdquo;) is stronger than a jumble of symbols.
              </p>
              <PasswordForm action={changePasswordAction} />
              <p className="next-hint">When you change it, your other devices are signed out; this one stays signed in.</p>
            </div>
          </section>
        </div>

        <div className="side-col">
          <section className="panel" id="two-factor" aria-labelledby="ac-2fa">
            <div className="panel-h">
              <span id="ac-2fa">Phone sign-in (two-step)</span>
            </div>
            <div className="ac-mfa">
              <span className="ac-mfa-mark" aria-hidden>
                <ShieldCheck size={22} weight="duotone" />
              </span>
              <div>
                <b>On · authenticator app</b>
                <small>
                  We ask for a 6-digit code from your phone each time you sign in, and again before risky actions (
                  <Term k="stepUp">Confirm it&apos;s you</Term>).
                </small>
              </div>
            </div>
          </section>

          <section className="panel" id="backup-codes" aria-labelledby="ac-codes">
            <div className="panel-h">
              <span id="ac-codes">Backup codes</span>
            </div>
            <p className="ac-explain">If you lose your phone, each backup code gets you in once instead of a phone code.</p>
            <div className={`ac-left${codesLeft <= 3 ? " low" : ""}`}>
              <span className="num">{codesLeft}</span>
              <span>
                of 10 code{codesLeft === 1 ? "" : "s"} left
                {codesLeft <= 3 ? ". Running low: make new ones soon." : ""}
              </span>
            </div>
            <div className="ac-meter" aria-hidden>
              {Array.from({ length: 10 }, (_, i) => (
                <i key={i} className={i < codesLeft ? (codesLeft <= 3 ? "low" : "on") : undefined} />
              ))}
            </div>
            <div className="panel-b">
              <RecoveryCodes fresh={user.stepUpFresh} />
            </div>
          </section>

          <section className="panel" id="sessions" aria-labelledby="ac-sessions">
            <div className="panel-h">
              <span id="ac-sessions">Where you&apos;re signed in</span>
              <span className="count">{sessions.length}</span>
            </div>
            {sessions.length === 0 ? (
              <div className="empty-state">
                <Illo name="empty" size={110} />
                <b>No devices to show</b>
                <p>This device should appear here. Reload the page; if it&apos;s still empty, sign out and in again.</p>
              </div>
            ) : (
              <ul className="ac-devices">
                {sessions.map((s) => {
                  const here = s.id === user.sessionId;
                  return (
                    <li key={s.id} className={`ac-device${here ? " here" : ""}`}>
                      <span className="ac-device-icon" title={KIND_WORD[s.kind]}>
                        <DeviceIcon kind={s.kind} />
                      </span>
                      <div className="ac-device-text">
                        <b>
                          {s.device}
                          {here && <span className="tag ok">This device</span>}
                        </b>
                        <small>
                          Active {ago(s.lastSeenAt)} · signed in {fmtTime(s.createdAt)}
                        </small>
                        <small className="ac-ip">Internet address {s.ip || "unknown"}</small>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="panel-b">
              <SignOutOthers others={others} />
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
