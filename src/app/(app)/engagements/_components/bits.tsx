import {
  Broadcast,
  Check,
  CheckCircle,
  ClipboardText,
  Eye,
  Hourglass,
  Key,
  Lock,
  SealCheck,
  ShieldCheckered,
  WarningCircle,
  ArrowCircleRight,
} from "@phosphor-icons/react/ssr";
import { lineColor } from "@/components/marks";
import { initials } from "@/lib/format";
import { LIFECYCLES, type EngType } from "@/lib/stages";
import { stepInfo, TYPE_LABEL, TYPE_LINE, TYPE_PLAIN, type Badge } from "@/lib/data/engagements";

const TYPE_ICON = { pentest: ShieldCheckered, redteam: ShieldCheckered, grc: ClipboardText, soc: Eye, licence: Key } as const;

/** A coloured tile with the project-type icon. */
export function TypeIcon({ type, size = 22 }: { type: EngType; size?: number }) {
  const Icon = TYPE_ICON[type];
  return (
    <span className="type-ico" style={{ ["--c" as string]: lineColor(TYPE_LINE[type]) }} title={TYPE_PLAIN[type]} aria-hidden>
      <Icon size={size} weight="duotone" />
    </span>
  );
}

/** Icon + the kind of project in words. */
export function TypeChip({ type }: { type: EngType }) {
  const Icon = TYPE_ICON[type];
  return (
    <span className="type-chip" style={{ ["--c" as string]: lineColor(TYPE_LINE[type]) }} title={TYPE_PLAIN[type]}>
      <Icon size={16} weight="duotone" aria-hidden />
      {TYPE_LABEL[type]}
    </span>
  );
}

const BADGE_ICON = {
  live: Broadcast,
  bad: WarningCircle,
  warn: Hourglass,
  ok: CheckCircle,
  info: ArrowCircleRight,
  done: SealCheck,
} as const;

/** The project's status in words, coloured, with an icon. Never colour alone. */
export function StatusBadge({ badge, big }: { badge: Badge; big?: boolean }) {
  const Icon = BADGE_ICON[badge.tone];
  return (
    <span className={`sbadge ${badge.tone}${big ? " big" : ""}`} title={badge.hint}>
      {badge.tone === "live" ? <i className="live-dot" aria-hidden /> : <Icon size={big ? 18 : 15} weight="duotone" aria-hidden />}
      {badge.text}
    </span>
  );
}

/** "Step 6 of 13 · Testing now" with a bar. */
export function StepBar({ n, of, label, live }: { n: number; of: number; label: string; live?: boolean }) {
  const pct = Math.round((n / of) * 100);
  return (
    <div className="stepbar">
      <div className="stepbar-txt">
        <span>
          Step <b className="num">{n}</b> of <span className="num">{of}</span>
        </span>
        <span aria-hidden>·</span>
        <b>{label}</b>
      </div>
      <span
        className={`stepbar-track${live ? " live" : ""}`}
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={of}
        aria-valuenow={n}
        aria-label={`Step ${n} of ${of}: ${label}`}
      >
        <i style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}

/** The "Ready to test?" mini check: four dots and the count in words. */
export function ReadyDots({ done, muted }: { done: number; muted?: boolean }) {
  const all = done === 4;
  const label = muted
    ? `Safety checks before testing: ${done} of 4 were done`
    : all
      ? "Ready to test: all 4 safety checks done"
      : `Not ready to test yet: ${done} of 4 safety checks done`;
  return (
    <span className={`ready-dots${all ? " all" : ""}${muted ? " muted" : ""}`} title={label}>
      <span className="ready-q">Ready to test?</span>
      <span className="dots" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < done ? "on" : ""} />
        ))}
      </span>
      <span className="ready-n">{all ? "Yes" : `${done} of 4`}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** A small stack of avatars with initials. */
export function Avatars({ team, max = 4 }: { team: { name: string; lead?: boolean }[]; max?: number }) {
  if (!team.length) return <span className="avs-none">Nobody booked yet</span>;
  const shown = team.slice(0, max);
  const names = team.map((t) => `${t.name}${t.lead ? " (lead)" : ""}`).join(", ");
  return (
    <span className="avs" title={`Team: ${names}`}>
      <span className="avs-stack" aria-hidden>
        {shown.map((t) => (
          <span key={t.name} className={`av sm${t.lead ? " lead" : ""}`}>
            {initials(t.name)}
          </span>
        ))}
        {team.length > max && <span className="av sm more">+{team.length - max}</span>}
      </span>
      <span className="sr-only">Team: {names}</span>
    </span>
  );
}

/**
 * The project's journey, every step in plain words, with "you are here" and a sentence
 * that says what happens next. `locked` marks steps that need checks first.
 */
export function Journey({ type, state, locked = {} }: { type: EngType; state: string; locked?: Record<string, number> }) {
  const life = LIFECYCLES[type].map((s) => s.state);
  const now = Math.max(0, life.indexOf(state));
  const info = stepInfo(type, state);
  const live = state === "Testing live";
  return (
    <section className={`journey-card${live ? " live" : ""}`} aria-labelledby="journey-h">
      <h2 id="journey-h" className="sr-only">
        This project&apos;s journey
      </h2>
      <p className="journey-say">
        This project is at <b>step {now + 1} of {life.length}</b>: <span className="journey-now">{info.label}</span>.{" "}
        {info.what && <span className="mute-ink">{info.what} </span>}
        {info.next && (
          <span className="journey-next">
            <b>What happens next:</b> {info.next}
          </span>
        )}
      </p>
      <ol className="jsteps" style={{ ["--n" as string]: life.length }}>
        {life.map((s, i) => {
          const si = stepInfo(type, s);
          const cls = i < now ? "done" : i === now ? "now" : "";
          const isLocked = i > now && (locked[s] ?? 0) > 0;
          return (
            <li key={s} className={cls} aria-current={i === now ? "step" : undefined} title={si.what || s}>
              <span className="jdot" aria-hidden>
                {i < now ? <Check size={13} weight="bold" /> : isLocked ? <Lock size={12} weight="fill" /> : <span className="num">{i + 1}</span>}
              </span>
              <span className="jlabel">{si.label}</span>
              <span className="sr-only">{i < now ? " (done)" : i === now ? " (you are here)" : isLocked ? " (needs checks first)" : ""}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** A simple labelled progress bar: "4 of 7 done". */
export function Progress({ done, total, label, tone = "green" }: { done: number; total: number; label: string; tone?: "green" | "teal" | "red" }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="pbar">
      <span className="pbar-txt">
        <b className="num">{done}</b> of <span className="num">{total}</span> {label}
      </span>
      <span className={`pbar-track ${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={done} aria-label={`${done} of ${total} ${label}`}>
        <i style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
