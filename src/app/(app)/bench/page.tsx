import Link from "next/link";
import { CalendarCheck, UserCircleCheck, Warning } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getBench, d1 } from "@/lib/data/bench";
import { fmtDate } from "@/lib/format";
import { PageGuide } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { BenchGrid } from "./bench-grid";
import "./bench.css";

export const metadata = { title: "Team schedule" };

/** "Zainab", "Zainab and Ali", "Zainab, Ali and Sara", "Zainab, Ali and 3 others". */
function names(list: string[]) {
  if (list.length <= 1) return list.join("");
  if (list.length <= 3) return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  return `${list.slice(0, 2).join(", ")} and ${list.length - 2} others`;
}

export default async function BenchPage() {
  const user = await requireUser();
  requireCan(user, "bench");
  const { weeks, rows, summary } = await getBench(user);
  const pct = (n: number) => (summary.capacity > 0 ? Math.round((n / summary.capacity) * 100) : 0);
  const last = weeks[weeks.length - 1];
  const thisPct = pct(summary.bookedThis);
  const nextPct = pct(summary.bookedNext);

  const freeLine =
    summary.freeNext.length === 0
      ? "Nobody is completely free next week."
      : summary.freeNext.length === rows.length
        ? "Everyone is free next week."
        : `${names(summary.freeNext)} ${summary.freeNext.length === 1 ? "is" : "are"} free next week.`;
  const overLine = summary.overPeople
    ? ` ${summary.overPeople === 1 ? "One person has" : `${summary.overPeople} people have`} too much work in the coming weeks (red boxes).`
    : "";

  return (
    <div className="bench">
      <div className="page-head">
        <h1>Team schedule</h1>
        <span className="sub">
          (the bench) · {fmtDate(weeks[0].mon)} to {fmtDate(new Date(Date.parse(last.mon) + 4 * 86_400_000))} · signed and booked work only
        </span>
      </div>

      <PageGuide
        id="bench"
        title="Who's busy, who's free"
        art={<Illo name="team" size={150} />}
        lead="Each row is one person on the delivery team. Each box is one week. The number in the box is how many days they're booked on projects that week."
        points={[
          "Pale boxes are free, green is busy, and red with a ! means too much work: more days than they can do.",
          "A gold line along the bottom of a box means a security test is running that week.",
          "Tap a name to see which projects they're booked on.",
          "People are booked from a project's page, in “Who's working on it”.",
          ...(user.role === "admin" ? [] : ["Projects you're not on show as “Client project”: you see the booked days, not the client."]),
        ]}
      />

      {rows.length > 0 && (
        <p className={`bench-say${thisPct > 100 ? " over" : ""}`}>
          <CalendarCheck size={22} weight="duotone" aria-hidden />
          <span>
            This week the team is <b>{thisPct}% booked</b>
            {nextPct !== thisPct ? `, next week ${nextPct}%` : ""}. {freeLine}
            {overLine}
          </span>
        </p>
      )}

      {rows.length > 0 && (
        <section className="bench-sum" aria-label="Team load">
          <div className="bs">
            <span className="label">This week · week {weeks[0].week}</span>
            <span className={`v num${thisPct > 100 ? " over" : ""}`}>
              {thisPct}
              <small>%</small>
            </span>
            <Meter value={summary.bookedThis} max={summary.capacity} />
            <span className="s">
              {d1(summary.bookedThis)} of {d1(summary.capacity)} days booked
            </span>
          </div>
          <div className="bs">
            <span className="label">Next week · week {weeks[1].week}</span>
            <span className={`v num${nextPct > 100 ? " over" : ""}`}>
              {nextPct}
              <small>%</small>
            </span>
            <Meter value={summary.bookedNext} max={summary.capacity} />
            <span className="s">
              {d1(summary.bookedNext)} of {d1(summary.capacity)} days booked
            </span>
          </div>
          <div className={`bs${summary.overbooked ? " alarm" : ""}`}>
            <span className="label">
              <Warning size={13} weight="fill" aria-hidden /> Too much work
            </span>
            <span className="v num">{summary.overbooked}</span>
            <span className="s">{summary.overbooked === 1 ? "person-week overbooked in 8 weeks" : "person-weeks overbooked in 8 weeks"}</span>
          </div>
          <div className="bs">
            <span className="label">
              <UserCircleCheck size={13} weight="fill" aria-hidden /> Free this week
            </span>
            <span className="v num">
              {summary.idleThis}
              <small> of {rows.length}</small>
            </span>
            <span className="s">{summary.idleThis === 1 ? "person with nothing booked" : "people with nothing booked"}</span>
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <div className="bench-legend" aria-label="What the colours mean">
          <span>
            <i className="sw l0" aria-hidden /> Free
          </span>
          <span>
            <i className="sw l1" aria-hidden /> Some work (under 60%)
          </span>
          <span>
            <i className="sw l2" aria-hidden /> Busy (60–100%)
          </span>
          <span>
            <i className="sw l3" aria-hidden>
              !
            </i>{" "}
            Too much — overbooked
          </span>
          <span>
            <i className="sw-win" aria-hidden /> Security test running
          </span>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <Illo name="team" size={130} />
            <b>Nobody on the delivery team yet</b>
            <p>
              The schedule fills in once people with the delivery role are added. Then book them onto projects from each project&apos;s page.
            </p>
            {user.role === "admin" ? (
              <Link className="btn primary" href="/users">
                Add people in People &amp; access
              </Link>
            ) : (
              <Link className="btn primary" href="/engagements">
                Go to Projects
              </Link>
            )}
          </div>
        </div>
      ) : (
        <BenchGrid weeks={weeks} rows={rows} />
      )}
      {rows.length > 0 && (
        <p className="tbl-foot">
          Days come from project bookings, counted Monday to Friday. Deals that aren&apos;t signed yet don&apos;t show here until someone is booked.
        </p>
      )}
    </div>
  );
}

function Meter({ value, max }: { value: number; max: number }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span className={`meter${value > max ? " over" : ""}`} aria-hidden>
      <i style={{ width: `${p}%` }} />
    </span>
  );
}
