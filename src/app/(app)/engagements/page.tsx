import Link from "next/link";
import { Broadcast, ClipboardText, Eye, Hourglass, Key, Rows, ShieldCheckered, SquaresFour, WarningCircle, WarningDiamond, Stack } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { isOffensive, listEngagements, pastTesting, TABS, type EngRow, type TabKey } from "@/lib/data/engagements";
import { fmtDate, initials } from "@/lib/format";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { Avatars, ReadyDots, StatusBadge, StepBar, TypeChip, TypeIcon } from "./_components/bits";
import "./engagements.css";

export const metadata = { title: "Projects" };

type Search = { type?: string; view?: string; who?: string };

const TAB_ICON = { all: Stack, offensive: ShieldCheckered, grc: ClipboardText, soc: Eye, licence: Key } as const;
const TONE_ORDER = { live: 0, bad: 1, warn: 2, ok: 3, info: 4, done: 5 } as const;

export default async function EngagementsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  requireCan(user, "engagements");
  const sp = await searchParams;
  const tab: TabKey = (TABS.find((t) => t.key === sp.type)?.key ?? "all") as TabKey;
  // Delivery always sees only their own projects; admin and sales can narrow to "Mine".
  // (`view=mine` is the old link and still works.)
  const mine = user.role === "delivery" ? true : sp.who === "mine" || sp.view === "mine";
  const layout: "cards" | "list" = sp.view === "list" ? "list" : "cards";
  const { rows, counts, detail } = await listEngagements(user, { tab, mine });

  const href = (p: { type?: string; who?: string; view?: string }) => {
    const q = new URLSearchParams();
    const t = p.type ?? tab;
    const w = p.who ?? (mine ? "mine" : "all");
    const v = p.view ?? layout;
    if (t !== "all") q.set("type", t);
    if (user.role !== "delivery" && w === "mine") q.set("who", "mine");
    if (v === "list") q.set("view", "list");
    const s = q.toString();
    return s ? `/engagements?${s}` : "/engagements";
  };

  const sorted = [...rows].sort((a, b) => TONE_ORDER[a.badge.tone] - TONE_ORDER[b.badge.tone]);
  const live = rows.filter((r) => r.state === "Testing live").length;
  const waiting = rows.filter((r) => r.badge.text === "Waiting for safety checks").length;
  const attention = rows.filter((r) => r.badge.tone === "bad").length;
  const exposed = rows.filter((r) => (r.critical ?? 0) > 0).length;
  const tabLabel = TABS.find((t) => t.key === tab)!.label;

  return (
    <div className="eng">
      <div className="page-head">
        <h1>Projects</h1>
        <span className="sub">
          (<Term k="engagement">engagements</Term>){" "}
          {user.role === "delivery"
            ? "· The projects you lead or are booked on."
            : user.role === "sales"
              ? "· How your clients' projects are going. Test details stay with the delivery team."
              : "· Every project, from the day the client signs to the day we finish."}
        </span>
        <div className="actions">
          <span className="seg" role="group" aria-label="Show projects as">
            <Link href={href({ view: "cards" })} aria-current={layout === "cards" ? "true" : undefined}>
              <SquaresFour size={15} weight="duotone" aria-hidden /> Cards
            </Link>
            <Link href={href({ view: "list" })} aria-current={layout === "list" ? "true" : undefined}>
              <Rows size={15} weight="duotone" aria-hidden /> Table
            </Link>
          </span>
        </div>
      </div>

      <PageGuide
        id="engagements"
        title="What is a project?"
        art={<Illo name="shield" size={150} />}
        lead={
          <>
            A project is the work we do for a client <b>after they sign</b>: a security test, an audit, round-the-clock monitoring, or a
            software licence. Each one walks the same path:{" "}
            <span className="life-flow">
              <span>Start</span>
              <span>Safety checks</span>
              <span>Testing</span>
              <span>Report</span>
              <span>Re-check</span>
              <span>Done</span>
            </span>
          </>
        }
        points={[
          <>
            A red <b>Testing now</b> badge means our testers are on the client&apos;s systems right now.
          </>,
          user.role === "sales" ? (
            "You see how each project is going. Safety checks, what's tested and problems found stay with the delivery team."
          ) : (
            <>
              Before any testing, four <Term k="goNoGo">safety checks</Term> must be green. The four dots on each card show how many are done.
            </>
          ),
          "Open a card to see the whole journey, who's working on it and what happens next.",
        ]}
      />

      <nav className="tabs eng-tabs" aria-label="Kind of project">
        {TABS.map((t) => {
          const Icon = TAB_ICON[t.key];
          return (
            <Link key={t.key} href={href({ type: t.key })} aria-current={t.key === tab ? "page" : undefined}>
              <Icon size={16} weight="duotone" aria-hidden />
              {t.label}
              <i>{counts[t.key]}</i>
            </Link>
          );
        })}
      </nav>

      <div className="filters">
        {user.role === "delivery" ? (
          <span className="seg" aria-label="Showing">
            <span className="seg-static" aria-current="true">
              My projects
            </span>
          </span>
        ) : (
          <span className="seg" role="group" aria-label="Whose projects">
            <Link href={href({ who: "all" })} aria-current={!mine ? "true" : undefined}>
              Everyone&apos;s
            </Link>
            <Link href={href({ who: "mine" })} aria-current={mine ? "true" : undefined}>
              {user.role === "sales" ? "My clients" : "Mine"}
            </Link>
          </span>
        )}
      </div>

      {sorted.length > 0 && (
        <section className="eng-tiles" aria-label="At a glance">
          <div className={`tile${live ? " live" : ""}`}>
            <Broadcast size={26} weight="duotone" aria-hidden />
            <b className="num">{live}</b>
            <span>{live === 1 ? "project testing now" : "projects testing now"}</span>
          </div>
          {detail && (
            <div className={`tile${waiting ? " warn" : ""}`}>
              <Hourglass size={26} weight="duotone" aria-hidden />
              <b className="num">{waiting}</b>
              <span>waiting for safety checks</span>
            </div>
          )}
          <div className={`tile${attention ? " bad" : ""}`}>
            <WarningCircle size={26} weight="duotone" aria-hidden />
            <b className="num">{attention}</b>
            <span>{attention === 1 ? "needs attention (late or at risk)" : "need attention (late or at risk)"}</span>
          </div>
          {detail && (
            <div className={`tile${exposed ? " bad" : ""}`}>
              <WarningDiamond size={26} weight="duotone" aria-hidden />
              <b className="num">{exposed}</b>
              <span>with a critical problem still open</span>
            </div>
          )}
        </section>
      )}

      {sorted.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <Illo name="empty" size={120} />
            <b>{emptyTitle(user.role, mine, tabLabel)}</b>
            <p>
              {user.role === "delivery"
                ? "When a project lead books you onto a project, it appears here with its journey, safety checks and problems found."
                : mine
                  ? "Nothing here for your clients yet. Look at everyone's projects, or win a deal: a project starts when delivery accepts its handover form."
                  : "A project starts when sales wins a deal and delivery accepts its handover form."}
            </p>
            {user.role === "delivery" ? (
              <Link className="btn primary" href="/bench">
                See the Team schedule
              </Link>
            ) : mine ? (
              <Link className="btn primary" href={href({ who: "all" })}>
                Show everyone&apos;s projects
              </Link>
            ) : (
              <Link className="btn primary" href="/pipeline">
                Go to Deals
              </Link>
            )}
          </div>
        </div>
      ) : layout === "cards" ? (
        <ul className="pcards">
          {sorted.map((r) => (
            <Card key={r.id} r={r} detail={detail} />
          ))}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="tbl eng-tbl">
            <thead>
              <tr>
                <th>Project</th>
                <th>Client</th>
                <th>Kind</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Team</th>
                <th>Dates</th>
                {detail && <th>Ready to test?</th>}
                {detail && <th className="r">Serious problems open</th>}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <Row key={r.id} r={r} detail={detail} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="tbl-foot">
        <span>
          <b>{sorted.length}</b> {sorted.length === 1 ? "project" : "projects"}
          {tab === "all" ? "" : ` · ${tabLabel}`}
        </span>
        {layout === "cards" && <span className="mute">Busiest first: testing now, then anything late, then the rest.</span>}
      </div>
    </div>
  );
}

