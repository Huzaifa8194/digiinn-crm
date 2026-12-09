import { CalendarX, ClipboardText, Key, ShieldCheck, ShieldWarning } from "@phosphor-icons/react/ssr";

/**
 * Renewals drawn as a cricket wagon wheel. Each item is a shot from the pitch:
 * a spoke from the centre to a numbered blip. Nearer the boundary rope = sooner
 * (30 days or less sits on the rope). Colour says the reason; the number links to the list
 * beside the wheel, which carries the data for screen readers and for anyone who can't
 * separate the colours.
 */

export type WheelKind = "licence" | "retest" | "audit" | "contract" | "findings";
export type WheelItem = { n: number; label: string; reason: string; kind: WheelKind; days: number };

/* Spoke tints are lighter steps of the service-line colours so they read on pitch green (data series). */
export const KIND_META: Record<WheelKind, { label: string; color: string; spoke: string; ink: string }> = {
  licence: { label: "Licence ending", color: "var(--gold)", spoke: "var(--gold)", ink: "var(--black)" },
  retest: { label: "Security test due", color: "var(--l-offensive)", spoke: "#ff8a5e", ink: "var(--black)" },
  audit: { label: "Client's audit", color: "var(--l-grc)", spoke: "#7ea6f4", ink: "#fff" },
  contract: { label: "Contract ending", color: "var(--l-soc)", spoke: "#3fd2c4", ink: "var(--black)" },
  findings: { label: "Open security problems", color: "var(--red)", spoke: "#ff7a88", ink: "#fff" },
};

const KIND_ICON = { licence: Key, retest: ShieldCheck, audit: ClipboardText, contract: CalendarX, findings: ShieldWarning } as const;

/** A friendly icon for the reason, tinted with the reason's colour. Decorative: the words beside it carry the meaning. */
export function KindIcon({ kind, size = 18 }: { kind: WheelKind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return (
    <span
      aria-hidden
      title={KIND_META[kind].label}
      style={{
        width: size + 12,
        height: size + 12,
        borderRadius: 8,
        display: "inline-grid",
        placeItems: "center",
        flex: "none",
        background: `color-mix(in srgb, ${KIND_META[kind].color} 18%, var(--paper))`,
        color: kind === "licence" ? "var(--gold-shadow)" : KIND_META[kind].color,
      }}
    >
      <Icon size={size} weight="duotone" />
    </span>
  );
}

/** Days left as a coloured badge with words: red when late or within 2 weeks, amber within 45 days, green after. */
export function DaysBadge({ days }: { days: number }) {
  const tone = days < 0 ? "late" : days <= 14 ? "soon" : days <= 45 ? "near" : "far";
  const text = days < 0 ? `${-days} day${days === -1 ? "" : "s"} late` : days === 0 ? "Today" : `${days} day${days === 1 ? "" : "s"} left`;
  return (
    <span className={`days-badge ${tone}`}>
      {days < 0 ? "! " : ""}
      {text}
    </span>
  );
}

export const KIND_ORDER: WheelKind[] = ["licence", "retest", "audit", "contract", "findings"];

/** The coloured numbered disc used in lists beside the wheel. */
export function WheelKey({ n, kind }: { n: number; kind: WheelKind }) {
  const m = KIND_META[kind];
  return (
    <span
      aria-hidden
      style={{
        width: 18,
        height: 18,
        borderRadius: "50%",
        display: "inline-grid",
        placeItems: "center",
        flex: "none",
        background: m.color,
        color: m.ink,
        font: "700 10.5px/1 var(--f-num)",
      }}
    >
      {n}
    </span>
  );
}

export function WheelLegend({ kinds = KIND_ORDER }: { kinds?: WheelKind[] }) {
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", font: "500 11.5px var(--f-label)", color: "var(--mute)" }}>
      {kinds.map((k) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <i aria-hidden style={{ width: 9, height: 9, borderRadius: "50%", background: KIND_META[k].color, display: "inline-block" }} />
          {KIND_META[k].label}
        </span>
      ))}
    </span>
  );
}

const dayWord = (d: number) => (d < 0 ? `${-d} days late` : d === 0 ? "due today" : `in ${d} days`);

/** The one-line caption that goes under every wheel. */
export const WHEEL_CAPTION = "The closer a dot is to the edge, the sooner it needs attention.";

