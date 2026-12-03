import Link from "next/link";
import { KeyRound } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getPeople } from "@/lib/data/watchtower";
import { ago, fmtTime } from "@/lib/format";
import { AddPerson, ManagePerson } from "./user-forms";
import "./users.css";

export const metadata = { title: "People & access" };

const ROLE_LABEL = { admin: "Admin", sales: "Sales", delivery: "Delivery" } as const;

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
          {active.length} active · {admins.length} admin{admins.length === 1 ? "" : "s"} · two-factor on for {enrolled} of {active.length}
          {lockedCount ? ` · ${lockedCount} locked` : ""}
        </p>
        <div className="actions">
          <AddPerson fresh={user.stepUpFresh} autoOpen={sp.new === "1"} />
        </div>
      </div>

      {!user.stepUpFresh && (
        <p className="msg info pa-banner">
          <KeyRound aria-hidden />
          <span>
            Adding people, changing roles and resetting access each need a fresh code.{" "}
            <Link className="pa-link" href={`/step-up?next=${encodeURIComponent("/users")}&why=${encodeURIComponent("Managing people and access")}`}>
              Confirm it&apos;s you
            </Link>{" "}
            once and you have 10 minutes. Every change is written to the audit log.
          </span>
        </p>
      )}

      {people.length === 0 ? (
        <div className="table-wrap">
          <div className="empty">
            <b>No one has an account yet</b>
            Add the first person with the gold button. They get a temporary password and enrol two-factor at first sign-in.
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl pa-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">Title</th>
                <th scope="col" className="r">
                  Capacity
                </th>
                <th scope="col">Two-factor</th>
                <th scope="col">Status</th>
                <th scope="col">Last sign-in</th>
                <th scope="col">Locked until</th>
                <th scope="col" className="r">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const locked = Boolean(p.lockedUntil && p.lockedUntil > now);
                const self = p.id === user.id;
                const lastAdmin = p.role === "admin" && p.active && admins.length <= 1;
                return (
                  <tr key={p.id} className={locked ? "is-stalled" : !p.active ? "pa-off" : undefined}>
                    <td>
                      <b>
                        {p.name} {self && <span className="tag neutral">You</span>}
                      </b>
                      <small className="pa-email">{p.email}</small>
                    </td>
                    <td>
                      <span className={`pa-role ${p.role}`}>{ROLE_LABEL[p.role]}</span>
                    </td>
                    <td>{p.title || <span className="mute">—</span>}</td>
                    <td className="r num">{Number(p.capacityDays)} d/wk</td>
                    <td className="nowrap">
                      {p.totpEnabled ? (
                        <span className="pa-mfa on">
                          <i aria-hidden />
                          On
                        </span>
                      ) : (
                        <span className="pa-mfa off">
                          <i aria-hidden />
                          {p.lastLoginAt || p.mustChangePassword ? "Not enrolled" : "Enrols at first sign-in"}
                        </span>
                      )}
                    </td>
                    <td className="nowrap">
                      {!p.active ? (
                        <span className="tag lost">Deactivated</span>
                      ) : locked ? (
                        <span className="tag stalled">Locked</span>
                      ) : p.mustChangePassword ? (
                        <span className="tag warn">Temp password</span>
                      ) : (
                        <span className="tag ok">Active</span>
                      )}
                    </td>
                    <td className="nowrap">{p.lastLoginAt ? <span title={fmtTime(p.lastLoginAt)}>{ago(p.lastLoginAt, now)}</span> : <span className="mute">Never</span>}</td>
                    <td className="nowrap">
                      {locked ? (
                        <span className="pa-locked">
                          ! {fmtTime(p.lockedUntil)}
                          <small>{p.failedLogins} failed attempts</small>
                        </span>
                      ) : (
                        <span className="mute">—</span>
                      )}
                    </td>
                    <td className="r">
                      <ManagePerson
                        fresh={user.stepUpFresh}
                        person={{ id: p.id, name: p.name, email: p.email, role: p.role, active: p.active, locked, self, lastAdmin }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="tbl-foot">
        Roles are checked on the server on every page and action. Deactivating someone signs them out everywhere at once.
      </p>
    </>
  );
}
