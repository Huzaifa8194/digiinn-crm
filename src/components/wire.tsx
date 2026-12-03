"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pause, Play, RotateCcw } from "lucide-react";
import { LINES, THREAD, THREAD_LABEL, type Line } from "@/lib/stages";
import { fmtDay, fmtFull, short } from "@/lib/format";
import { lineColor } from "@/components/marks";
import type { WireData, WireStrand } from "@/lib/data/wire";

const DAY = 86_400_000;
const COLS = THREAD.length; // 8
const WON = THREAD.indexOf("won");
const RENEW = THREAD.indexOf("renew");
const MIN_W = 920;
const PAD_T = 22;
const PAD_B = 22;
const STALL = 21;
const LINE_ORDER = Object.keys(LINES) as Line[];

/* ---------------------------------------------------------------------------
   Scoring: one strand at one date. Pure, so it can be memoised per scrub step.
   --------------------------------------------------------------------------- */

type Scored = {
  s: WireStrand;
  /** Has any record by this date. */
  exists: boolean;
  /** Has a record that isn't lost. */
  live: boolean;
  start: number;
  startStage: string;
  cur: number;
  curStage: string;
  quiet: number;
  lastTouch: number | null;
  value: number;
  gate: boolean;
  wonQ: number;
  renewDue: boolean;
};

function score(s: WireStrand, at: number, qStart: number): Scored {
  let start = -1;
  let startT = Infinity;
  let startStage = "";
  let cur = -1;
  let curStage = "";
  let lastT = -Infinity;
  let value = 0;
  let wonQ = 0;
  let exists = false;

  const lastOf = s.recs.map((r) => {
    let last: (typeof r.ev)[number] | null = null;
    for (const e of r.ev) {
      if (e[0] <= at) last = e;
      else break;
    }
    return last;
  });

  s.recs.forEach((r, i) => {
    const last = lastOf[i];
    if (!last) return;
    exists = true;
    const first = r.ev[0];
    if (first[1] >= 0 && first[0] < startT) {
      startT = first[0];
      start = first[1];
      startStage = first[2];
    }
    if (last[0] > lastT) lastT = last[0];
    if (last[1] < 0) return; // lost by this date
    if (last[1] > cur) {
      cur = last[1];
      curStage = last[2];
    }
    if (r.k === "d") {
      const eng = r.eng >= 0 ? lastOf[r.eng] : null;
      // Value stays in play until the engagement delivering it reaches Renew.
      if (!eng || eng[1] < RENEW) value += r.v;
      if (r.won !== null && r.won <= at && r.won >= qStart) wonQ += r.v;
    }
  });

  for (let i = s.touches.length - 1; i >= 0; i--) {
    if (s.touches[i] <= at) {
      if (s.touches[i] > lastT) lastT = s.touches[i];
      break;
    }
  }

  const gate =
    cur === WON &&
    s.recs.some((r, i) => r.k === "d" && lastOf[i]?.[1] === WON && (r.ho === null || r.ho > at));

  if (start < 0 || start > cur) {
    start = Math.max(0, cur);
    startStage = curStage;
  }
  const hasTouch = Number.isFinite(lastT);
  const daysToRenew = s.renewal === null ? null : (s.renewal - at) / DAY;
  return {
    s,
    exists,
    live: cur >= 0,
    start,
    startStage,
    cur,
    curStage,
    quiet: hasTouch ? Math.max(0, Math.floor((at - lastT) / DAY)) : 0,
    lastTouch: hasTouch ? lastT : null,
    value,
    gate,
    wonQ,
    renewDue: daysToRenew !== null && daysToRenew >= -0.5 && daysToRenew <= 30,
  };
}

