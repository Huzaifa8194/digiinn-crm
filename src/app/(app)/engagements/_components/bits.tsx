import { LineChip } from "@/components/marks";
import { THREAD, THREAD_LABEL, engThread, type EngType } from "@/lib/stages";
import { TYPE_LABEL, TYPE_LINE } from "@/lib/data/engagements";

export function TypeChip({ type }: { type: EngType }) {
  return <LineChip line={TYPE_LINE[type]} product={TYPE_LABEL[type]} />;
}

/** Compact Go / No-Go mark: four boxes, filled per check, red until all four are green. */
export function GoMark({ done, muted }: { done: number; muted?: boolean }) {
  const all = done === 4;
  return (
    <span
      className={`go-mark${all ? " all" : ""}${muted ? " muted" : ""}`}
      role="img"
      aria-label={all ? "Go / No-Go: all 4 checks recorded" : `Go / No-Go: ${done} of 4 checks recorded`}
    >
      <span className="boxes" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < done ? "on" : ""} />
        ))}
      </span>
      <b>
        {done}/4
      </b>
    </span>
  );
}

export function StateTag({ state }: { state: string }) {
  if (state === "Testing live") return <span className="tag live">Testing live</span>;
  if (state === "At risk") return <span className="tag stalled">[ At risk ]</span>;
  if (state === "Expiring" || state === "Renewal due" || state === "Surveillance due") return <span className="tag warn">{state}</span>;
  if (state === "Closed") return <span className="tag neutral">Closed</span>;
  return <span className="state-txt">{state}</span>;
}

export function ThreadStepper({ type, state }: { type: EngType; state: string }) {
  const now = THREAD.indexOf(engThread(type, state));
  return (
    <ol className="thread" aria-label={`Thread: ${THREAD_LABEL[THREAD[now]]}`}>
      {THREAD.map((t, i) => (
        <li key={t} className={i < now ? "done" : i === now ? "now" : ""} aria-current={i === now ? "step" : undefined}>
          {THREAD_LABEL[t]}
        </li>
      ))}
    </ol>
  );
}