function emptyTitle(role: string, mine: boolean, tab: string) {
  const what = tab === "All projects" ? "projects" : `${tab.toLowerCase()} projects`;
  if (role === "delivery") return `You're not on any ${what} yet`;
  if (mine) return `No ${what} for your clients`;
  return `No ${what} yet`;
}

const hasProblems = (r: EngRow) => isOffensive(r.type) || r.type === "grc";

function Serious({ r }: { r: EngRow }) {
  if (!r.critHigh)
    return (
      <span className="serious none" title="No critical or high problems are open">
        No serious problems open
      </span>
    );
  const days = r.oldestDays ?? 0;
  return (
    <span className={`serious${r.critical ? " crit" : ""}`} title="Critical and high problems still open, and how long the oldest has been open">
      <WarningDiamond size={15} weight="duotone" aria-hidden />
      {r.critHigh} serious {r.critHigh === 1 ? "problem" : "problems"} open · {days} {days === 1 ? "day" : "days"}
    </span>
  );
}

function Dates({ r }: { r: EngRow }) {
  if (r.windowStart || r.windowEnd)
    return (
      <span className="pdates">
        {r.type === "grc" ? "Work" : "Testing"} {fmtDate(r.windowStart)} – {fmtDate(r.windowEnd)}
      </span>
    );
  if (r.contractEnd) return <span className="pdates">Contract ends {fmtDate(r.contractEnd)}</span>;
  if (r.goLive) return <span className="pdates">Started {fmtDate(r.goLive)}</span>;
  return null;
}

