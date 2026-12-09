"use client";

import Link from "next/link";
import { AlertCircle, Check, CheckCircle2, X } from "lucide-react";
import type { ActionState } from "@/lib/actions/deals";
import type { PacketCheck } from "./rules";

/** Error / success line under a form (the toast says the same). Errors are announced; success is polite. */
export function FormMsg({ state }: { state: ActionState }) {
  if (state?.error)
    return (
      <p className="msg error" role="alert">
        <AlertCircle strokeWidth={1.75} aria-hidden />
        <span>
          {state.error}
          {state.href && (
            <>
              {" "}
              <Link href={state.href} className="dd-msg-link">
                {state.hrefLabel ?? "Open"}
              </Link>
            </>
          )}
        </span>
      </p>
    );
  if (state?.ok)
    return (
      <p className="msg ok" role="status">
        <CheckCircle2 strokeWidth={1.75} aria-hidden />
        <span>
          {state.ok}
          {state.next && <> {state.next}</>}
          {state.href && (
            <>
              {" "}
              <Link href={state.href} className="dd-msg-link">
                {state.hrefLabel ?? "Open"}
              </Link>
            </>
          )}
        </span>
      </p>
    );
  return null;
}

/** Six-segment "4 of 6 ready" meter for the handover form, with the must-haves as ticks. */
export function PacketMeter({ checks, compact }: { checks: PacketCheck[]; compact?: boolean }) {
  const done = checks.filter((c) => c.done).length;
  const all = done === checks.length;
  return (
    <div className="dd-meter">
      <div className="dd-meter-bar" role="meter" aria-valuemin={0} aria-valuemax={checks.length} aria-valuenow={done} aria-label="Handover form must-haves ready">
        {checks.map((c) => (
          <i key={c.key} className={c.done ? "on" : ""} />
        ))}
        <span className={`dd-meter-n${all ? " all" : ""}`}>
          {done} of {checks.length} ready{all ? ": good to send" : ""}
        </span>
      </div>
      {!compact && (
        <ul className="gate dd-checks">
          {checks.map((c) => (
            <li key={c.key} className={c.done ? "done" : ""}>
              <span className="mark" aria-hidden>
                {c.done ? <Check strokeWidth={2.5} /> : <X strokeWidth={2.5} />}
              </span>
              <span>
                {c.label}
                <span className="sr-only">{c.done ? ": done" : ": still missing"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
