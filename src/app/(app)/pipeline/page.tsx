import Link from "next/link";
import Form from "next/form";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Search, X } from "lucide-react";
import { CurrencyCircleDollar, Handshake, ListBullets, Plus, SealCheck, SquaresFour, Warning } from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import { listDealOwners, listHandoverPending, listPipeline, SORTS, type PipelineRow, type SortKey } from "@/lib/data/deals";
import { getRadar } from "@/lib/data/radar";
import { BallLegend, CallMark, Due, LineChip, Over, lineColor } from "@/components/marks";
import { DaysBadge, KindIcon, WagonWheel, WheelKey, WheelLegend, KIND_ORDER, WHEEL_CAPTION } from "@/components/wagon-wheel";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { LINES, LOST, PIPELINES, dealThread, type DealType, type Line } from "@/lib/stages";
import { fmtDate, initials, short, toPkr } from "@/lib/format";
import { CALLS, DEAL_TYPES, stepMeans, triggerLabel, workingDaysLeft } from "../deals/rules";
import { AutoSubmitForm, SearchHotkey } from "./pipeline-controls";
import "./pipeline.css";
import "../radar/radar.css";

export const metadata = { title: "Deals" };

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
  view: z.enum(["board", "list"]).optional().catch(undefined),
});
type P = z.infer<typeof Params>;

const SORT_WORDS: Record<SortKey, string> = {
  account: "client",
  deal: "deal",
  line: "service",
  value: "value",
  call: "confidence",
  stage: "step",
  trigger: "their deadline",
  next: "next step date",
  owner: "owner",
};
const defaultDir = (k: SortKey) => (k === "value" ? "desc" : "asc");

/** With "All" types, the board groups every deal type's steps into the four shared phases. */
const PHASES = [
  { key: "signal", title: "First signal", hint: "We've heard they may need something." },
  { key: "qualify", title: "Checking it's real", hint: "A real need, a budget and someone who decides." },
  { key: "scope", title: "Scoping & price", hint: "Working out the job and sending the price." },
  { key: "won", title: "Won", hint: "Signed. Waiting for the handover to Delivery." },
] as const;

function href(p: P, patch: Partial<P>): string {
  const merged = { ...p, ...patch };
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
  if (u.get("sort") === "value" && u.get("dir") !== "asc") {
    u.delete("sort");
    u.delete("dir");
  }
  if (u.get("view") === "board") u.delete("view");
  const s = u.toString();
  return s ? `/pipeline?${s}` : "/pipeline";
}

type Column = { key: string; title: string; sub?: string; hint: string; rows: PipelineRow[]; lost?: boolean };

function boardColumns(rows: PipelineRow[], type: DealType | undefined, closed: boolean): Column[] {
  const cols: Column[] = type
    ? PIPELINES[type].map((s, i, all) => ({
        key: s.stage,
        title: s.stage,
        sub: `Step ${i + 1} of ${all.length}`,
        hint: stepMeans(s.stage),
        rows: rows.filter((r) => r.stage === s.stage),
      }))
    : PHASES.map((ph) => ({
        key: ph.key,
        title: ph.title,
        hint: ph.key === "won" && closed ? "Signed by the client." : ph.hint,
        rows: rows.filter((r) => r.stage !== LOST && dealThread(r.type, r.stage) === ph.key),
      }));
  if (closed) cols.push({ key: LOST, title: "Lost", hint: "The client said no. Move one back to a step to reopen it.", rows: rows.filter((r) => r.stage === LOST), lost: true });
  return cols;
}