/** Recency → colour, opacity and glow. Fresh is full colour; quiet dims; past 21 days it cools to an ember. */
function tone(line: Line, quiet: number) {
  const base = lineColor(line);
  if (quiet <= 7) return { stroke: base, glow: base, op: 1, glowOp: 0.7, ember: false };
  if (quiet <= STALL) {
    const t = (quiet - 7) / (STALL - 7);
    return { stroke: base, glow: base, op: 1 - 0.38 * t, glowOp: 0.7 - 0.45 * t, ember: false };
  }
  const g = Math.min(1, (quiet - STALL) / 10); // line colour → ember over ten days
  const f = Math.min(1, (quiet - STALL) / 40); // ember red → dead coal over forty
  const ember = `color-mix(in oklab, var(--red) ${Math.round((1 - f) * 100)}%, #7a1f12)`;
  return {
    stroke: `color-mix(in oklab, ${base} ${Math.round((1 - g) * 100)}%, ${ember})`,
    glow: "var(--red)",
    op: 0.92 - 0.2 * f,
    glowOp: 0.45 - 0.25 * f,
    ember: true,
  };
}

function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 6283) / 1000;
}

const f1 = (n: number) => Math.round(n * 10) / 10;

function pathFor(pts: [number, number][]) {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const m = (x1 - x0) / 2;
    d += ` C${f1(x0 + m)} ${f1(y0)} ${f1(x1 - m)} ${f1(y1)} ${f1(x1)} ${f1(y1)}`;
  }
  return d;
}

type Drawn = Scored & {
  d: string;
  x: number;
  y: number;
  w: number;
  visible: boolean;
  tone: ReturnType<typeof tone>;
  label: "right" | "left" | null;
};

/* ---------------------------------------------------------------------------
   Reduced motion, read without an effect.
   --------------------------------------------------------------------------- */
const RM = "(prefers-reduced-motion: reduce)";
function subscribeRM(cb: () => void) {
  const m = window.matchMedia(RM);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeRM,
    () => window.matchMedia(RM).matches,
    () => false,
  );

/* ---------------------------------------------------------------------------
   The Wire
   --------------------------------------------------------------------------- */

