"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { BenchRow, BenchWeek } from "@/lib/data/bench";

const d1 = (n: number) => (Math.round(n * 2) / 2).toFixed(1);
const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (iso: string) => fmt.format(new Date(iso + "T00:00:00Z"));

function level(booked: number, load: number) {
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
            <th scope="col">Consultant</th>
            {weeks.map((w, i) => (
              <th key={w.mon} scope="col" className={`wk-h${i === 0 ? " now" : ""}`}>
                <span className="wk-n">{w.label}</span>
                <span className="wk-d">{i === 0 ? "This week" : day(w.mon)}</span>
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
                      <ChevronDown className="chev" aria-hidden size={15} strokeWidth={1.75} />
                      <span className="who-txt">
                        <b>{r.name}</b>
                        <small>
                          {r.title || "Consultant"} · <span className="num">{d1(r.capacity)}d</span>/wk
                        </small>
                      </span>
                      {over > 0 && (
                        <span className="tag stalled" title={`${over} overbooked week${over === 1 ? "" : "s"}`}>
                          ! {over}
                        </span>
                      )}
                    </button>
                  </th>
                  {r.cells.map((c, i) => {
                    const lv = level(c.booked, c.load);
                    const pct = r.capacity > 0 ? Math.round((c.booked / r.capacity) * 100) : 0;
                    const tip = [
                      `${weeks[i].label}: ${d1(c.booked)}d of ${d1(r.capacity)}d (${pct}%)${lv === "l3" ? ", overbooked" : ""}`,
                      ...c.windows.map((w) => `Testing window ${w.ref}: ${w.title}`),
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
                        <p className="mute small">No bookings in these eight weeks. {r.name.split(" ")[0]} is free to take work.</p>
                      ) : (
                        <ul className="asg-list">
                          {r.assignments.map((a) => (
                            <li key={a.id}>
                              {a.canOpen ? (
                                <Link className="num ref" href={`/engagements/${a.engagementId}`}>
                                  {a.ref}
                                </Link>
                              ) : (
                                <span className="num ref muted">{a.ref}</span>
                              )}
                              <span className="asg-t">
                                <b>{a.title}</b>
                                <small>{a.account}</small>
                              </span>
                              <span className={`tag ${a.role === "lead" ? "won" : "neutral"}`}>{a.role}</span>
                              <span className="num asg-d">
                                {day(a.startDate)} – {day(a.endDate)}
                              </span>
                              <span className="num asg-p">{d1(a.daysPerWeek)}d/wk</span>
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
