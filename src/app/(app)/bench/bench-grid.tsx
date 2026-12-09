"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { CaretDown, Warning } from "@phosphor-icons/react";
import type { BenchRow, BenchWeek } from "@/lib/data/bench";

const d1 = (n: number) => (Math.round(n * 2) / 2).toFixed(1);
const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (iso: string) => fmt.format(new Date(iso + "T00:00:00Z"));
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

const LEVEL_WORD = { l0: "Free", l1: "Some work", l2: "Busy", l3: "Too much — overbooked" } as const;
const ROLE_WORD: Record<string, string> = { lead: "Lead", support: "Support", analyst: "Analyst" };

function level(booked: number, load: number): keyof typeof LEVEL_WORD {
  if (booked <= 0) return "l0";
  if (load > 1 + 1e-9) return "l3";
  if (load >= 0.6) return "l2";
  return "l1";
}

export function BenchGrid({ weeks, rows }: { weeks: BenchWeek[]; rows: BenchRow[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="table-wrap">
      <table className="tbl heat">
        <colgroup>
          <col className="who-col" />
          {weeks.map((w) => (
            <col key={w.mon} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Person</th>
            {weeks.map((w, i) => (
              <th key={w.mon} scope="col" className={`wk-h${i === 0 ? " now" : ""}`}>
                <span className="wk-n">{i === 0 ? "This week" : i === 1 ? "Next week" : `Week of ${day(w.mon)}`}</span>
                <span className="wk-d">
                  Week {w.week}
                  {i < 2 ? ` · ${day(w.mon)}` : ""}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isOpen = open.has(r.id);
            const over = r.cells.filter((c) => c.booked > r.capacity + 1e-9).length;
            return (
              <Fragment key={r.id}>
                <tr className={`bench-row${isOpen ? " is-open" : ""}`} onClick={() => toggle(r.id)}>
                  <th scope="row" className="who-cell">
                    <button
                      type="button"
                      className="who-btn"
                      aria-expanded={isOpen}
                      aria-controls={`bench-${r.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(r.id);
                      }}
                    >
                      <span className="av" aria-hidden>
                        {initials(r.name)}
                      </span>
                      <span className="who-txt">
                        <b>{r.name}</b>
                        <small>
                          {r.title || "Consultant"} · can work {d1(r.capacity)} days a week
                        </small>
                      </span>
                      {over > 0 && (
                        <span className="tag stalled" title={`Too much work in ${over} ${over === 1 ? "week" : "weeks"}`}>
                          <Warning size={12} weight="fill" aria-hidden /> {over} {over === 1 ? "week" : "weeks"}
                        </span>
                      )}
                      <CaretDown className="chev" size={15} weight="bold" aria-hidden />
                    </button>
                  </th>
                  {r.cells.map((c, i) => {
                    const lv = level(c.booked, c.load);
                    const pct = r.capacity > 0 ? Math.round((c.booked / r.capacity) * 100) : 0;
                    const tip = [
                      `${LEVEL_WORD[lv]}. ${r.name.split(" ")[0]}, week ${weeks[i].week}: ${d1(c.booked)} of ${d1(r.capacity)} days booked (${pct}%)`,
                      ...c.windows.map((w) => `Security test running: ${w.ref} ${w.title}`),
                    ].join("\n");
                    return (
                      <td key={weeks[i].mon} className={`hc ${lv}${i === 0 ? " now" : ""}`} title={tip}>
                        <span className="v num">
                          {lv === "l3" && <span className="bang">!</span>}
                          {c.booked > 0 ? d1(c.booked) : "0"}
                        </span>
                        <span className="sr-only">{tip}</span>
                        {c.windows.map((w) => (
                          <span key={w.ref} className="win" style={{ left: `${w.left}%`, width: `${w.width}%` }} aria-hidden />
                        ))}
                      </td>
                    );
                  })}
                </tr>
                {isOpen && (
                  <tr className="bench-detail" id={`bench-${r.id}`}>
                    <td colSpan={weeks.length + 1}>
                      {r.assignments.length === 0 ? (
                        <p className="mute small">Nothing booked in these eight weeks. {r.name.split(" ")[0]} is free to take on work.</p>
                      ) : (
                        <ul className="asg-list">
                          {r.assignments.map((a) => (
                            <li key={a.id}>
                              {a.canOpen ? (
                                <Link className="num ref" href={`/engagements/${a.engagementId}`} title="Open this project">
                                  {a.ref}
                                </Link>
                              ) : (
                                <span className="num ref muted" title="You're not on this project, so you can't open it">
                                  {a.ref}
                                </span>
                              )}
                              <span className="asg-t">
                                <b>{a.title}</b>
                                {a.account ? <small>{a.account}</small> : <small className="mute">Not one of your projects</small>}
                              </span>
                              <span className={`tag ${a.role === "lead" ? "won" : "neutral"}`}>{ROLE_WORD[a.role] ?? a.role}</span>
                              <span className="num asg-d">
                                {day(a.startDate)} – {day(a.endDate)}
                              </span>
                              <span className="asg-p">
                                <b className="num">{d1(a.daysPerWeek)}</b> days a week
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