function Card({ r, detail }: { r: EngRow; detail: boolean }) {
  const live = r.state === "Testing live";
  const showReady = detail && r.goDone !== undefined && r.state !== "Closed";
  return (
    <li>
      <Link href={`/engagements/${r.id}`} className={`pcard tone-${r.badge.tone}`}>
        <div className="pcard-top">
          <TypeIcon type={r.type} size={24} />
          <div className="pcard-id">
            <span className="pcard-client">{r.account}</span>
            <h3>{r.title}</h3>
          </div>
          <span className="pcard-ref num">{r.ref}</span>
        </div>
        <StatusBadge badge={r.badge} big />
        <StepBar n={r.step.n} of={r.step.of} label={r.step.label} live={live} />
        <div className="pcard-foot">
          <Avatars team={r.team} />
          <Dates r={r} />
        </div>
        {detail && (showReady || hasProblems(r)) && (
          <div className="pcard-detail">
            {showReady && <ReadyDots done={r.goDone!} muted={pastTesting(r.type, r.state)} />}
            {hasProblems(r) && <Serious r={r} />}
          </div>
        )}
      </Link>
    </li>
  );
}

function Row({ r, detail }: { r: EngRow; detail: boolean }) {
  const cls = [r.badge.tone === "bad" ? "is-stalled" : "", r.state === "Testing live" ? "is-live" : "", "row-link"].filter(Boolean).join(" ");
  return (
    <tr className={cls}>
      <td className="title-cell">
        <Link className="cover ptitle" href={`/engagements/${r.id}`}>
          {r.title}
        </Link>
        <small className="num mute">{r.ref}</small>
      </td>
      <td>
        <b>{r.account}</b>
      </td>
      <td className="nowrap">
        <TypeChip type={r.type} />
      </td>
      <td className="nowrap">
        <StatusBadge badge={r.badge} />
      </td>
      <td className="nowrap">
        <span className="small">
          Step <b className="num">{r.step.n}</b> of {r.step.of} · {r.step.label}
        </span>
      </td>
      <td className="nowrap">
        {r.team.length ? (
          <span className="who">
            <span className="av sm" aria-hidden>
              {initials(r.team.find((t) => t.lead)?.name ?? r.team[0].name)}
            </span>
            {r.team.find((t) => t.lead)?.name ?? r.team[0].name}
            {r.team.length > 1 && <span className="mute small"> +{r.team.length - 1}</span>}
          </span>
        ) : (
          <span className="mute small">Nobody booked</span>
        )}
      </td>
      <td className="nowrap">
        <Dates r={r} />
      </td>
      {detail && (
        <td className="nowrap">
          {r.goDone !== undefined && r.state !== "Closed" ? <ReadyDots done={r.goDone} muted={pastTesting(r.type, r.state)} /> : <span className="mute small">Not needed</span>}
        </td>
      )}
      {detail && <td className="r nowrap">{hasProblems(r) ? <Serious r={r} /> : <span className="mute small">Not needed</span>}</td>}
    </tr>
  );
}
