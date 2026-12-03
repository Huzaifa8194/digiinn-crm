"use client";

import { useEffect, useState } from "react";
import { clockState, fmtClock, SLA_LABEL } from "./clock";

type Props = {
  receivedAt: string;
  firstTouchAt: string | null;
  status: string;
  country: string;
  /** Server time at render, so the first client render matches the HTML exactly. */
  now: number;
  size?: "md" | "lg";
};

/**
 * The response clock. While nobody has replied it keeps counting working time, re-scoring
 * itself every 30 s; once answered it freezes at the reply time.
 */
export function LiveClock({ receivedAt, firstTouchAt, status, country, now: serverNow, size = "md" }: Props) {
  const [now, setNow] = useState(serverNow);
  const running = !firstTouchAt;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [running]);

  const c = clockState(
    { receivedAt: Date.parse(receivedAt), firstTouchAt: firstTouchAt ? Date.parse(firstTouchAt) : null, status, country },
    now,
  );

  if (c.kind === "stopped") {
    return (
      <span className={`clock ${size} stopped`}>
        <span className="clock-v num">—</span>
        <span className="clock-s">No reply sent</span>
      </span>
    );
  }
  if (c.kind === "answered") {
    return (
      <span className={`clock ${size} answered`}>
        <span className="clock-s">answered in</span>
        <span className="clock-v num">{fmtClock(c.ms)}</span>
        {c.sla !== "ok" && <span className="tag neutral">{c.sla === "overdue" ? "Late reply" : "Over 4 h"}</span>}
      </span>
    );
  }
  return (
    <span className={`clock ${size} running sla-${c.sla}`} aria-label={`Waiting ${fmtClock(c.ms)} of working time. ${SLA_LABEL[c.sla]}.`}>
      <span className="clock-v num">{fmtClock(c.ms)}</span>
      <span className={`tag ${c.sla === "ok" ? "ok" : c.sla === "late" ? "warn" : "overdue"}`}>{SLA_LABEL[c.sla]}</span>
    </span>
  );
}
