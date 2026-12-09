import { BALLS, LINES, type Ball, type Line } from "@/lib/stages";
import { dueLabel } from "@/lib/format";
import { CircleDashed, Hourglass, TrendUp, Trophy, UsersThree, WarningCircle } from "@phosphor-icons/react/ssr";

/** One plain-word reading of the last six contacts, so nobody has to decode the circles. */
export type Verdict = { word: string; tone: "none" | "quiet" | "wait" | "moving" | "strong" | "won"; why: string };

export function contactVerdict(balls: (Ball | null)[]): Verdict {
  const real = balls.filter((b): b is Ball => !!b);
  if (!real.length) return { word: "No contact yet", tone: "none", why: "Nothing logged yet. Log the first email, call or meeting." };
  const last = real[real.length - 1];
  const prev = real[real.length - 2];
  if (last === "6") return { word: "Signed", tone: "won", why: "The latest contact: they signed or accepted." };
  if (last === "W") return { word: "Gone quiet", tone: "quiet", why: "The latest contact was marked as gone quiet. Time to chase." };
  if (last === "." && prev === ".") return { word: "Gone quiet", tone: "quiet", why: "The last two contacts got no reply. Time to chase." };
  if (last === ".") return { word: "Waiting for reply", tone: "wait", why: "The latest contact got no reply yet." };
  if (last === "4") return { word: "Meeting held", tone: "strong", why: "The latest contact was a meeting." };
  return { word: "Moving", tone: "moving", why: `The latest contact: ${BALLS[last].label.toLowerCase()}.` };
}

const VERDICT_ICON = { none: CircleDashed, quiet: WarningCircle, wait: Hourglass, moving: TrendUp, strong: UsersThree, won: Trophy } as const;

/** The verdict as a small labelled pill: icon + word, colour as a third cue only. */
export function VerdictPill({ verdict: v }: { verdict: Verdict }) {
  const I = VERDICT_ICON[v.tone];
  return (
    <span className={`verdict ${v.tone}`} title={v.why}>
      <I size={13} weight="bold" aria-hidden />
      {v.word}
    </span>
  );
}

/**
 * Recent contact: the last six contacts as circles, oldest → newest (newest ringed in gold),
 * with a plain-word verdict. size="lg" names every circle underneath; with nothing logged it
 * says so instead of drawing six empty circles.
 */
export function Over({ balls, size = "sm", verdict = true }: { balls: (Ball | null)[]; size?: "sm" | "lg"; verdict?: boolean }) {
  const real = balls.filter((b): b is Ball => !!b).slice(-6);
  const v = contactVerdict(real);
  const label = real.map((b) => BALLS[b].label).join(", ");
  const aria = real.length ? `${v.word}. Last ${real.length} contacts, oldest to newest: ${label}` : "No contact logged yet";
  if (!real.length)
    return verdict ? (
      <span className={`over-wrap ${size}`} role="img" aria-label={aria}>
        <VerdictPill verdict={v} />
      </span>
    ) : (
      <span className="over none" role="img" aria-label={aria}>
        No contact yet
      </span>
    );
  const six: (Ball | null)[] = [...Array(6 - real.length).fill(null), ...real];
  return (
    <span className={`over-wrap ${size}`} role="img" aria-label={aria} title={`${v.why} Oldest to newest: ${label}`}>
      <span className="over">
        {six.map((b, i) =>
          size === "lg" ? (
            <span key={i} className={`ball-cell${b ? "" : " gap"}`}>
              <BallMark ball={b} latest={i === 5} />
              <small>{b ? BALLS[b].label : ""}</small>
            </span>
          ) : (
            <BallMark key={i} ball={b} latest={i === 5} />
          ),
        )}
      </span>
      {verdict && <VerdictPill verdict={v} />}
    </span>
  );
}

export function BallMark({ ball, latest }: { ball: Ball | null; latest?: boolean }) {
  if (!ball) return <i className="ball empty" aria-hidden />;
  const cls = ball === "." ? "dot" : `b${ball}`;
  return (
    <i className={`ball ${cls}${latest ? " latest" : ""}`} title={BALLS[ball].label} aria-hidden>
      {ball === "." ? "" : ball}
    </i>
  );
}

/** What the circles mean, in one line. */
export function BallLegend() {
  return (
    <span className="ball-legend">
      <b>How to read the circles:</b> the last 6 contacts, newest on the right.
      <span className="lg-item">
        <BallMark ball="." /> no reply
      </span>
      <span className="lg-item">
        <BallMark ball="1" /> small step
      </span>
      <span className="lg-item">
        <BallMark ball="2" /> good step
      </span>
      <span className="lg-item">
        <BallMark ball="4" /> meeting
      </span>
      <span className="lg-item">
        <BallMark ball="6" /> signed
      </span>
      <span className="lg-item">
        <BallMark ball="W" /> gone quiet
      </span>
    </span>
  );
}

const LINE_VAR: Record<Line, string> = {
  offensive: "var(--l-offensive)",
  grc: "var(--l-grc)",
  soc: "var(--l-soc)",
  infra: "var(--l-infra)",
  appdata: "var(--l-appdata)",
  product: "var(--l-product)",
};
export const lineColor = (l: Line) => LINE_VAR[l];

export function LineChip({ line, product }: { line: Line; product?: string | null }) {
  return (
    <span className="line-chip" style={{ ["--c" as string]: LINE_VAR[line] }}>
      {product ?? LINES[line].short}
    </span>
  );
}

export function CallMark({ call }: { call: "commit" | "best" | "pipeline" }) {
  const label = call === "commit" ? "Sure" : call === "best" ? "Likely" : "Early";
  const why =
    call === "commit"
      ? "Sure: the salesperson expects this to be signed this quarter"
      : call === "best"
        ? "Likely: good chance, not certain yet"
        : "Early: still a first conversation";
  return (
    <span className="call" title={why}>
      <i className={`call-mark ${call}`} aria-hidden />
      {label}
    </span>
  );
}

export function Due({ date }: { date: string | Date | null | undefined }) {
  const d = dueLabel(date);
  return <span className={`due ${d.tone}`}>{d.tone === "overdue" ? "! " : ""}{d.text}</span>;
}
