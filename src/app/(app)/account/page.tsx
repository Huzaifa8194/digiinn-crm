import { AlertCircle, CheckCircle2, LogOut, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { changePasswordAction } from "@/lib/auth/actions";
import { signOutOtherDevicesAction } from "@/lib/actions/users";
import { getMySessions } from "@/lib/data/watchtower";
import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";
import { ago, fmtFull, fmtTime } from "@/lib/format";
import { PasswordForm } from "@/components/auth-forms";
import { RecoveryCodes } from "./recovery-form";
import "./account.css";

export const metadata = { title: "Your account" };

const ROLE_LABEL = { admin: "Admin", sales: "Sales", delivery: "Delivery" } as const;
const ROLE_SCOPE = {
  admin: "Everything, including people, exports and the audit log.",
  sales: "Leads, accounts and deals. Engagement status, never findings or Go / No-Go detail.",
  delivery: "Engagements you're assigned to or lead, the bench, and accounts you manage.",
} as const;

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ change?: string; signedout?: string }> }) {
  const user = await requireUser();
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
  const signedOut = sp.signedout !== undefined ? Math.max(0, Number.parseInt(sp.signedout, 10) || 0) : null;

  return (
    <>
      <div className="page-head">
        <h1>Your account</h1>
        <p className="sub">Signed in as {user.email}</p>
      </div>

      {askedToChange && (
        <p className="msg warn ac-notice" role="alert">
          <AlertCircle aria-hidden />
          <span>
            <b>Set a new password now.</b> An admin gave you a temporary password; choose your own below before you carry on. Your other
            devices are signed out when you change it.
          </span>
        </p>
      )}
      {signedOut !== null && (
        <p className="msg ok ac-notice" role="status">
          <CheckCircle2 aria-hidden />
          {signedOut === 0
            ? "No other devices were signed in."
            : `Signed out ${signedOut} other device${signedOut === 1 ? "" : "s"}. This one stays signed in.`}
        </p>
      )}

      <div className="grid-2">
        <div className="stack">
          <section className="panel" aria-labelledby="ac-profile">
            <div className="panel-h">
              <span id="ac-profile">Profile</span>
            </div>
            <dl className="dl">
              <dt>Name</dt>
              <dd>{user.name}</dd>
              <dt>Email</dt>
              <dd>{user.email}</dd>
              <dt>Role</dt>
              <dd>
                <b>{ROLE_LABEL[user.role]}</b>
                <div className="small mute">{ROLE_SCOPE[user.role]}</div>
              </dd>
              <dt>Title</dt>
              <dd>{user.title || <span className="mute">Not set</span>}</dd>
              <dt>Capacity</dt>
              <dd className="num">{Number(me?.capacityDays ?? 5)} days a week</dd>
              <dt>Member since</dt>
              <dd>{fmtFull(me?.createdAt)}</dd>
            </dl>
            <p className="panel-b small mute">Name, role and title are set by an admin in People &amp; access.</p>
          </section>

          <section className="panel" id="password" aria-labelledby="ac-password">
            <div className="panel-h">
              <span id="ac-password">Change password</span>
              <span className="aside">12+ characters, not on the common list</span>
            </div>
            <div className="panel-b">
              <PasswordForm action={changePasswordAction} />
            </div>
          </section>
        </div>

        <div className="side-col">
          <section className="panel" id="two-factor" aria-labelledby="ac-2fa">
            <div className="panel-h">
              <span id="ac-2fa">Two-factor</span>
            </div>
            <div className="ac-mfa">
              <span className="ac-mfa-mark" aria-hidden>
                <ShieldCheck strokeWidth={1.75} />
              </span>
              <div>
                <b>On · authenticator app</b>
                <small>Asked at every sign-in and before exports, overrides and access changes.</small>
              </div>
            </div>
            <div className={`ac-left${codesLeft <= 3 ? " low" : ""}`}>
              <span className="num">{codesLeft}</span>
              <span>
                recovery code{codesLeft === 1 ? "" : "s"} left of 10
                {codesLeft <= 3 ? " · make new ones soon" : ""}
              </span>
            </div>
            <div className="panel-b">
              <RecoveryCodes fresh={user.stepUpFresh} />
            </div>
          </section>

          <section className="panel" id="sessions" aria-labelledby="ac-sessions">
            <div className="panel-h">
              <span id="ac-sessions">Your sessions</span>
              <span className="count">{sessions.length}</span>
            </div>
            {sessions.length === 0 ? (
              <div className="empty">
                <b>No live sessions</b>
                This one should show here; reload the page.
              </div>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="panel-row ac-session">
                  <div style={{ minWidth: 0 }}>
                    <b>
                      {s.device}
                      {s.id === user.sessionId && <span className="tag ok">This device</span>}
                    </b>
                    <small>
                      {s.ip || "Unknown IP"} · signed in {fmtTime(s.createdAt)} · seen {ago(s.lastSeenAt)}
                    </small>
                  </div>
                </div>
              ))
            )}
            <div className="panel-b">
              <form action={signOutOtherDevicesAction}>
                <button className="btn danger block" disabled={others === 0}>
                  <LogOut strokeWidth={1.75} aria-hidden />
                  {others === 0 ? "No other devices signed in" : `Sign out ${others} other device${others === 1 ? "" : "s"}`}
                </button>
              </form>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