export function WagonWheel({ items, size = 282, horizon = 90 }: { items: WheelItem[]; size?: number; horizon?: number }) {
  const c = size / 2;
  const F = c - 2; // field radius
  const rope = F - 3;
  const blipR = size >= 400 ? 11 : 8.5;
  const rMax = rope - blipR - 3; // ≤ 30 days: on the rope
  const rMin = F * 0.3; // the horizon: just outside the inner circle
  const span = Math.max(1, horizon - 30);
  const radius = (d: number) => (d <= 30 ? rMax : rMax - (rMax - rMin) * Math.min(1, (d - 30) / span));

  const rings = [30, 60, 90, 120].filter((b) => b <= horizon);
  const pitchW = F * 0.075;
  const pitchH = F * 0.26;
  const font = size >= 400 ? 13 : 10.5;

  // Spread shots evenly; start top-right so the first (most urgent) one never hides behind the pitch.
  const placed = items.map((it, i) => {
    const angle = ((-60 + (360 * i) / Math.max(1, items.length)) * Math.PI) / 180;
    const r = radius(it.days);
    return { ...it, x: c + r * Math.cos(angle), y: c + r * Math.sin(angle) };
  });

  const soonest = items.reduce<WheelItem | null>((m, it) => (!m || it.days < m.days ? it : m), null);
  const summary = items.length
    ? `Renewals: ${items.length} client${items.length === 1 ? "" : "s"} need attention within ${horizon} days. ` +
      `Most urgent: ${soonest!.label}, ${soonest!.reason.toLowerCase()}, ${dayWord(soonest!.days)}. The numbered list beside the wheel has every item.`
    : `Renewals: nothing due within ${horizon} days.`;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={summary}
      style={{ display: "block", maxWidth: "100%", height: "auto", overflow: "visible" }}
    >
      {/* Outfield, mown rings at the day boundaries, rope */}
      <circle cx={c} cy={c} r={F} style={{ fill: "var(--green)" }} />
      {rings.map((b) => (
        <circle key={b} cx={c} cy={c} r={radius(b) + (b === 30 ? blipR : 0)} fill="none" style={{ stroke: "var(--green-2)", strokeWidth: size >= 400 ? 16 : 11 }} />
      ))}
      <circle cx={c} cy={c} r={rope} fill="none" style={{ stroke: "#fff", strokeOpacity: 0.75, strokeWidth: 1.5 }} />
      {/* Inner (30-yard) circle */}
      <circle cx={c} cy={c} r={rMin - blipR} fill="none" style={{ stroke: "#fff", strokeOpacity: 0.4, strokeDasharray: "3 3" }} />
      {rings.map((b) => (
        <text
          key={`t${b}`}
          x={c}
          y={c - (radius(b) + (b === 30 ? blipR : 0)) + 3}
          textAnchor="middle"
          style={{ fill: "var(--green-mute)", font: `600 ${size >= 400 ? 10 : 8.5}px var(--f-label)`, letterSpacing: "0.08em" }}
        >
          {size >= 400 ? `${b} days` : `${b}d`}
        </text>
      ))}
      {/* The pitch */}
      <rect x={c - pitchW / 2} y={c - pitchH / 2} width={pitchW} height={pitchH} rx={1} style={{ fill: "#d9c99a" }} />
      <line x1={c - pitchW} x2={c + pitchW} y1={c - pitchH / 2 + 3} y2={c - pitchH / 2 + 3} style={{ stroke: "#fff", strokeOpacity: 0.8 }} />
      <line x1={c - pitchW} x2={c + pitchW} y1={c + pitchH / 2 - 3} y2={c + pitchH / 2 - 3} style={{ stroke: "#fff", strokeOpacity: 0.8 }} />

      {/* Shots */}
      {placed.map((p) => (
        <line
          key={`s${p.n}`}
          x1={c}
          y1={c}
          x2={p.x}
          y2={p.y}
          style={{ stroke: KIND_META[p.kind].spoke, strokeWidth: size >= 400 ? 2.5 : 2, strokeLinecap: "round" }}
        />
      ))}
      {placed.map((p) => (
        <g key={`b${p.n}`}>
          <title>{`${p.n}. ${p.label}: ${p.reason}, ${dayWord(p.days)}`}</title>
          {p.days < 0 && (
            <circle cx={p.x} cy={p.y} r={blipR + 3.5} fill="none" style={{ stroke: "#fff", strokeWidth: 1.5, strokeDasharray: "2 2" }} />
          )}
          <circle cx={p.x} cy={p.y} r={blipR} style={{ fill: KIND_META[p.kind].color, stroke: "#fff", strokeWidth: 1.5 }} />
          <text x={p.x} y={p.y + font * 0.36} textAnchor="middle" style={{ fill: KIND_META[p.kind].ink, font: `700 ${font}px var(--f-num)` }}>
            {p.n}
          </text>
        </g>
      ))}
    </svg>
  );
}
