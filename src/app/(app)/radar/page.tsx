import Link from "next/link";
import { ArrowsClockwise, CalendarCheck, Lightning, Warning } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { getRadar } from "@/lib/data/radar";
import { DaysBadge, KindIcon, KIND_META, KIND_ORDER, WagonWheel, WheelKey, WheelLegend, WHEEL_CAPTION } from "@/components/wagon-wheel";
import { PageGuide, Term, Visibility } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { fmtFull, initials } from "@/lib/format";
import { OpenRenewalButton } from "./open-renewal";
import "./radar.css";

export const metadata = { title: "Renewals" };

const HORIZON = 120;

export default async function RadarPage() {
  const user = await requireUser();
  requireCan(user, "radar");
  const canEdit = can(user.role, "dealEdit");
  const items = await getRadar(user, HORIZON);
  const late = items.filter((i) => i.days < 0).length;
  const dueToOpen = items.filter((i) => i.dueToOpen).length;
  const covered = items.filter((i) => i.openDeal).length;
  const kinds = KIND_ORDER.filter((k) => items.some((i) => i.kind === k));

  return (
    <>
      <div className="page-head">
        <h1>Renewals</h1>
        <span className="sub">
          {items.length} client{items.length === 1 ? "" : "s"} need attention in the next {HORIZON} days
        </span>
      </div>

      <PageGuide
        id="radar"
        title="What is Renewals?"
        art={<Illo name="renew" size={150} />}
        lead={
          <>
            Clients whose licence, contract, yearly security test or audit is coming up. Spotting them early means we offer the next
            round before it runs out, instead of the client finding someone else. (A <Term k="renewal" /> is that next round.)
          </>
        }
        points={[
          "The list is sorted by urgency: the top one needs attention first.",
          "“Time to act” means it's within 90 days (120 for audits) and nobody has opened a deal for it yet.",
          "Press “Open renewal deal” to put it on the Deals board with a ready-made next step.",
        ]}
      />

      {items.length === 0 ? (
        <div className="panel empty-state">
          <Illo name="allclear" size={130} />
          <b>Nothing needs renewing right now</b>
          <p>No licence, contract, security test, audit or open security problem is due in the next {HORIZON} days. New ones appear here by themselves.</p>
          <Link href="/pipeline" className="btn">
            Go to Deals
          </Link>
        </div>
      ) : (
        <>
          <div className="rd-stats">
            <div className="rd-stat">
              <span aria-hidden>
                <ArrowsClockwise size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{items.length}</b>
                <small>coming up in the next {HORIZON} days</small>
              </div>
            </div>
            <div className={`rd-stat${late ? " warn" : ""}`}>
              <span aria-hidden>
                <Warning size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{late}</b>
                <small>{late === 1 ? "is already late" : "are already late"}</small>
              </div>
            </div>
            <div className={`rd-stat${dueToOpen ? " gold" : ""}`}>
              <span aria-hidden>
                <Lightning size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{dueToOpen}</b>
                <small>time to act: no deal open yet</small>
              </div>
            </div>
            <div className="rd-stat">
              <span aria-hidden>
                <CalendarCheck size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{covered}</b>
                <small>already have a renewal deal</small>
              </div>
            </div>
          </div>

          <div className="rd-layout">
            <section className="panel" aria-labelledby="rd-wheel">
              <h2 className="panel-h" id="rd-wheel">
                At a glance <span className="aside">nearer the edge = sooner</span>
              </h2>
              <div className="rd-field">
                <WagonWheel
                  size={460}
                  horizon={HORIZON}
                  items={items.map((i) => ({ n: i.n, label: i.account, reason: i.plain, kind: i.kind, days: i.days }))}
                />
                <p className="rd-caption">{WHEEL_CAPTION} Each ring is 30 days; a dashed circle around a dot means it&apos;s late.</p>
                <WheelLegend kinds={kinds} />
              </div>
            </section>
            <section className="panel" aria-labelledby="rd-order">
              <h2 className="panel-h light" id="rd-order">
                Most urgent first <span className="count">{items.length}</span>
              </h2>
              <ol className="rd-list rd-list-lg">
                {items.map((i) => (
                  <li key={i.key}>
                    <WheelKey n={i.n} kind={i.kind} />
                    <KindIcon kind={i.kind} size={16} />
                    <span className="rd-item-body">
                      <b>{i.account}</b>
                      <span className="rd-reason">{i.plain}</span>
                    </span>
                    <DaysBadge days={i.days} />
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section aria-labelledby="rd-table">
            <div className="section-h">
              <h2 id="rd-table">Every client needing attention</h2>
            </div>
            <p className="rd-section-note">
              <span>We open a renewal deal 90 days before the date (120 days for audits), so there&apos;s time to agree the next round.</span>
              {user.role !== "sales" && <Visibility>Security problems and re-check windows show only to admins and each client&apos;s project team</Visibility>}
            </p>
            <div className="table-wrap">
              <table className="tbl rd-tbl">
                <caption className="sr-only">Clients needing attention, with the reason, the date, who looks after them and their renewal deal</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Client</th>
                    <th scope="col">Why it needs attention</th>
                    <th scope="col">When</th>
                    <th scope="col">Looks after them</th>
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
                        <div className="rd-why-cell">
                          <KindIcon kind={i.kind} />
                          <div>
                            <b>{i.plain}</b>
                            <span className="rd-kind">{KIND_META[i.kind].label}</span>
                            {i.detail && <small>{i.detail}</small>}
                          </div>
                        </div>
                      </td>
                      <td className="rd-due">
                        <DaysBadge days={i.days} />
                        <small className="mute">{fmtFull(i.due)}</small>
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
                          <span className="due overdue">! Nobody yet</span>
                        )}
                      </td>
                      <td>
                        {i.openDeal ? (
                          <Link href={`/deals/${i.openDeal.id}`} className="rd-deal-link">
                            Deal {i.openDeal.ref} is open
                          </Link>
                        ) : (
                          <div className="rd-action">
                            {i.dueToOpen ? (
                              <span className="tag warn" title="Within the renewal window and no deal is open yet">
                                Time to act
                              </span>
                            ) : (
                              <span className="rd-wait">Suggested from {i.kind === "audit" ? 120 : 90} days before</span>
                            )}
                            {canEdit ? (
                              <OpenRenewalButton itemKey={i.key} account={i.account} reason={i.plain} />
                            ) : (
                              <span className="rd-wait">Sales opens renewal deals</span>
                            )}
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