export default async function PipelinePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  requireCan(user, "pipeline");
  const sp = await searchParams;
  const p = Params.parse(Object.fromEntries(Object.keys(Params.shape).map((k) => [k, one(sp[k])])));
  const calls = (p.call ?? "").split(",").filter((c): c is "commit" | "best" | "pipeline" => CALLS.some((x) => x.value === c));
  const sort: SortKey = p.sort ?? "value";
  const dir = p.dir ?? defaultDir(sort);
  const view = p.view ?? "board";
  const canEdit = can(user.role, "dealEdit");

  const [{ rows, counts }, owners, radar, pending] = await Promise.all([
    listPipeline({ q: p.q || undefined, type: p.type, owner: p.owner, line: p.line, calls, closed: !!p.closed, sort, dir }),
    listDealOwners(),
    getRadar(user, 90),
    listHandoverPending(),
  ]);

  const open = rows.filter((r) => r.open);
  const openValue = open.reduce((s, r) => s + r.pkr, 0);
  const sureValue = open.filter((r) => r.call === "commit").reduce((s, r) => s + r.pkr, 0);
  const needNudge = open.filter((r) => r.stalled !== null || !r.nextStep).length;
  const filtered = !!(p.q || p.owner || p.line || calls.length || p.closed);
  const wheelItems = radar.slice(0, 8);
  const linesShown = (Object.keys(LINES) as Line[]).filter((l) => rows.some((r) => r.line === l));

  const toggleCall = (c: string) => {
    // Toggle one confidence level in or out of the shown set; all three (or none) means no filter.
    const shown: string[] = calls.length ? calls : CALLS.map((x) => x.value);
    const next = shown.includes(c) ? shown.filter((x) => x !== c) : [...shown, c];
    return href(p, { call: next.length && next.length < 3 ? CALLS.map((x) => x.value).filter((x) => next.includes(x)).join(",") : undefined });
  };

  const hidden = (skip: (keyof P)[]) =>
    (["q", "type", "owner", "line", "call", "closed", "sort", "dir", "view"] as (keyof P)[])
      .filter((k) => !skip.includes(k) && p[k])
      .map((k) => <input key={k} type="hidden" name={k} value={p[k] as string} />);

  return (
    <>
      <div className="grid-2">
        <div className="pl-main">
          <div className="page-head">
            <h1>Deals</h1>
            <span className="sub">
              {open.length} open deal{open.length === 1 ? "" : "s"}
              {p.closed ? ` · ${rows.length - open.length} won or lost shown` : ""}
            </span>
            <div className="actions">
              <Form action="/pipeline" className="search" role="search" aria-label="Search deals">
                <Search strokeWidth={1.75} aria-hidden />
                <label htmlFor="pipeline-q" className="sr-only">
                  Search clients, deals and next steps
                </label>
                <input id="pipeline-q" className="input" type="search" name="q" defaultValue={p.q ?? ""} maxLength={100} placeholder="Search clients or deals" autoComplete="off" />
                <kbd aria-hidden>/</kbd>
                {hidden(["q"])}
              </Form>
              <SearchHotkey inputId="pipeline-q" />
              {canEdit && (
                <Link href="/deals/new" className="btn primary">
                  <Plus size={16} weight="bold" aria-hidden />
                  New deal
                </Link>
              )}
            </div>
          </div>

          <PageGuide
            id="deals"
            title="What is the Deals page?"
            art={<Illo name="handshake" size={150} />}
            lead={
              <>
                Every piece of work we&apos;re trying to sell, from the first chat to a signed contract. Each card is one <Term k="deal" />: it moves left
                to right, one <Term k="stage">step</Term> at a time, until the client says yes (won) or no (lost).
              </>
            }
            points={[
              "Open a card to log a call or email, set the next step, or move it on.",
              <>
                <Term k="call" /> is how sure the owner is it will be signed: Sure, Likely or Early.
              </>,
              "A red date is late. A Stalled badge means it has gone quiet: chase it.",
              <>
                When a deal is won, fill in the <Term k="handover">handover form</Term> so Delivery can start.
              </>,
            ]}
          />

          <div className="pl-stats">
            <div className="pl-stat">
              <span aria-hidden>
                <Handshake size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{open.length}</b>
                <small>open deal{open.length === 1 ? "" : "s"}</small>
              </div>
            </div>
            <div className="pl-stat">
              <span aria-hidden>
                <CurrencyCircleDollar size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">PKR {short(openValue)}</b>
                <small>total value of open deals</small>
              </div>
            </div>
            <div className="pl-stat gold">
              <span aria-hidden>
                <SealCheck size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">PKR {short(sureValue)}</b>
                <small>marked Sure to sign</small>
              </div>
            </div>
            <div className={`pl-stat${needNudge ? " warn" : ""}`}>
              <span aria-hidden>
                <Warning size={24} weight="duotone" />
              </span>
              <div>
                <b className="num">{needNudge}</b>
                <small>{needNudge === 1 ? "needs a nudge (stalled or no next step)" : "need a nudge (stalled or no next step)"}</small>
              </div>
            </div>
          </div>

          <nav className="tabs" aria-label="Kind of deal">
            <Link href={href(p, { type: undefined })} aria-current={!p.type ? "page" : undefined}>
              All<i>{counts.all}</i>
            </Link>
            {DEAL_TYPES.map((t) => (
              <Link key={t.value} href={href(p, { type: t.value })} aria-current={p.type === t.value ? "page" : undefined} title={t.plain}>
                {t.tab}
                <i>{counts[t.value as DealType]}</i>
              </Link>
            ))}
          </nav>

          <AutoSubmitForm className="filters pl-filters" label="Filter deals">
            {hidden(["owner", "line", "closed"])}
            <div className="seg pl-view" role="group" aria-label="View">
              <Link href={href(p, { view: undefined })} aria-current={view === "board" ? "true" : undefined}>
                <SquaresFour size={15} weight="duotone" aria-hidden />
                Board
              </Link>
              <Link href={href(p, { view: "list" })} aria-current={view === "list" ? "true" : undefined}>
                <ListBullets size={15} weight="duotone" aria-hidden />
                List
              </Link>
            </div>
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
              <span>Service</span>
              <select className="select" name="line" defaultValue={p.line ?? ""}>
                <option value="">All six</option>
                {(Object.keys(LINES) as Line[]).map((l) => (
                  <option key={l} value={l}>
                    {LINES[l].label}
                  </option>
                ))}
              </select>
            </label>
            <div className="seg" role="group" aria-label="Show confidence levels">
              {CALLS.map((c) => {
                const on = !calls.length || calls.includes(c.value);
                return (
                  <Link key={c.value} href={toggleCall(c.value)} aria-current={on ? "true" : undefined} aria-label={`${c.label}: ${on ? "shown" : "hidden"}`} title={c.plain}>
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
              <Link href={href({}, { type: p.type, view: p.view })} className="btn ghost sm">
                <X strokeWidth={1.75} aria-hidden />
                Clear filters
              </Link>
            )}
          </AutoSubmitForm>

          {rows.length === 0 ? (
            <div className="panel empty-state">
              {filtered || p.type ? (
                <>
                  <Illo name="empty" size={120} />
                  <b>No deals match</b>
                  <p>Nothing fits these filters. Clear them to see every deal.</p>
                  <Link href={href({}, { view: p.view })} className="btn">
                    Clear the filters
                  </Link>
                </>
              ) : (
                <>
                  <Illo name="handshake" size={120} />
                  <b>No deals yet</b>
                  <p>A deal is a piece of work we&apos;re trying to sell. Start one from a new enquiry, or write one down yourself.</p>
                  {canEdit ? (
                    <Link href="/deals/new" className="btn primary">
                      Start a new deal
                    </Link>
                  ) : (
                    <p className="small">When sales starts a deal, it appears here.</p>
                  )}
                </>
              )}
            </div>
          ) : view === "board" ? (
            <Board cols={boardColumns(rows, p.type, !!p.closed)} showStep={!p.type} />
          ) : (
            <ListView rows={rows} p={p} sort={sort} dir={dir} />
          )}

          <div className="tbl-foot pl-legends">
            {rows.length > 0 && (
              <span>
                <b>{rows.length}</b> deal{rows.length === 1 ? "" : "s"} shown · sorted by {SORT_WORDS[sort]}
              </span>
            )}
            <BallLegend />
            <span className="pl-legend-call">
              Confidence:
              {CALLS.map((c) => (
                <span key={c.value} title={c.plain}>
                  <i className={`call-mark ${c.value}`} aria-hidden />
                  {c.label}
                </span>
              ))}
            </span>
            {view === "board" && linesShown.length > 0 && (
              <span className="pl-legend-lines">
                Card colour = service:
                {linesShown.map((l) => (
                  <LineChip key={l} line={l} />
                ))}
              </span>
            )}
          </div>
        </div>

        <aside className="side-col" aria-label="Renewals and handovers">
          <section aria-labelledby="pl-radar">
            <div className="section-h">
              <h2 id="pl-radar">
                <Term k="renewal">Renewals</Term> coming up
              </h2>
              <span>next 90 days · {radar.length}</span>
              <Link href="/radar" className="pl-open">
                See all
                <ChevronRight strokeWidth={2} aria-hidden />
              </Link>
            </div>
            {radar.length ? (
              <>
                <div className="pl-wheel">
                  <WagonWheel
                    size={264}
                    horizon={90}
                    items={wheelItems.map((i) => ({ n: i.n, label: i.account, reason: i.plain, kind: i.kind, days: i.days }))}
                  />
                </div>
                <p className="pl-rope">{WHEEL_CAPTION}</p>
                <ol className="rd-list" aria-label="Renewals, most urgent first">
                  {wheelItems.map((i) => (
                    <li key={i.key}>
                      <WheelKey n={i.n} kind={i.kind} />
                      <KindIcon kind={i.kind} size={14} />
                      <span className="pl-rd-body">
                        <b>{i.account}</b>
                        <span className="rd-reason">{i.plain}</span>
                      </span>
                      <DaysBadge days={i.days} />
                    </li>
                  ))}
                </ol>
                {radar.length > wheelItems.length && (
                  <p className="small mute pl-more">
                    <Link href="/radar" className="pl-link">
                      {radar.length - wheelItems.length} more on Renewals
                    </Link>
                  </p>
                )}
                <div className="pl-wheel-legend">
                  <WheelLegend kinds={KIND_ORDER.filter((k) => wheelItems.some((i) => i.kind === k))} />
                </div>
              </>
            ) : (
              <div className="panel empty-state">
                <Illo name="allclear" size={100} />
                <b>Nothing due in 90 days</b>
                <p>No licence, contract, audit or security test needs a renewal conversation yet.</p>
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="pl-handover">
            <h2 className="panel-h" id="pl-handover">
              <Term k="handover">Handover waiting</Term> <span className="count">{pending.length}</span>
              <span className="aside">Sales → Delivery</span>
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
                              ? "No deadline set"
                              : late
                                ? `! ${-left} day${left === -1 ? "" : "s"} late`
                                : left === 0
                                  ? "Due today"
                                  : `${left} working day${left === 1 ? "" : "s"} left`}
                            {!h.submittedAt ? " · sales still filling in the form" : " · with Delivery to accept"}
                          </small>
                        </span>
                        <ChevronRight className="end" strokeWidth={1.75} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="empty-state">
                <Illo name="handover" size={100} />
                <b>No handovers waiting</b>
                <p>When a deal is won, it waits here until Delivery accepts the handover form and the project starts.</p>
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

/* ---------- Board ---------- */

function Board({ cols, showStep }: { cols: Column[]; showStep: boolean }) {
  return (
    <>
      {cols.length > 4 && <p className="pl-board-hint">Scroll sideways to see every step.</p>}
      <div className="pl-board">
        {cols.map((c) => {
          const total = c.rows.reduce((s, r) => s + r.pkr, 0);
          return (
            <section key={c.key} className={`pl-col${c.lost ? " lost" : ""}`} aria-labelledby={`col-${c.key.replace(/\W+/g, "-")}`}>
              <header className="pl-col-h" title={c.hint}>
                <div className="pl-col-t">
                  <h2 id={`col-${c.key.replace(/\W+/g, "-")}`}>{c.title}</h2>
                  <span className="pl-col-n" aria-label={`${c.rows.length} deals`}>
                    {c.rows.length}
                  </span>
                </div>
                {c.sub && <span className="pl-col-sub">{c.sub}</span>}
                <span className="pl-col-v num">PKR {short(total)}</span>
                <span className="pl-col-hint">{c.hint}</span>
              </header>
              <ul className="pl-cards">
                {c.rows.map((r) => (
                  <li key={r.id}>
                    <DealCard r={r} showStep={showStep} />
                  </li>
                ))}
                {c.rows.length === 0 && <li className="pl-col-empty">No deals at this step</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

function DealCard({ r, showStep }: { r: PipelineRow; showStep: boolean }) {
  const won = r.stage === "Won";
  const lost = r.stage === LOST;
  const foreign = r.currency !== "PKR";
  return (
    <Link href={`/deals/${r.id}`} className={`pl-card${r.stalled !== null ? " is-stalled" : ""}${lost ? " is-lost" : ""}`} style={{ ["--c" as string]: lineColor(r.line) }}>
      <span className="pl-card-client">{r.accountName}</span>
      <b className="pl-card-title">{r.title}</b>
      <span className="pl-card-value num">
        {r.currency} {short(r.value)}
        {foreign && <small> ≈ PKR {short(toPkr(r.value, r.fxRate))}</small>}
      </span>
      <span className="pl-card-tags">
        <CallMark call={r.call} />
        {r.stalled !== null && (
          <span className="tag stalled" title="No reply to the last two contacts, or the next step is more than 3 days late">
            Stalled {r.stalled}d
          </span>
        )}
        {won && r.handover === "pending" && <span className="tag won">Handover waiting</span>}
        {won && r.handover === "rejected" && <span className="tag warn">Handover sent back</span>}
        {lost && <span className="tag lost">Lost</span>}
      </span>
      <span className="pl-card-over">
        <Over balls={r.balls} />
      </span>
      <span className="pl-card-next">
        {r.nextStep ? (
          <>
            <span className="pl-card-next-t">Next: {r.nextStep}</span>
            <Due date={r.nextStepDue} />
          </>
        ) : r.open ? (
          <span className="due overdue">! No next step</span>
        ) : (
          <span className="mute">Closed</span>
        )}
      </span>
      <span className="pl-card-foot">
        <LineChip line={r.line} product={r.product} />
        {showStep && <span className="pl-card-step">{r.stage}</span>}
        {r.ownerName ? (
          <span className="av sm" title={`Owner: ${r.ownerName}`}>
            {initials(r.ownerName)}
            <span className="sr-only">Owner: {r.ownerName}</span>
          </span>
        ) : (
          <span className="small mute">No owner</span>
        )}
      </span>
    </Link>
  );
}

/* ---------- List ---------- */

function ListView({ rows, p, sort, dir }: { rows: PipelineRow[]; p: P; sort: SortKey; dir: "asc" | "desc" }) {
  return (
    <div className="table-wrap">
      <table className="tbl pl-tbl">
        <caption className="sr-only">
          Deals, sorted by {SORT_WORDS[sort]} {dir === "asc" ? "ascending" : "descending"}. Each row opens the deal.
        </caption>
        <thead>
          <tr>
            {(
              [
                ["account", "Client"],
                ["deal", "Deal"],
                ["line", "Service"],
                ["value", "Value"],
                ["call", "Confidence"],
                ["stage", "Step"],
                ["trigger", "Why they're buying"],
                ["next", "Next step"],
                ["owner", "Owner"],
              ] as [SortKey, string][]
            ).map(([k, label]) => {
              const on = sort === k;
              const nextDir = on ? (dir === "asc" ? "desc" : "asc") : defaultDir(k);
              const Icon = on ? (dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th key={k} scope="col" className={k === "value" ? "r" : undefined} aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                  <Link href={href(p, { sort: k, dir: nextDir })} title={`Sort by ${SORT_WORDS[k]}`}>
                    {label}
                    <Icon strokeWidth={2} aria-hidden />
                  </Link>
                </th>
              );
            })}
            <th scope="col">Recent contact</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <DealRow key={r.id} r={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DealRow({ r }: { r: PipelineRow }) {
  const won = r.stage === "Won";
  const lost = r.stage === LOST;
  const foreign = r.currency !== "PKR";
  const cls = ["row-link", r.stalled !== null ? "is-stalled" : "", won ? "is-won" : ""].filter(Boolean).join(" ");
  const sub = [r.city, r.industry].filter(Boolean).join(" · ");
  return (
    <tr className={cls}>
      <td className="pl-acct">
        <span className="pl-dot" style={{ ["--c" as string]: lineColor(r.line) }} aria-hidden />
        <Link className="cover" href={`/deals/${r.id}`}>
          <b>{r.accountName}</b>
        </Link>
        {sub && <small>{sub}</small>}
      </td>
      <td className="pl-deal">
        <b title={r.title}>{r.title}</b>
        {won && r.handover === "pending" && <span className="tag won">Won · handover waiting</span>}
        {won && r.handover === "rejected" && <span className="tag warn">Won · handover sent back</span>}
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
          <span className="mute">Not known yet</span>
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
          <span className="mute small">Nobody</span>
        )}
      </td>
      <td>
        <Over balls={r.balls} />
      </td>
    </tr>
  );
}
