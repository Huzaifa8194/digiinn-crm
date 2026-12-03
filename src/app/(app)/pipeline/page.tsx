import Link from "next/link";
import Form from "next/form";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Plus, Search, X } from "lucide-react";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { listDealOwners, listHandoverPending, listPipeline, SORTS, type PipelineRow, type SortKey } from "@/lib/data/deals";
import { getRadar } from "@/lib/data/radar";
import { BallLegend, CallMark, Due, LineChip, Over } from "@/components/marks";
import { WagonWheel, WheelKey, WheelLegend, KIND_ORDER } from "@/components/wagon-wheel";
import { LINES, type DealType, type Line } from "@/lib/stages";
import { fmtDate, initials, short, toPkr } from "@/lib/format";
import { CALLS, DEAL_TYPES, triggerLabel, workingDaysLeft } from "../deals/rules";
import { AutoSubmitForm, SearchHotkey } from "./pipeline-controls";
import "./pipeline.css";
import "../radar/radar.css";

export const metadata = { title: "Pipeline" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const Params = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  type: z.enum(["service", "tender", "product", "partner"]).optional().catch(undefined),
  owner: z.uuid().optional().catch(undefined),
  line: z.enum(["offensive", "grc", "soc", "infra", "appdata", "product"]).optional().catch(undefined),
  call: z.string().max(40).optional().catch(undefined),
  closed: z.literal("1").optional().catch(undefined),
  sort: z.enum(SORTS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
});
type P = z.infer<typeof Params>;

const SORT_WORDS: Record<SortKey, string> = {
  account: "account",
  deal: "deal",
  line: "service line",
  value: "value",
  call: "call",
  stage: "stage",
  trigger: "trigger deadline",
  next: "next step due",
  owner: "owner",
};
const defaultDir = (k: SortKey) => (k === "value" ? "desc" : "asc");

function href(p: P, patch: Partial<P>): string {
  const merged = { ...p, ...patch };
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
  if (u.get("sort") === "value" && u.get("dir") !== "asc") {
    u.delete("sort");
    u.delete("dir");
  }
  const s = u.toString();
  return s ? `/pipeline?${s}` : "/pipeline";
}

