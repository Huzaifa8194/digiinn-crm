"use client";

import { useEffect, useState } from "react";
import { CheckCircleIcon, HourglassMediumIcon, ProhibitIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { CLOCK_EXPLAINER, clockState, clockWords, type ClockTone } from "./clock";

type Props = {
  receivedAt: string;
  firstTouchAt: string | null;
  status: string;
  country: string;
  /** Server time at render, so the first client render matches the HTML exactly. */
  now: number;
  /** "badge" for lists and cards, "hero" for the big clock on an enquiry's page. */
  size?: "badge" | "hero";
};

const ICON: Record<ClockTone, typeof CheckCircleIcon> = {
  wait: HourglassMediumIcon,
  late: HourglassMediumIcon,
  overdue: WarningCircleIcon,
  replied: CheckCircleIcon,
  "replied-late": CheckCircleIcon,
  stopped: ProhibitIcon,
};

/**
 * The reply clock as a coloured badge with words ("Waiting 30 h — reply now"). While nobody
 * has replied it keeps counting working time, re-scoring itself every 30 s; once answered it
 * freezes at the reply time.
 */
export function LiveClock({ receivedAt, firstTouchAt, status, country, now: serverNow, size = "badge" }: Props) {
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
  const w = clockWords(c);
  const Icon = ICON[w.tone];

  if (size === "hero") {
    return (
      <span className={`rclock hero ${w.tone}`} title={CLOCK_EXPLAINER}>
        <Icon size={34} weight="duotone" aria-hidden />
        <span>
          <b>{w.text}</b>
          <small>{w.hint}</small>
        </span>
      </span>
    );
  }
  return (
    <span className={`rclock ${w.tone}`} title={`${w.hint} ${CLOCK_EXPLAINER}`}>
      <Icon size={16} weight={w.tone === "overdue" ? "fill" : "duotone"} aria-hidden />
      {w.text}
    </span>
  );
}