export function Wire({ data }: { data: WireData }) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [day, setDay] = useState(data.days);
  const [playing, setPlaying] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [owner, setOwner] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [width, setWidth] = useState(1100);
  const boxRef = useRef<HTMLDivElement>(null);

  // Measure the field so strokes are drawn at real pixel widths.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(MIN_W, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Play: one day per 120 ms; with reduced motion, a week per step and no tweening.
  const step = reduced ? 7 : 1;
  const tick = reduced ? 700 : 120;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (day >= data.days) setPlaying(false);
      else setDay(Math.min(data.days, day + step));
    }, tick);
    return () => clearTimeout(t);
  }, [playing, day, data.days, step, tick]);

  const at = Math.min(data.now, data.start + (day + 1) * DAY - 1);

  const filtered = useMemo(
    () =>
      data.strands
        .filter((s) => (lines.length ? lines.includes(s.line) : true) && (owner ? s.ownerId === owner : true))
        .sort(
          (a, b) =>
            LINE_ORDER.indexOf(a.line) - LINE_ORDER.indexOf(b.line) || b.peak - a.peak || a.name.localeCompare(b.name),
        ),
    [data.strands, lines, owner],
  );

  const maxPeak = useMemo(() => Math.max(1, ...data.strands.map((s) => s.peak)), [data.strands]);

  const scored = useMemo(() => filtered.map((s) => score(s, at, data.start)), [filtered, at, data.start]);

  const n = filtered.length;
  const laneH = Math.max(12, Math.min(26, 620 / Math.max(1, n)));
  const H = Math.max(300, Math.round(PAD_T + n * laneH + PAD_B));
  const colW = width / COLS;
  const gateX = (WON + 1) * colW;
  const showLabels = laneH >= 17;

  const drawn = useMemo<Drawn[]>(() => {
    const cx = (i: number) => (i + 0.5) * colW;
    const mid = PAD_T + (H - PAD_T - PAD_B) / 2;
    const gateList = scored.filter((s) => s.exists && s.live && s.gate);
    const perCol = Math.max(4, Math.min(14, Math.floor((H - PAD_T - PAD_B - 60) / 10)));
    const gatePos = new Map<string, [number, number]>();
    gateList.forEach((g, j) => {
      const col = Math.floor(j / perCol);
      const row = j % perCol;
      const inCol = Math.min(perCol, gateList.length - col * perCol);
      gatePos.set(g.s.id, [gateX - 18 - col * 11, mid + (row - (inCol - 1) / 2) * 10]);
    });

    return scored.map((sc, k) => {
      const laneY = PAD_T + (k + 0.5) * laneH;
      const seed = hash(sc.s.id);
      const amp = Math.min(laneH * 0.32, 5);
      const yAt = (i: number) => laneY + amp * Math.sin(seed + i * 1.7);
      const visible = sc.exists && sc.live;
      const start = visible ? sc.start : Math.max(0, sc.s.recs[0]?.ev[0]?.[1] ?? 0);
      const cur = visible ? sc.cur : start;
      const entry: [number, number] = [cx(start) - colW * 0.36, yAt(start)];
      const end: [number, number] = gatePos.get(sc.s.id) ?? [cx(cur), yAt(cur)];
      const pts: [number, number][] = [entry];
      for (let i = 0; i < COLS; i++) {
        if (i < start) pts.push(entry);
        else if (i >= cur) pts.push(end);
        else pts.push([cx(i), yAt(i)]);
      }
      const w = 2 + 12 * Math.sqrt(Math.min(1, Math.max(0, sc.value) / maxPeak));
      return {
        ...sc,
        d: pathFor(pts),
        x: end[0],
        y: end[1],
        w,
        visible,
        tone: tone(sc.s.line, sc.quiet),
        label: showLabels && !sc.gate ? (cur >= COLS - 1 ? "left" : "right") : null,
      };
    });
  }, [scored, colW, H, laneH, gateX, maxPeak, showLabels]);

  // DOM (and so tab) order: biggest value first. Keyed on the strand's peak value so the order stays
  // put while scrubbing — moving nodes would cancel their transitions.
  const byValue = useMemo(
    () => [...drawn].sort((a, b) => b.s.peak - a.s.peak || a.s.name.localeCompare(b.s.name)),
    [drawn],
  );

  const figures = useMemo(() => {
    const live = drawn.filter((d) => d.visible);
    return {
      live: live.length,
      stalled: live.filter((d) => d.quiet > STALL).length,
      gate: live.filter((d) => d.gate).length,
      won: drawn.reduce((s, d) => s + d.wonQ, 0),
      renewals: drawn.filter((d) => d.exists && d.renewDue).length,
      perStage: THREAD.map((_, i) => live.filter((d) => d.cur === i).length),
    };
  }, [drawn]);

  const gateCount = figures.gate;
  const gateTop = useMemo(() => {
    const ys = drawn.filter((d) => d.visible && d.gate).map((d) => d.y);
    return ys.length ? Math.min(...ys) : null;
  }, [drawn]);

  const focus = drawn.find((d) => d.s.id === active && d.visible) ?? null;

  const open = useCallback((id: string) => router.push(`/accounts/${id}`), [router]);
  const onKey = (e: KeyboardEvent<SVGGElement>, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(id);
    }
  };

  const toggleLine = (l: Line) => setLines((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const filtersOn = lines.length > 0 || owner !== "";
  const clear = () => {
    setLines([]);
    setOwner("");
  };

  const playToggle = () => {
    if (playing) return setPlaying(false);
    if (day >= data.days) setDay(0);
    setPlaying(true);
  };

  const dateLabel = fmtDay(new Date(at));
  const linesPresent = useMemo(() => LINE_ORDER.filter((l) => data.strands.some((s) => s.line === l)), [data.strands]);

  if (!data.strands.length) {
    return (
      <section className="wire wire-blank" aria-label="The Wire">
        <div className="empty">
          <b>Nothing on the wire yet</b>
          A strand appears the moment a deal or engagement is recorded against an account. Start one from the{" "}
          <Link href="/pipeline">pipeline</Link>.
        </div>
      </section>
    );
  }

  return (
    <section className={`wire${reduced ? " is-reduced" : ""}${playing ? " is-playing" : ""}`} aria-label="The Wire">
      {/* Filters */}
      <div className="wire-filters" role="group" aria-label="Filter strands">
        <span className="wire-flabel">Service line</span>
        {linesPresent.map((l) => (
          <button
            key={l}
            type="button"
            className="wire-chip"
            aria-pressed={lines.includes(l)}
            style={{ ["--c" as string]: lineColor(l) }}
            onClick={() => toggleLine(l)}
          >
            {LINES[l].short}
          </button>
        ))}
        <label className="wire-owner">
          <span className="wire-flabel">Owner</span>
          <select className="select" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Everyone</option>
            {data.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        {filtersOn && (
          <button type="button" className="btn ghost sm wire-clear" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>

      {/* Figures, re-scored to the scrubbed date */}
      <dl className="wire-figs" aria-label={`Figures as of ${dateLabel}`}>
        <div>
          <dt>As of</dt>
          <dd className="wire-asof">{dateLabel}</dd>
        </div>
        <div>
          <dt>Live strands</dt>
          <dd>{figures.live}</dd>
        </div>
        <div className={figures.stalled ? "is-bad" : ""}>
          <dt>Stalled · 21+ days quiet</dt>
          <dd>{figures.stalled}</dd>
        </div>
        <div className={figures.gate ? "is-gold" : ""}>
          <dt>At the gate</dt>
          <dd>{figures.gate}</dd>
        </div>
        <div>
          <dt>Won this quarter</dt>
          <dd>
            <small>PKR</small> {short(figures.won)}
          </dd>
        </div>
        <div>
          <dt>Renewals due · 30 days</dt>
          <dd>{figures.renewals}</dd>
        </div>
      </dl>

      {/* The picture */}
      <div className="wire-scroll">
        <div className="wire-stages" style={{ width }} aria-hidden>
          {THREAD.map((t, i) => (
            <div key={t} className={i === WON + 1 ? "after-gate" : undefined}>
              <span>{THREAD_LABEL[t]}</span>
              <b>{figures.perStage[i]}</b>
            </div>
          ))}
        </div>
        <div className="wire-field" ref={boxRef} style={{ height: H }}>
          {n === 0 ? (
            <div className="wire-none">
              <b>No strands match these filters</b>
              <button type="button" className="btn sm" onClick={clear}>
                Clear filters
              </button>
            </div>
          ) : figures.live === 0 ? (
            <div className="wire-none">
              <b>Nothing on the wire on {dateLabel}</b>
              <span>Move the scrubber forward to see the first strands arrive.</span>
            </div>
          ) : null}
          <svg
            className={`wire-svg${active ? " has-active" : ""}`}
            width={width}
            height={H}
            viewBox={`0 0 ${width} ${H}`}
            role="group"
            aria-label={`${figures.live} account strands across Signal to Renew, as of ${dateLabel}`}
          >
            <defs>
              <filter id="wire-glow" x="-10%" y="-40%" width="120%" height="180%">
                <feGaussianBlur stdDeviation="5" />
              </filter>
              <filter id="wire-gate-glow" x="-400%" y="-5%" width="900%" height="110%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
              <linearGradient id="wire-spill" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--gold)" stopOpacity="0" />
                <stop offset="0.5" stopColor="var(--gold)" stopOpacity="0.16" />
                <stop offset="1" stopColor="var(--gold)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Pitch stripes */}
            {THREAD.map((t, i) => (
              <rect key={t} className={`wire-band${i % 2 ? " odd" : ""}`} x={i * colW} y={0} width={colW} height={H} />
            ))}
            {THREAD.map((t, i) => (i ? <line key={t} className="wire-rule" x1={i * colW} x2={i * colW} y1={0} y2={H} /> : null))}

            {/* The handover gate */}
            <rect x={gateX - 70} y={0} width={140} height={H} fill="url(#wire-spill)" />
            <rect className="wire-gate-glow" x={gateX - 4} y={0} width={8} height={H} filter="url(#wire-gate-glow)" />
            <rect className="wire-gate" x={gateX - 2} y={0} width={4} height={H} />

            {/* Glow layer: duplicated strokes, blurred once as a group */}
            <g filter="url(#wire-glow)" aria-hidden>
              {byValue.map((d) => (
                <path
                  key={d.s.id}
                  className={`wire-halo${d.s.id === active ? " is-active" : ""}`}
                  d={d.d}
                  style={
                    {
                      d: `path("${d.d}")`,
                      stroke: d.tone.glow,
                      strokeWidth: d.w + 5,
                      opacity: d.visible ? d.tone.glowOp : 0,
                    } as CSSProperties
                  }
                />
              ))}
            </g>

            {/* Strands */}
            {byValue.map((d) => {
              const on = d.s.id === active;
              const r = Math.max(3.5, d.w / 2 + 1.5);
              const visible = d.visible;
              return (
                <g
                  key={d.s.id}
                  className={`wire-strand${on ? " is-active" : ""}${d.tone.ember ? " is-ember" : ""}${visible ? "" : " is-hidden"}`}
                  role={visible ? "link" : undefined}
                  tabIndex={visible ? 0 : -1}
                  aria-hidden={visible ? undefined : true}
                  aria-label={visible ? ariaFor(d) : undefined}
                  onPointerEnter={() => visible && setActive(d.s.id)}
                  onPointerLeave={() => setActive((a) => (a === d.s.id ? null : a))}
                  onFocus={() => setActive(d.s.id)}
                  onBlur={() => setActive((a) => (a === d.s.id ? null : a))}
                  onClick={() => visible && open(d.s.id)}
                  onKeyDown={(e) => visible && onKey(e, d.s.id)}
                >
                  <path className="wire-hit" d={d.d} style={{ d: `path("${d.d}")`, strokeWidth: Math.max(14, d.w + 8) } as CSSProperties} />
                  <path
                    className="wire-core"
                    d={d.d}
                    style={
                      {
                        d: `path("${d.d}")`,
                        stroke: d.tone.stroke,
                        strokeWidth: d.w,
                        opacity: visible ? d.tone.op : 0,
                      } as CSSProperties
                    }
                  />
                  <g className="wire-node" style={{ transform: `translate(${f1(d.x)}px, ${f1(d.y)}px)`, opacity: visible ? 1 : 0 }}>
                    <circle className="wire-ring" r={r + 4} />
                    <circle r={r} style={{ fill: d.tone.stroke }} />
                    {d.label && (
                      <text className="wire-label" x={d.label === "right" ? r + 6 : -(r + 6)} y={4} textAnchor={d.label === "right" ? "start" : "end"}>
                        {d.s.name}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}

            {/* Gate label and pile-up badge */}
            <text className="wire-gate-label" x={gateX} y={14} textAnchor="middle">
              HANDOVER GATE
            </text>
            {gateCount > 0 && gateTop !== null && (
              <g className="wire-badge" style={{ transform: `translate(${f1(gateX - 18)}px, ${f1(gateTop - 22)}px)` }} aria-hidden>
                <rect x={-44} y={-10} width={58} height={18} rx={2} />
                <text x={-15} y={3} textAnchor="middle">
                  {gateCount} WAITING
                </text>
              </g>
            )}
          </svg>

          {focus && <Tip d={focus} width={width} H={H} />}
        </div>
      </div>

      {/* Scrubber: the one control that moves everything */}
      <div className="wire-scrub">
        <button
          type="button"
          className="btn primary wire-play"
          onClick={playToggle}
          aria-label={playing ? "Pause the replay" : day >= data.days ? "Replay the quarter from the start" : "Play the quarter forward"}
        >
          {playing ? <Pause aria-hidden strokeWidth={1.75} /> : day >= data.days ? <RotateCcw aria-hidden strokeWidth={1.75} /> : <Play aria-hidden strokeWidth={1.75} />}
          {playing ? "Pause" : day >= data.days ? "Replay" : "Play"}
        </button>
        <div className="wire-range">
          <label htmlFor="wire-date" className="sr-only">
            Date on the wire
          </label>
          <input
            id="wire-date"
            type="range"
            min={0}
            max={data.days}
            step={1}
            value={day}
            aria-valuetext={dateLabel}
            onChange={(e) => {
              setPlaying(false);
              setDay(Number(e.target.value));
            }}
            style={{ ["--p" as string]: `${data.days ? (day / data.days) * 100 : 100}%` }}
          />
          <div className="wire-range-ends" aria-hidden>
            <span>{data.quarter} start · {fmtFull(new Date(data.start + DAY / 2))}</span>
            <span>Today · {fmtFull(new Date(data.now))}</span>
          </div>
        </div>
        <output className="wire-day" htmlFor="wire-date">
          <b>{dateLabel}</b>
          <span>
            Day {day + 1} of {data.days + 1}
          </span>
        </output>
      </div>

      <div className="wire-legend" aria-hidden>
        <span>
          <i className="wire-lg-thick" /> Thickness = value in play
        </span>
        <span>
          <i className="wire-lg-ramp" /> Touched this week → quiet → ember after 21 days
        </span>
        <span>
          <i className="wire-lg-gate" /> Handover gate: Won waits here until Delivery accepts
        </span>
      </div>

      {/* Screen-reader table of every strand */}
      <table className="sr-only">
        <caption>Account strands as of {dateLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Account</th>
            <th scope="col">Service line</th>
            <th scope="col">Owner</th>
            <th scope="col">Started at</th>
            <th scope="col">Now at</th>
            <th scope="col">Value in play (PKR)</th>
            <th scope="col">Days since last touch</th>
            <th scope="col">At the handover gate</th>
            <th scope="col">Next step</th>
          </tr>
        </thead>
        <tbody>
          {byValue
            .filter((d) => d.visible)
            .map((d) => (
            <tr key={d.s.id}>
              <th scope="row">{d.s.name}</th>
              <td>{LINES[d.s.line].label}</td>
              <td>{d.s.owner}</td>
              <td>{THREAD_LABEL[THREAD[d.start]]}</td>
              <td>
                {THREAD_LABEL[THREAD[d.cur]]} ({d.curStage})
              </td>
              <td>{short(d.value)}</td>
              <td>{d.lastTouch === null ? "No touches" : d.quiet}</td>
              <td>{d.gate ? "Yes" : "No"}</td>
              <td>{d.s.nextStep || "None set"}</td>
            </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}

function quietText(d: Scored) {
  if (d.lastTouch === null) return "No touches recorded";
  if (d.quiet === 0) return "Touched today";
  if (d.quiet === 1) return "Last touch yesterday";
  return `Last touch ${d.quiet} days ago`;
}

function ariaFor(d: Drawn) {
  return [
    d.s.name,
    LINES[d.s.line].short,
    `${THREAD_LABEL[THREAD[d.cur]]}, ${d.curStage}`,
    d.gate ? "waiting at the handover gate" : null,
    `value in play PKR ${short(d.value)}`,
    quietText(d),
    d.quiet > STALL ? "stalled" : null,
    "opens the account",
  ]
    .filter(Boolean)
    .join(", ");
}

function Tip({ d, width, H }: { d: Drawn; width: number; H: number }) {
  const TW = 272;
  const left = d.x + TW + 24 > width ? d.x - TW - 16 : d.x + 16;
  const top = Math.max(8, Math.min(H - 170, d.y - 24));
  const stalled = d.quiet > STALL;
  return (
    <div className="wire-tip" style={{ left, top, width: TW }} role="tooltip">
      <div className="wire-tip-h">
        <b>{d.s.name}</b>
        <span className="line-chip" style={{ ["--c" as string]: lineColor(d.s.line) }}>
          {LINES[d.s.line].short}
        </span>
      </div>
      <dl>
        <dt>Owner</dt>
        <dd>{d.s.owner}</dd>
        <dt>Now</dt>
        <dd>
          {THREAD_LABEL[THREAD[d.cur]]} · {d.curStage}
          {d.gate && <span className="tag wire-tag-gate">At the gate</span>}
        </dd>
        <dt>Started</dt>
        <dd>{THREAD_LABEL[THREAD[d.start]]}</dd>
        <dt>Next step</dt>
        <dd>{d.s.nextStep || <span className="wire-tip-mute">None set</span>}</dd>
        <dt>Last touch</dt>
        <dd className={stalled ? "is-bad" : undefined}>
          {stalled ? "! " : ""}
          {quietText(d)}
          {stalled && <span className="tag stalled">Stalled</span>}
        </dd>
        <dt>In play</dt>
        <dd className="num">PKR {short(d.value)}</dd>
      </dl>
      <p className="wire-tip-f">Click or press Enter to open the account</p>
    </div>
  );
}
