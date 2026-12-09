import type { Chase } from "@/lib/data/scoreboard";
import { short } from "@/lib/format";

/**
 * The quarter's sales goal, in everyday words: how much we aim to sign, how much we've signed,
 * how fast we're going and how fast we need to go. Styled like a broadcast scoreboard.
 */
export function ScoreStrip({ chase }: { chase: Chase }) {
  const { target, scored, runRate, requiredRate, weeksLeft, needed, quarter, worm } = chase;
  const pct = target ? Math.min(100, Math.round((scored / target) * 100)) : 0;
  const expectedPct = Math.round(((quarter.week - 1) / quarter.weeks) * 100);
  const gap = requiredRate - runRate;
  const onTrack = gap <= 0 || needed === 0;
  return (
    <header className="strip" aria-label={`Sales goal for ${quarter.label}`}>
      <div className="st">
        <span className="l">This quarter ({quarter.label})</span>
        <span className="title">SALES GOAL</span>
      </div>
      <div className="st st-goal">
        <span className="l">
          Signed <b style={{ color: "var(--gold)" }}>PKR {short(scored)}</b> of {short(target)}
        </span>
        <span className="goal-bar" role="img" aria-label={`${pct}% of the goal signed; by now we'd expect about ${expectedPct}%`}>
          <i style={{ width: `${pct}%` }} />
          <em style={{ left: `${expectedPct}%` }} title="Where we'd expect to be by now" />
        </span>
        <span className="s">
          {pct}% done · PKR {short(needed)} still to sign
        </span>
      </div>
      <div className="st">
        <span className="l">Signed per week lately</span>
        <span className="v">
          {short(runRate)}
          <small>/wk</small>
        </span>
        <span className="s">average of the last 4 weeks</span>
      </div>
      <div className="st">
        <span className="l">Needed per week</span>
        <span className="v">
          {short(requiredRate)}
          <small>/wk</small>
        </span>
        <span className={`status-badge ${onTrack ? "ok" : "behind"}`}>{onTrack ? "On track" : `Behind by ${short(gap)} a week`}</span>
      </div>
      <div className="st">
        <span className="l">Weeks left</span>
        <span className="v">{weeksLeft}</span>
        <span className="s">until {quarter.label} ends</span>
      </div>
      <div className="st" style={{ borderRight: 0 }}>
        <span className="l">Progress, week by week</span>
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
  const W = 180;
  const H = 38;
  const max = Math.max(target, ...worm, 1);
  const x = (i: number) => (i / weeks) * W;
  const y = (v: number) => H - (v / max) * H;
  const pts = [[0, H], ...worm.map((v, i) => [x(i + 1), y(v)])];
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ marginTop: 4, overflow: "visible" }} role="img" aria-label="Gold line: what we've signed so far. Dashed line: the steady pace that reaches the goal.">
      <path d={`M0 ${H}H${W}`} stroke="var(--black-rule)" />
      <line x1={0} y1={H} x2={W} y2={y(target)} stroke="#5e6b64" strokeDasharray="4 3" />
      <polyline fill="none" stroke="var(--gold)" strokeWidth={2.5} strokeLinejoin="round" points={pts.map((p) => p.join(",")).join(" ")} />
      <circle cx={last[0]} cy={last[1]} r={4} fill="var(--gold)" />
      <text x={W + 4} y={y(target) + 4} fill="var(--black-mute)" fontFamily="var(--f-num)" fontSize={10}>
        goal
      </text>
    </svg>
  );
}
