import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { getRadar } from "@/lib/data/radar";
import { Due } from "@/components/marks";
import { KIND_META, KIND_ORDER, WagonWheel, WheelKey, WheelLegend } from "@/components/wagon-wheel";
import { fmtFull, initials } from "@/lib/format";
import { OpenRenewalButton } from "./open-renewal";
import "./radar.css";

export const metadata = { title: "Renewal radar" };

const HORIZON = 120;

function daysText(d: number) {
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} overdue`;
  if (d === 0) return "due today";
  return `${d} day${d === 1 ? "" : "s"} left`;
}

export default async function RadarPage() {
  const user = await requireUser();
  requireCan(user, "radar");
  const canEdit = can(user.role, "dealEdit");
  const items = await getRadar(user, HORIZON);
  const dueToOpen = items.filter((i) => i.dueToOpen).length;
  const kinds = KIND_ORDER.filter((k) => items.some((i) => i.kind === k));

  return (
    <>
      <div className="page-head">
        <h1>Renewal radar</h1>
        <span className="sub">
          {items.length} item{items.length === 1 ? "" : "s"} in the next {HORIZON} days
          {dueToOpen ? ` · ${dueToOpen} due to open a renewal deal` : ""}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="panel empty">
          <b>Nothing on the radar</b>
          No licence, contract, audit, pentest cycle, open finding or retest window needs attention in the next {HORIZON} days.
        </div>
      ) : (
        <>
          <div className="rd-layout">
            <section className="panel" aria-labelledby="rd-wheel">
              <h2 className="panel-h" id="rd-wheel">
                Wagon wheel <span className="aside">nearer the rope = sooner</span>
              </h2>
              <div className="rd-field">
                <WagonWheel
                  size={460}
                  horizon={HORIZON}
                  items={items.map((i) => ({ n: i.n, label: i.account, reason: i.reason, kind: i.kind, days: i.days }))}
                />
                <p className="label">Rope = due within 30 days · dashed ring = overdue · rings at 30 / 60 / 90 / 120 days</p>
                <WheelLegend kinds={kinds} />
              </div>
            </section>
            <section className="panel" aria-labelledby="rd-order">
              <h2 className="panel-h light" id="rd-order">
                In order of urgency <span className="count">{items.length}</span>
              </h2>
              <ol className="rd-list rd-list-lg">
                {items.map((i) => (
                  <li key={i.key}>
                    <WheelKey n={i.n} kind={i.kind} />
                    <b>{i.account}</b>
                    <span className="rd-reason">{i.reason}</span>
                    <em className={i.days < 0 ? "over" : i.days === 0 ? "today" : undefined}>
                      {i.days < 0 ? `! ${-i.days}d over` : i.days === 0 ? "Today" : `${i.days}d`}
                    </em>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section aria-labelledby="rd-table">
            <div className="section-h">
              <h2 id="rd-table">Every account needing attention</h2>
              <span>renewal deals open at 90 days; audits at 120</span>
            </div>
            <div className="table-wrap">
              <table className="tbl rd-tbl">
                <caption className="sr-only">Radar items with the reason, days left, owner and renewal deal</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Account</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Due</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Renewal deal</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.key} className={i.days < 0 ? "is-stalled" : undefined}>
                      <td className="rd-n">
                        <WheelKey n={i.n} kind={i.kind} />
                      </td>
                      <td>
                        <Link href={`/accounts/${i.accountId}`} className="rd-deal-link">
                          {i.account}
                        </Link>
                      </td>
                      <td className="rd-why">
                        <span className="rd-kind">
                          <i aria-hidden style={{ background: KIND_META[i.kind].color }} />
                          {KIND_META[i.kind].label}
                        </span>
                        <b>{i.reason}</b>
                        {i.detail && <small>{i.detail}</small>}
                      </td>
                      <td className="rd-due">
                        <Due date={i.due} />
                        <small className={i.days < 0 ? "due overdue" : "mute"}>
                          {fmtFull(i.due)} · {daysText(i.days)}
                        </small>
                      </td>
                      <td>
                        {i.ownerName ? (
                          <span className="row">
                            <span className="av sm" aria-hidden>
                              {initials(i.ownerName)}
                            </span>
                            <span className="small">{i.ownerName}</span>
                          </span>
                        ) : (
                          <span className="due overdue">! No owner</span>
                        )}
                      </td>
                      <td>
                        {i.openDeal ? (
                          <Link href={`/deals/${i.openDeal.id}`} className="rd-deal-link">
                            {i.openDeal.ref} open
                          </Link>
                        ) : (
                          <div className="rd-action">
                            {i.dueToOpen ? (
                              <span className="tag warn">Due to open</span>
                            ) : (
                              <span className="rd-wait">Opens at {i.kind === "audit" ? 120 : 90} days</span>
                            )}
                            {canEdit && <OpenRenewalButton itemKey={i.key} account={i.account} />}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
