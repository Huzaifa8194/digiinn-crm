import { BALLS, LINES, type Ball, type Line } from "@/lib/stages";
import { dueLabel } from "@/lib/format";

/** THIS OVER: the last six touches, oldest → newest. Shape and label carry meaning, not colour alone. */
export function Over({ balls }: { balls: (Ball | null)[] }) {
  const six: (Ball | null)[] = [...Array(Math.max(0, 6 - balls.length)).fill(null), ...balls.slice(-6)];
  const label = six.filter(Boolean).map((b) => BALLS[b as Ball].label).join(", ");
  return (
    <span className="over" role="img" aria-label={label ? `Recent contact, oldest to newest: ${label}` : "No contact logged yet"} title={label ? `Recent contact, oldest to newest: ${label}` : "No contact logged yet"}>
      {six.map((b, i) => (
        <BallMark key={i} ball={b} latest={i === 5 && b !== null} />
      ))}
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

export function BallLegend() {
  return (
    <span className="ball-legend">
      Recent contact, oldest to newest: <BallMark ball="." /> no reply <BallMark ball="1" /> small step <BallMark ball="4" /> meeting{" "}
      <BallMark ball="6" /> signed / accepted <BallMark ball="W" /> gone quiet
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
