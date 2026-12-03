import type { Chase } from "@/lib/data/scoreboard";
import { short } from "@/lib/format";

/** The broadcast chase: target, scored, run rate, required rate, weeks left and the worm. */
export function ScoreStrip({ chase }: { chase: Chase }) {
  const { target, scored, runRate, requiredRate, weeksLeft, needed, quarter, worm } = chase;
  const pct = target ? Math.round((scored / target) * 100) : 0;
  const gap = requiredRate - runRate;
  return (
    <header className="strip" aria-label={`${quarter.label} bookings chase`}>
      <div className="st">
        <span className="pill-live">LIVE</span>
        <span className="title">{quarter.label} CHASE</span>
      </div>
      <div className="st">
        <span className="l">{quarter.label} target</span>
        <span className="v">
          <small>PKR</small> {short(target)}
        </span>
      </div>
      <div className="st">
        <span className="l">Scored</span>
        <span className="v" style={{ color: "var(--gold)" }}>
          {short(scored)}
        </span>
        <span className="s">
          {pct}% · need {short(needed)}
        </span>
      </div>
      <div className="st">
        <span className="l">Run rate · last 4 wks</span>
        <span className="v">
          {short(runRate)}
          <small>/wk</small>
        </span>
      </div>
      <div className="st">
        <span className="l">Required rate</span>
        <span className="v">
          {short(requiredRate)}
          <small>/wk</small>
        </span>
        <span className={`s ${gap > 0 ? "bad" : "good"}`}>
          {gap > 0 ? `${short(gap)}/wk above run rate` : "On or ahead of the rate"}
        </span>
      </div>
      <div className="st">
        <span className="l">Left</span>
        <span className="v">
          {weeksLeft}
          <small>wks</small>
        </span>
      </div>
      <div className="st" style={{ borderRight: 0 }}>
        <span className="l">The worm · cumulative vs target</span>
        <Worm worm={worm} target={target} weeks={quarter.weeks} />
      </div>
      <div className="end">
        <span className="demo-tag" title="All records are synthetic until real data is imported">
          DEMO DATA
        </span>
      </div>
    </header>
  );
}

function Worm({ worm, target, weeks }: { worm: number[]; target: number; weeks: number }) {
  const W = 200;
  const H = 40;
  const max = Math.max(target, ...worm, 1);
  const x = (i: number) => (i / weeks) * W;
  const y = (v: number) => H - (v / max) * H;
  const pts = [[0, H], ...worm.map((v, i) => [x(i + 1), y(v)])];
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ marginTop: 4, overflow: "visible" }} role="img" aria-label="Cumulative bookings against the target line">
      <path d={`M0 ${H}H${W}`} stroke="var(--black-rule)" />
      <line x1={0} y1={H} x2={W} y2={y(target)} stroke="#5e6b64" strokeDasharray="4 3" />
      <line x1={last[0]} y1={last[1]} x2={W} y2={y(target)} stroke="var(--red)" strokeWidth={1.5} strokeDasharray="3 2" />
      <polyline fill="none" stroke="var(--gold)" strokeWidth={2} strokeLinejoin="round" points={pts.map((p) => p.join(",")).join(" ")} />
      <circle cx={last[0]} cy={last[1]} r={3.5} fill="var(--gold)" />
      <text x={W + 3} y={y(target) + 4} fill="var(--black-mute)" fontFamily="var(--f-num)" fontSize={10}>
        {short(target, 0)}
      </text>
    </svg>
  );
}
