"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowCounterClockwise, CursorClick, Pause, Play } from "@phosphor-icons/react";
import { LINES, THREAD, type Line, type ThreadStage } from "@/lib/stages";
import { fmtDay, fmtFull, short } from "@/lib/format";
import { lineColor } from "@/components/marks";
import { Illo } from "@/components/illustrations";
import { Term } from "@/components/help";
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

/** The eight steps of a client's journey, in plain words. */
const STEP: Record<ThreadStage, string> = {
  signal: "First contact",
  qualify: "Talking",
  scope: "Proposal",
  won: "Signed",
  engage: "Working",
  report: "Report",
  retest: "Re-check",
  renew: "Renew",
};
/** What each step means, for tooltips on the column headings. */
const STEP_HINT: Record<ThreadStage, string> = {
  signal: "They've just got in touch, or we've just reached out.",
  qualify: "We're talking to understand what they need.",
  scope: "We've agreed what to do and sent a price.",
  won: "They said yes. Sales is handing the work over to delivery.",
  engage: "Our team is doing the work.",
  report: "The work is done and we're writing up or sending the report.",
  retest: "We're checking that the client fixed what we found.",
  renew: "The contract is coming up for renewal.",
};
/** Type of service, in plain words. */
const LINE_WORD: Record<Line, string> = {
  offensive: "Security testing",
  grc: "Compliance (GRC)",
  soc: "24/7 monitoring (SOC)",
  infra: "Network & infrastructure",
  appdata: "Data & apps",
  product: "Our products",
};
const stepOf = (i: number) => STEP[THREAD[Math.max(0, Math.min(COLS - 1, i))]];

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
      <section className="wire wire-blank" aria-label="Big picture">
        <div className="empty-state">
          <Illo name="wire" size={130} />
          <b>Nothing to draw yet</b>
          <p>A line appears here as soon as a client has a deal or a project. Add the first deal and come back to watch it move.</p>
          <Link className="btn primary" href="/pipeline">
            Go to Deals
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={`wire${reduced ? " is-reduced" : ""}${playing ? " is-playing" : ""}`} aria-label="Big picture">
      {/* Filters */}
      <div className="wire-filters" role="group" aria-label="Show only some clients">
        <span className="wire-flabel">Type of service</span>
        {linesPresent.map((l) => (
          <button
            key={l}
            type="button"
            className="wire-chip"
            aria-pressed={lines.includes(l)}
            style={{ ["--c" as string]: lineColor(l) }}
            onClick={() => toggleLine(l)}
            title={lines.includes(l) ? `Showing ${LINE_WORD[l]}. Press again to stop filtering by it.` : `Show only ${LINE_WORD[l]} clients`}
          >
            {LINE_WORD[l]}
          </button>
        ))}
        <label className="wire-owner">
          <span className="wire-flabel">Looked after by</span>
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
            Show all clients
          </button>
        )}
      </div>

      {/* Figures, re-scored to the scrubbed date */}
      <dl className="wire-figs" aria-label={`Figures on ${dateLabel}`}>
        <div title="The figures below are counted as they stood on this day. Drag the slider under the picture to change it.">
          <dt>Showing</dt>
          <dd className="wire-asof">{dateLabel}</dd>
        </div>
        <div title="Clients with a deal or project that is still moving (not lost).">
          <dt>Clients in progress</dt>
          <dd>{figures.live}</dd>
        </div>
        <div className={figures.stalled ? "is-bad" : ""} title="Nobody has emailed, called or met them for more than three weeks. Their line turns red.">
          <dt>Gone quiet (3+ weeks)</dt>
          <dd>{figures.stalled}</dd>
        </div>
        <div className={figures.gate ? "is-gold" : ""} title="Signed work waiting at the gold bar for delivery to accept the handover.">
          <dt>Waiting for handover</dt>
          <dd>{figures.gate}</dd>
        </div>
        <div title="The value of all work signed since the quarter (three months) began, in Pakistani rupees.">
          <dt>Signed this quarter</dt>
          <dd>
            <small>PKR</small> {short(figures.won)}
          </dd>
        </div>
        <div title="Clients whose contract or licence ends within the next 30 days.">
          <dt>Renewals due in 30 days</dt>
          <dd>{figures.renewals}</dd>
        </div>
      </dl>

      {/* The picture */}
      <div className="wire-scroll">
        <div className="wire-stages" style={{ width }} aria-hidden>
          {THREAD.map((t, i) => (
            <div key={t} className={i === WON + 1 ? "after-gate" : undefined} title={`${STEP[t]}: ${STEP_HINT[t]}`}>
              <span>
                <em>{i + 1}</em>
                {STEP[t]}
              </span>
              <b>{figures.perStage[i]}</b>
            </div>
          ))}
        </div>
        <div className="wire-field" ref={boxRef} style={{ height: H }}>
          {n === 0 ? (
            <div className="wire-none">
              <Illo name="empty" size={110} />
              <b>No clients match these filters</b>
              <span>Try another type of service or person, or show everyone again.</span>
              <button type="button" className="btn sm" onClick={clear}>
                Show all clients
              </button>
            </div>
          ) : figures.live === 0 ? (
            <div className="wire-none">
              <Illo name="wire" size={110} />
              <b>No clients in progress on {dateLabel}</b>
              <span>Drag the slider to the right, or press Play the quarter, to watch the first lines arrive.</span>
            </div>
          ) : null}
          <svg
            className={`wire-svg${active ? " has-active" : ""}`}
            width={width}
            height={H}
            viewBox={`0 0 ${width} ${H}`}
            role="group"
            aria-label={`${figures.live} clients drawn as lines from first contact to renewal, on ${dateLabel}`}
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
              HANDOVER TO DELIVERY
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
          aria-label={playing ? "Pause the replay" : day >= data.days ? "Play the quarter again from the first day" : "Play the quarter forward, day by day"}
        >
          {playing ? (
            <Pause size={18} weight="duotone" aria-hidden />
          ) : day >= data.days ? (
            <ArrowCounterClockwise size={18} weight="duotone" aria-hidden />
          ) : (
            <Play size={18} weight="duotone" aria-hidden />
          )}
          {playing ? "Pause" : "Play the quarter"}
        </button>
        <div className="wire-range">
          <label htmlFor="wire-date" className="wire-range-label">
            Replay this quarter: drag to see any day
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
            <span>
              {data.quarter} began · {fmtFull(new Date(data.start + DAY / 2))}
            </span>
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

      <Legend lines={linesPresent} />

      {/* Screen-reader table of every strand */}
      <table className="sr-only">
        <caption>Every client on the big picture, on {dateLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Client</th>
            <th scope="col">Type of service</th>
            <th scope="col">Looked after by</th>
            <th scope="col">Started at step</th>
            <th scope="col">Now at step</th>
            <th scope="col">Work in progress worth (PKR)</th>
            <th scope="col">Days since last contact</th>
            <th scope="col">Waiting for handover</th>
            <th scope="col">Next step</th>
          </tr>
        </thead>
        <tbody>
          {byValue
            .filter((d) => d.visible)
            .map((d) => (
            <tr key={d.s.id}>
              <th scope="row">{d.s.name}</th>
              <td>{LINE_WORD[d.s.line]}</td>
              <td>{d.s.owner}</td>
              <td>{stepOf(d.start)}</td>
              <td>
                {stepOf(d.cur)} ({d.curStage})
              </td>
              <td>{short(d.value)}</td>
              <td>{d.lastTouch === null ? "No contact recorded" : d.quiet}</td>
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
  if (d.lastTouch === null) return "No contact recorded yet";
  if (d.quiet === 0) return "We were in touch today";
  if (d.quiet === 1) return "Last contact yesterday";
  return `Last contact ${d.quiet} days ago`;
}

function ariaFor(d: Drawn) {
  return [
    d.s.name,
    LINE_WORD[d.s.line],
    `now at ${stepOf(d.cur)}, ${d.curStage}`,
    d.gate ? "waiting for delivery to accept the handover" : null,
    `work in progress worth PKR ${short(d.value)}`,
    quietText(d),
    d.quiet > STALL ? "gone quiet" : null,
    "press Enter to open the client",
  ]
    .filter(Boolean)
    .join(", ");
}

function Tip({ d, width, H }: { d: Drawn; width: number; H: number }) {
  const TW = 292;
  const left = d.x + TW + 24 > width ? d.x - TW - 16 : d.x + 16;
  const top = Math.max(8, Math.min(H - 190, d.y - 24));
  const stalled = d.quiet > STALL;
  return (
    <div className="wire-tip" style={{ left, top, width: TW }} role="tooltip">
      <div className="wire-tip-h">
        <b>{d.s.name}</b>
        <span className="line-chip" style={{ ["--c" as string]: lineColor(d.s.line) }}>
          {LINE_WORD[d.s.line]}
        </span>
      </div>
      <dl>
        <dt>Looked after by</dt>
        <dd>{d.s.owner}</dd>
        <dt>Now at</dt>
        <dd>
          Step {Math.max(0, d.cur) + 1}: {stepOf(d.cur)}
          <span className="wire-tip-mute"> ({d.curStage})</span>
          {d.gate && <span className="tag wire-tag-gate">Waiting for handover</span>}
        </dd>
        <dt>Started at</dt>
        <dd>{stepOf(d.start)}</dd>
        <dt>Next step</dt>
        <dd>{d.s.nextStep || <span className="wire-tip-mute">Nobody has set one yet</span>}</dd>
        <dt>Last contact</dt>
        <dd className={stalled ? "is-bad" : undefined}>
          {stalled ? "! " : ""}
          {quietText(d)}
          {stalled && <span className="tag stalled">Gone quiet</span>}
        </dd>
        <dt>Worth</dt>
        <dd className="num">PKR {short(d.value)}</dd>
      </dl>
      <p className="wire-tip-f">Click the line, or press Enter, to open this client</p>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Legend: how to read the picture, with small drawn samples
   --------------------------------------------------------------------------- */

function Legend({ lines }: { lines: Line[] }) {
  const sample = lines[0] ?? "soc";
  return (
    <div className="wire-legend" role="note" aria-label="How to read the picture">
      <div className="wl-item">
        <svg className="wl-art" width="78" height="40" viewBox="0 0 78 40" aria-hidden>
          <path d="M4 8 H74" stroke="var(--wire-ink)" strokeWidth="2" strokeLinecap="round" />
          <path d="M4 19 H74" stroke="var(--wire-ink)" strokeWidth="5.5" strokeLinecap="round" />
          <path d="M4 32 H74" stroke="var(--wire-ink)" strokeWidth="10" strokeLinecap="round" />
        </svg>
        <p>
          <b>Thickness</b> = how much the work is worth. A thicker line is a bigger job.
        </p>
      </div>
      <div className="wl-item wl-colours">
        <svg className="wl-art" width="78" height="40" viewBox="0 0 78 40" aria-hidden>
          {lines.slice(0, 4).map((l, i) => (
            <path
              key={l}
              d={`M4 ${7 + i * 9} C 26 ${3 + i * 9}, 50 ${12 + i * 9}, 74 ${7 + i * 9}`}
              stroke={lineColor(l)}
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
            />
          ))}
        </svg>
        <div>
          <p>
            <b>Colour</b> = type of service:
          </p>
          <ul>
            {lines.map((l) => (
              <li key={l} style={{ ["--c" as string]: lineColor(l) }}>
                {LINE_WORD[l]}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="wl-item">
        <svg className="wl-art" width="78" height="40" viewBox="0 0 78 40" aria-hidden>
          <defs>
            <linearGradient id="wl-fade" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor={lineColor(sample)} />
              <stop offset="0.4" stopColor={lineColor(sample)} stopOpacity="0.55" />
              <stop offset="0.72" stopColor="var(--red)" />
              <stop offset="1" stopColor="#7a1f12" />
            </linearGradient>
          </defs>
          <path d="M4 18 H70" stroke="url(#wl-fade)" strokeWidth="6" strokeLinecap="round" />
          <circle cx="70" cy="18" r="5" fill="#7a1f12" stroke="var(--black)" strokeWidth="1.5" />
          <text x="4" y="36" className="wl-tiny">
            today
          </text>
          <text x="74" y="36" textAnchor="end" className="wl-tiny">
            3+ weeks
          </text>
        </svg>
        <p>
          <b>Fading to red</b> = no contact for 3+ weeks. Someone should get in touch.
        </p>
      </div>
      <div className="wl-item">
        <svg className="wl-art" width="78" height="40" viewBox="0 0 78 40" aria-hidden>
          <rect x="44" y="2" width="4" height="36" fill="var(--gold)" className="wl-gate" />
          <path d="M4 20 C 18 20, 26 20, 38 20" stroke={lineColor(sample)} strokeWidth="4" strokeLinecap="round" fill="none" />
          <circle cx="38" cy="20" r="4.5" fill={lineColor(sample)} stroke="var(--black)" strokeWidth="1.5" />
          <path d="M54 20 H74" stroke="var(--wire-soft)" strokeWidth="1.5" strokeDasharray="3 3" />
        </svg>
        <p>
          <b>Gold bar</b> = <Term k="handover">handover</Term> from sales to delivery. Signed work waits here until delivery accepts it.
        </p>
      </div>
      <p className="wl-tip">
        <CursorClick size={16} weight="duotone" aria-hidden />
        The dot at the end of each line shows where that client is now. Point at a line for details; click it to open the client.
      </p>
    </div>
  );
}