export default async function PipelinePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  requireCan(user, "pipeline");
  const sp = await searchParams;
  const p = Params.parse(Object.fromEntries(Object.keys(Params.shape).map((k) => [k, one(sp[k])])));
  const calls = (p.call ?? "").split(",").filter((c): c is "commit" | "best" | "pipeline" => CALLS.some((x) => x.value === c));
  const sort: SortKey = p.sort ?? "value";
  const dir = p.dir ?? defaultDir(sort);
  const canEdit = can(user.role, "dealEdit");

  const [{ rows, counts }, owners, radar, pending] = await Promise.all([
    listPipeline({ q: p.q || undefined, type: p.type, owner: p.owner, line: p.line, calls, closed: !!p.closed, sort, dir }),
    listDealOwners(),
    getRadar(user, 90),
    listHandoverPending(),
  ]);

  const open = rows.filter((r) => r.open);
  const openValue = open.reduce((s, r) => s + r.pkr, 0);
  const byCall = (c: string) => open.filter((r) => r.call === c).reduce((s, r) => s + r.pkr, 0);
  const filtered = !!(p.q || p.owner || p.line || calls.length || p.closed);
  const wheelItems = radar.slice(0, 8);

  const toggleCall = (c: string) => {
    // Toggle one call in or out of the shown set; all three (or none) means no filter.
    const shown: string[] = calls.length ? calls : CALLS.map((x) => x.value);
    const next = shown.includes(c) ? shown.filter((x) => x !== c) : [...shown, c];
    return href(p, { call: next.length && next.length < 3 ? CALLS.map((x) => x.value).filter((x) => next.includes(x)).join(",") : undefined });
  };

  return (
    <>
      <div className="grid-2">
        <div className="pl-main">
          <div className="page-head">
            <h1>Pipeline</h1>
            <span className="sub">
              {open.length} open deal{open.length === 1 ? "" : "s"}
              {p.closed ? ` · ${rows.length - open.length} won or lost shown` : ""} · sorted by {SORT_WORDS[sort]}
              {sort === "value" && dir === "desc" ? "" : dir === "asc" ? " (ascending)" : " (descending)"}
            </span>
            <div className="actions">
              <Form action="/pipeline" className="search" role="search" aria-label="Search deals">
                <Search strokeWidth={1.75} aria-hidden />
                <label htmlFor="pipeline-q" className="sr-only">
                  Search accounts, deals, triggers
                </label>
                <input id="pipeline-q" className="input" type="search" name="q" defaultValue={p.q ?? ""} maxLength={100} placeholder="Search accounts, deals, triggers" autoComplete="off" />
                <kbd aria-hidden>/</kbd>
                {p.type && <input type="hidden" name="type" value={p.type} />}
                {p.owner && <input type="hidden" name="owner" value={p.owner} />}
                {p.line && <input type="hidden" name="line" value={p.line} />}
                {p.call && <input type="hidden" name="call" value={p.call} />}
                {p.closed && <input type="hidden" name="closed" value="1" />}
                {p.sort && <input type="hidden" name="sort" value={p.sort} />}
                {p.dir && <input type="hidden" name="dir" value={p.dir} />}
              </Form>
              <SearchHotkey inputId="pipeline-q" />
              {canEdit && (
                <Link href="/deals/new" className="btn primary">
                  <Plus strokeWidth={2} aria-hidden />
                  New deal
                </Link>
              )}
            </div>
          </div>
          <nav className="tabs" aria-label="Deal type">
            <Link href={href(p, { type: undefined })} aria-current={!p.type ? "page" : undefined}>
              All<i>{counts.all}</i>
            </Link>
            {DEAL_TYPES.map((t) => (
              <Link key={t.value} href={href(p, { type: t.value })} aria-current={p.type === t.value ? "page" : undefined}>
                {t.tab}
                <i>{counts[t.value as DealType]}</i>
              </Link>
            ))}
          </nav>

          <AutoSubmitForm className="filters pl-filters" label="Filter deals">
            {p.q && <input type="hidden" name="q" value={p.q} />}
            {p.type && <input type="hidden" name="type" value={p.type} />}
            {p.call && <input type="hidden" name="call" value={p.call} />}
            {p.sort && <input type="hidden" name="sort" value={p.sort} />}
            {p.dir && <input type="hidden" name="dir" value={p.dir} />}
            <label className="pl-dd">
              <span>Owner</span>
              <select className="select" name="owner" defaultValue={p.owner ?? ""}>
                <option value="">Everyone</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.id === user.id ? " (you)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="pl-dd">
              <span>Service line</span>
              <select className="select" name="line" defaultValue={p.line ?? ""}>
                <option value="">All six</option>
                {(Object.keys(LINES) as Line[]).map((l) => (
                  <option key={l} value={l}>
                    {LINES[l].label}
                  </option>
                ))}
              </select>
            </label>
            <div className="seg" role="group" aria-label="Forecast call">
              {CALLS.map((c) => {
                const on = !calls.length || calls.includes(c.value);
                return (
                  <Link key={c.value} href={toggleCall(c.value)} aria-current={on ? "true" : undefined} aria-label={`${c.label}: ${on ? "shown" : "hidden"}`}>
                    <i className={`call-mark ${c.value}`} aria-hidden />
                    {c.label}
                  </Link>
                );
              })}
            </div>
            <label className="check pl-check">
              <input type="checkbox" name="closed" value="1" defaultChecked={!!p.closed} />
              Show won &amp; lost
            </label>
            {filtered && (
              <Link href={href({}, { type: p.type })} className="btn ghost sm">
                <X strokeWidth={1.75} aria-hidden />
                Clear
              </Link>
            )}
            <span className="pl-summary">
              Commit <b>PKR {short(byCall("commit"))}</b> · Best case <b>{short(byCall("best"))}</b>
            </span>
          </AutoSubmitForm>

          <div className="table-wrap">
            <table className="tbl pl-tbl">
              <caption className="sr-only">
                Deals, sorted by {SORT_WORDS[sort]} {dir === "asc" ? "ascending" : "descending"}. Each row opens the deal.
              </caption>
              <thead>
                <tr>
                  {(
                    [
                      ["account", "Account"],
                      ["deal", "Deal"],
                      ["line", "Line"],
                      ["value", "Value"],
                      ["call", "Call"],
                      ["stage", "Stage"],
                      ["trigger", "Trigger"],
                      ["next", "Next step"],
                      ["owner", "Owner"],
                    ] as [SortKey, string][]
                  ).map(([k, label]) => {
                    const on = sort === k;
                    const nextDir = on ? (dir === "asc" ? "desc" : "asc") : defaultDir(k);
                    const Icon = on ? (dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                    return (
                      <th key={k} scope="col" className={k === "value" ? "r" : undefined} aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                        <Link href={href(p, { sort: k, dir: nextDir })}>
                          {label}
                          <Icon strokeWidth={2} aria-hidden />
                        </Link>
                      </th>
                    );
                  })}
                  <th scope="col">This over</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <DealRow key={r.id} r={r} />
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10}>
                      <div className="empty">
                        {filtered || p.type ? (
                          <>
                            <b>No deals match</b>
                            Nothing fits these filters.{" "}
                            <Link href="/pipeline" className="pl-link">
                              Clear the filters
                            </Link>{" "}
                            to see the whole pipeline.
                          </>
                        ) : (
                          <>
                            <b>No open deals</b>
                            {canEdit ? "Start the chase: open a deal from a lead or with New deal." : "When sales opens deals they appear here."}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="tbl-foot">
            <span>
              <b>{rows.length}</b> deal{rows.length === 1 ? "" : "s"} · open value <b>PKR {short(openValue)}</b>
            </span>
            <span className="pl-legend">
              <BallLegend />
            </span>
          </div>
        </div>

        <aside className="side-col" aria-label="Renewals and handovers">
          <section aria-labelledby="pl-radar">
            <div className="section-h">
              <h2 id="pl-radar">Renewal radar</h2>
              <span>
                next 90 days · {radar.length}
              </span>
              <Link href="/radar" className="pl-open">
                Open
                <ChevronRight strokeWidth={2} aria-hidden />
              </Link>
            </div>
            {radar.length ? (
              <>
                <div className="pl-wheel">
                  <WagonWheel
                    size={264}
                    horizon={90}
                    items={wheelItems.map((i) => ({ n: i.n, label: i.account, reason: i.reason, kind: i.kind, days: i.days }))}
                  />
                </div>
                <p className="label pl-rope">Boundary rope = due within 30 days</p>
                <ol className="rd-list" aria-label="Radar items, most urgent first">
                  {wheelItems.map((i) => (
                    <li key={i.key}>
                      <WheelKey n={i.n} kind={i.kind} />
                      <b>{i.account}</b>
                      <span className="rd-reason">{i.reason}</span>
                      <DaysLeft days={i.days} />
                    </li>
                  ))}
                </ol>
                {radar.length > wheelItems.length && (
                  <p className="small mute pl-more">
                    <Link href="/radar" className="pl-link">
                      {radar.length - wheelItems.length} more on the radar
                    </Link>
                  </p>
                )}
                <div className="pl-wheel-legend">
                  <WheelLegend kinds={KIND_ORDER.filter((k) => wheelItems.some((i) => i.kind === k))} />
                </div>
              </>
            ) : (
              <div className="empty panel">
                <b>Nothing due in 90 days</b>
                No licence, contract, audit or retest needs a renewal conversation yet.
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="pl-handover">
            <h2 className="panel-h" id="pl-handover">
              Handover pending <span className="count">{pending.length}</span>
              <span className="aside">Won → Delivery</span>
            </h2>
            {pending.length ? (
              <ul>
                {pending.map((h) => {
                  const left = h.handoverDue ? workingDaysLeft(h.handoverDue) : null;
                  const late = left !== null && left < 0;
                  return (
                    <li key={h.id}>
                      <Link href={`/deals/${h.id}`} className="panel-row pl-ho">
                        <span className="pl-ho-body">
                          <b>{h.account}</b>
                          <small>
                            {h.title} · {h.currency} {short(Number(h.value))} · won {fmtDate(h.wonAt)}
                          </small>
                          <small className={late ? "pl-late" : "pl-clock"}>
                            {left === null
                              ? "No clock set"
                              : late
                                ? `! Overdue ${-left} day${left === -1 ? "" : "s"}`
                                : left === 0
                                  ? "Due today"
                                  : `${left} working day${left === 1 ? "" : "s"} left`}
                            {!h.submittedAt ? " · packet not submitted" : ""}
                          </small>
                        </span>
                        <ChevronRight className="end" strokeWidth={1.75} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty">
                <b>No handovers waiting</b>
                When a deal is marked Won, it waits here until Delivery accepts the packet.
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

function DaysLeft({ days }: { days: number }) {
  if (days < 0) return <em className="over">! {-days}d over</em>;
  if (days === 0) return <em className="today">Today</em>;
  return <em>{days}d</em>;
}

function DealRow({ r }: { r: PipelineRow }) {
  const won = r.stage === "Won";
  const lost = r.stage === "Lost";
  const foreign = r.currency !== "PKR";
  const cls = ["row-link", r.stalled !== null ? "is-stalled" : "", won ? "is-won" : ""].filter(Boolean).join(" ");
  const sub = [r.city, r.industry].filter(Boolean).join(" · ");
  return (
    <tr className={cls}>
      <td className="pl-acct">
        <Link className="cover" href={`/deals/${r.id}`}>
          <b>{r.accountName}</b>
        </Link>
        {sub && <small>{sub}</small>}
      </td>
      <td className="pl-deal">
        <b title={r.title}>{r.title}</b>
        {won && r.handover === "pending" && <span className="tag won">Won · handover pending</span>}
        {won && r.handover === "rejected" && <span className="tag warn">Won · handover rejected</span>}
        {won && r.handover === "accepted" && <span className="tag won">Won</span>}
        {lost && <span className="tag lost">Lost</span>}
        {r.stalled !== null && <span className="tag stalled">Stalled {r.stalled} days</span>}
        {!won && !lost && r.stalled === null && <small>{r.ref}</small>}
      </td>
      <td>
        <LineChip line={r.line} product={r.product} />
      </td>
      <td className="r">
        <span className="money">
          {r.currency} {short(r.value)}
        </span>
        {foreign && <small>≈ PKR {short(toPkr(r.value, r.fxRate))}</small>}
      </td>
      <td>
        <CallMark call={r.call} />
      </td>
      <td className="pl-stage">{r.stage}</td>
      <td className="pl-trigger">
        {r.triggerFramework || r.triggerKind ? (
          <>
            <b title={r.triggerFramework ?? undefined}>{r.triggerFramework ?? triggerLabel(r.triggerKind)}</b>
            {r.triggerDeadline ? <Due date={r.triggerDeadline} /> : <small>{triggerLabel(r.triggerKind)}</small>}
          </>
        ) : (
          <span className="mute">—</span>
        )}
      </td>
      <td className="pl-next">
        {r.nextStep ? (
          <>
            <b title={r.nextStep}>{r.nextStep}</b>
            <Due date={r.nextStepDue} />
          </>
        ) : (
          <span className={r.open ? "due overdue" : "mute"}>{r.open ? "! No next step" : "—"}</span>
        )}
      </td>
      <td>
        {r.ownerName ? (
          <span className="av sm" title={r.ownerName}>
            {initials(r.ownerName)}
            <span className="sr-only">{r.ownerName}</span>
          </span>
        ) : (
          <span className="mute small">None</span>
        )}
      </td>
      <td>
        <Over balls={r.balls} />
      </td>
    </tr>
  );
}
