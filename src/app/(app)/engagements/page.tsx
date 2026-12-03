import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { listEngagements, pastTesting, TABS, type EngRow, type TabKey } from "@/lib/data/engagements";
import { fmtDate, initials } from "@/lib/format";
import { Due } from "@/components/marks";
import { GoMark, StateTag, TypeChip } from "./_components/bits";
import "./engagements.css";

export const metadata = { title: "Engagements" };

type Search = { type?: string; view?: string };

export default async function EngagementsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  requireCan(user, "engagements");
  const sp = await searchParams;
  const tab: TabKey = (TABS.find((t) => t.key === sp.type)?.key ?? "all") as TabKey;
  // Delivery always sees only their own engagements; admin and sales can narrow to "Mine".
  const mine = user.role === "delivery" ? true : sp.view === "mine";
  const { rows, counts, detail } = await listEngagements(user, { tab, mine });

  const href = (p: { type?: string; view?: string }) => {
    const q = new URLSearchParams();
    const t = p.type ?? tab;
    const v = p.view ?? (mine ? "mine" : "all");
    if (t !== "all") q.set("type", t);
    if (user.role !== "delivery" && v === "mine") q.set("view", "mine");
    const s = q.toString();
    return s ? `/engagements?${s}` : "/engagements";
  };

  const sorted = [...rows].sort((a, b) => Number(b.state === "Testing live") - Number(a.state === "Testing live"));
  const live = rows.filter((r) => r.state === "Testing live").length;
  const exposed = rows.filter((r) => (r.critical ?? 0) > 0).length;
  const tabLabel = TABS.find((t) => t.key === tab)!.label;

  return (
    <div className="eng">
      <div className="page-head">
        <h1>Engagements</h1>
        <span className="sub">
          {user.role === "delivery"
            ? "Engagements you lead or are booked on"
            : user.role === "sales"
              ? "Delivery status for your accounts. Scope, Go / No-Go and findings stay with the delivery team."
              : "Every engagement, Signal to Renew"}
        </span>
      </div>

      <nav className="tabs" aria-label="Engagement type">
        {TABS.map((t) => (
          <Link key={t.key} href={href({ type: t.key })} aria-current={t.key === tab ? "page" : undefined}>
            {t.label}
            <i>{counts[t.key]}</i>
          </Link>
        ))}
      </nav>

      <div className="filters">
        {user.role === "delivery" ? (
          <span className="seg" aria-label="Showing">
            <span className="seg-static" aria-current="true">
              Mine
            </span>
          </span>
        ) : (
          <span className="seg" role="group" aria-label="Whose engagements">
            <Link href={href({ view: "all" })} aria-current={!mine ? "true" : undefined}>
              Everyone
            </Link>
            <Link href={href({ view: "mine" })} aria-current={mine ? "true" : undefined}>
              {user.role === "sales" ? "My accounts" : "Mine"}
            </Link>
          </span>
        )}
        {detail && live > 0 && (
          <span className="tag live">
            {live} testing live
          </span>
        )}
      </div>

      {sorted.length === 0 ? (
        <div className="table-wrap">
          <div className="empty">
            <b>{emptyTitle(user.role, mine, tabLabel)}</b>
            {user.role === "delivery"
              ? "When a lead books you onto an engagement, it shows up here with its Go / No-Go and findings."
              : mine
                ? "Switch to Everyone to see the whole book, or win a deal and accept its handover to start one."
                : "Engagements start when delivery accepts a won deal's handover packet in Pipeline."}
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl eng-tbl">
            <thead>
              <tr>
                <th>Ref</th>
                <th>Account</th>
                <th>Engagement</th>
                <th>Type</th>
                <th>State</th>
                {detail && <th>Lead</th>}
                <th>Window</th>
                {detail && <th>Due</th>}
                {detail && <th>Go / No-Go</th>}
                {detail && <th className="r">Open crit/high</th>}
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
          <b>{sorted.length}</b> {tab === "all" ? "engagements" : tabLabel.toLowerCase()}
        </span>
        {detail && (
          <>
            <span>
              <b>{live}</b> testing live
            </span>
            <span>
              <b>{exposed}</b> with open critical findings
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function emptyTitle(role: string, mine: boolean, tab: string) {
  if (role === "delivery") return tab === "All" ? "You're not on any engagements yet" : `You're not on any ${tab} engagements`;
  if (mine) return "No engagements on your accounts here";
  return tab === "All" ? "No engagements yet" : `No ${tab} engagements`;
}

function Row({ r, detail }: { r: EngRow; detail: boolean }) {
  const cls = [r.state === "At risk" ? "is-stalled" : "", r.state === "Testing live" ? "is-live" : "", "row-link"].filter(Boolean).join(" ");
  return (
    <tr className={cls}>
      <td className="nowrap">
        <Link className="cover ref" href={`/engagements/${r.id}`}>
          {r.ref}
        </Link>
      </td>
      <td>
        <b>{r.account}</b>
      </td>
      <td className="title-cell">{r.title}</td>
      <td>
        <TypeChip type={r.type} />
      </td>
      <td>
        <StateTag state={r.state} />
      </td>
      {detail && (
        <td className="nowrap">
          {r.lead ? (
            <span className="who">
              <span className="av sm" aria-hidden>
                {initials(r.lead)}
              </span>
              {r.lead}
            </span>
          ) : (
            <span className="mute">No lead</span>
          )}
        </td>
      )}
      <td className="nowrap">
        <Window r={r} />
      </td>
      {detail && (
        <td className="nowrap">
          <DueCell r={r} />
        </td>
      )}
      {detail && (
        <td className="nowrap">{r.goDone !== undefined ? <GoMark done={r.goDone} muted={pastTesting(r.type, r.state) || r.state === "Closed"} /> : <span className="mute">—</span>}</td>
      )}
      {detail && (
        <td className="r nowrap">
          {r.critHigh ? (
            <span className={`expo${r.critical ? " crit" : ""}`}>
              <b className="num">{r.critHigh}</b>
              <small>{r.oldestDays}d oldest</small>
            </span>
          ) : (
            <span className="mute small">None open</span>
          )}
        </td>
      )}
    </tr>
  );
}

function Window({ r }: { r: EngRow }) {
  if (r.windowStart || r.windowEnd)
    return (
      <span className="num win-txt">
        {fmtDate(r.windowStart)} – {fmtDate(r.windowEnd)}
      </span>
    );
  if (r.type === "soc" && r.goLive) return <span className="small mute">Go-live {fmtDate(r.goLive)}</span>;
  return <span className="mute">—</span>;
}

function DueCell({ r }: { r: EngRow }) {
  if (r.type === "soc" || r.type === "licence")
    return r.contractEnd ? (
      <span className="due-cell">
        <Due date={r.contractEnd} />
        <small>Contract ends</small>
      </span>
    ) : (
      <span className="mute">—</span>
    );
  if (r.deliveredAt)
    return (
      <span className="due-cell">
        <span className="due">{fmtDate(r.deliveredAt)}</span>
        <small>Delivered</small>
      </span>
    );
  return r.reportDue ? (
    <span className="due-cell">
      <Due date={r.reportDue} />
      <small>Report due</small>
    </span>
  ) : (
    <span className="mute">—</span>
  );
}
