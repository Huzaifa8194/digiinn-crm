import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getBench, d1 } from "@/lib/data/bench";
import { fmtDate } from "@/lib/format";
import { BenchGrid } from "./bench-grid";
import "./bench.css";

export const metadata = { title: "The Bench" };

export default async function BenchPage() {
  const user = await requireUser();
  requireCan(user, "bench");
  const { weeks, rows, summary } = await getBench(user);
  const pct = (n: number) => (summary.capacity > 0 ? Math.round((n / summary.capacity) * 100) : 0);
  const last = weeks[weeks.length - 1];

  return (
    <div className="bench">
      <div className="page-head">
        <h1>The Bench</h1>
        <span className="sub">
          {weeks[0].label}–{last.label} · {fmtDate(weeks[0].mon)} to {fmtDate(new Date(Date.parse(last.mon) + 4 * 86_400_000))} · confirmed and won work only
        </span>
      </div>

      <section className="bench-sum" aria-label="Team load">
        <div className="bs">
          <span className="label">This week · {weeks[0].label}</span>
          <span className={`v num${pct(summary.bookedThis) > 100 ? " over" : ""}`}>
            {d1(summary.bookedThis)}
            <small> / {d1(summary.capacity)}d</small>
          </span>
          <Meter value={summary.bookedThis} max={summary.capacity} />
          <span className="s">{pct(summary.bookedThis)}% of team capacity booked</span>
        </div>
        <div className="bs">
          <span className="label">Next week · {weeks[1].label}</span>
          <span className={`v num${pct(summary.bookedNext) > 100 ? " over" : ""}`}>
            {d1(summary.bookedNext)}
            <small> / {d1(summary.capacity)}d</small>
          </span>
          <Meter value={summary.bookedNext} max={summary.capacity} />
          <span className="s">{pct(summary.bookedNext)}% of team capacity booked</span>
        </div>
        <div className={`bs${summary.overbooked ? " alarm" : ""}`}>
          <span className="label">Overbooked</span>
          <span className="v num">
            {summary.overbooked ? "! " : ""}
            {summary.overbooked}
          </span>
          <span className="s">consultant-week{summary.overbooked === 1 ? "" : "s"} over capacity in 8 weeks</span>
        </div>
        <div className="bs">
          <span className="label">Free this week</span>
          <span className="v num">
            {summary.idleThis}
            <small> of {rows.length}</small>
          </span>
          <span className="s">consultants with nothing booked</span>
        </div>
      </section>

      <div className="bench-legend" aria-label="Legend">
        <span>
          <i className="sw l0" /> Nothing booked
        </span>
        <span>
          <i className="sw l1" /> Under 60%
        </span>
        <span>
          <i className="sw l2" /> 60–100%
        </span>
        <span>
          <i className="sw l3">!</i> Overbooked
        </span>
        <span>
          <i className="sw-win" /> Testing window
        </span>
        <span className="mute">Days booked per week. Select a consultant to see their bookings.</span>
      </div>

      {rows.length === 0 ? (
        <div className="table-wrap">
          <div className="empty">
            <b>No delivery consultants yet</b>
            Add consultants with the delivery role in People &amp; access, then book them onto engagements.
          </div>
        </div>
      ) : (
        <BenchGrid weeks={weeks} rows={rows} />
      )}
      <p className="tbl-foot">
        Booked days come from engagement bookings, pro-rated by the Monday-to-Friday overlap. Pipeline deals are not shown until they are won and booked.
      </p>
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
