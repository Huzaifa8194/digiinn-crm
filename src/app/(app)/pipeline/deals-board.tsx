"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ArrowRight,
  CalendarBlank,
  CaretDown,
  ChatCircleText,
  Columns,
  EnvelopeSimple,
  Funnel,
  HandWaving,
  Info,
  MagnifyingGlass,
  Phone,
  Plus,
  Rows,
  Trophy,
  UsersThree,
  WarningCircle,
  X,
  XCircle,
  ArrowSquareOut,
  CheckCircle,
} from "@phosphor-icons/react";
import { changeCall, changeStage, logTouch, updateNextStep } from "@/lib/actions/deals";
import { BALLS, LINES, LOST, PIPELINES, dealThread, type Ball, type DealType, type Line } from "@/lib/stages";
import { CALLS, DEAL_TYPES, DEFAULT_BALL, stepMeans, stepNext, workingDaysLeft, type Call } from "../deals/rules";
import { dueLabel, initials, short } from "@/lib/format";
import { BallMark, Over, lineColor } from "@/components/marks";
import { Illo } from "@/components/illustrations";
import { notify } from "@/components/feedback";
import { EditDealButton } from "../deals/edit-deal";

/* ------------------------------------------------------------------ types */

export type BoardDeal = {
  id: string;
  ref: string;
  title: string;
  type: DealType;
  line: Line;
  product: string | null;
  stage: string;
  call: Call;
  value: number;
  currency: string;
  pkr: number;
  nextStep: string;
  nextStepDue: string | null;
  handover: "none" | "pending" | "accepted" | "rejected";
  accountId: string;
  accountName: string;
  city: string;
  ownerId: string | null;
  ownerName: string | null;
  balls: Ball[];
  stalled: number | null;
  triggerFramework: string | null;
  triggerDeadline: string | null;
};

type Patch = { id: string; stage?: string; call?: Call; nextStep?: string; nextStepDue?: string; ball?: Ball };
type Res = { error?: string; ok?: string; next?: string } | undefined;
type Dialog =
  | { kind: "won"; deal: BoardDeal }
  | { kind: "lost"; deal: BoardDeal }
  | { kind: "unwin"; deal: BoardDeal; target: string }
  | null;

type TypeTab = DealType | "all";
type Col = { id: string; title: string; means: string; deals: BoardDeal[]; drop: boolean };

const PHASES = [
  { id: "signal", title: "First signal", means: "We've heard they may need something." },
  { id: "qualify", title: "Checking it's real", means: "A real need, a budget and someone who decides." },
  { id: "scope", title: "Scoping & price", means: "Working out the job and sending the price." },
  { id: "won", title: "Won", means: "The client said yes." },
] as const;

const LOST_REASONS = ["Price too high", "Chose another company", "No budget this year", "They stopped replying", "Project cancelled"];

const QUICK_KINDS = [
  { value: "email", label: "Email", Icon: EnvelopeSimple },
  { value: "call", label: "Call", Icon: Phone },
  { value: "meeting", label: "Meeting", Icon: UsersThree },
  { value: "no_reply", label: "No reply", Icon: HandWaving },
  { value: "note", label: "Note", Icon: ChatCircleText },
] as const;

const OUTCOMES: Ball[] = [".", "1", "2", "4", "6", "W"];

const late = (d: BoardDeal) => !!d.nextStepDue && dueLabel(d.nextStepDue).tone === "overdue";
const needsNudge = (d: BoardDeal) => d.stage !== LOST && d.stage !== "Won" && (d.stalled !== null || late(d) || !d.nextStep);
const callLabel = (c: Call) => CALLS.find((x) => x.value === c)!.label;

/* ------------------------------------------------------------------ board */

export function DealsBoard({
  deals: base,
  owners,
  pending,
  canEdit,
  me,
  closedShown,
  initial,
  guide,
}: {
  guide?: React.ReactNode;
  deals: BoardDeal[];
  owners: { id: string; name: string }[];
  pending: { id: string; title: string; account: string; due: string | null }[];
  canEdit: boolean;
  me: string;
  closedShown: boolean;
  initial: Record<"type" | "view" | "q" | "owner" | "line" | "call" | "nudge", string>;
}) {
  const router = useRouter();
  const dndId = useId();
  const [deals, apply] = useOptimistic(base, (cur: BoardDeal[], p: Patch) =>
    cur.map((d) =>
      d.id !== p.id
        ? d
        : {
            ...d,
            ...(p.stage ? { stage: p.stage } : {}),
            ...(p.call ? { call: p.call } : {}),
            ...(p.nextStep !== undefined ? { nextStep: p.nextStep, nextStepDue: p.nextStepDue ?? d.nextStepDue } : {}),
            ...(p.ball ? { balls: [...d.balls, p.ball].slice(-6), stalled: p.ball === "W" || p.ball === "." ? d.stalled : null } : {}),
          },
    ),
  );
  const [, startTransition] = useTransition();

  // View state lives in the address bar (shareable), changed without a page reload.
  const [type, setType] = useState<TypeTab>(
    (["service", "tender", "product", "partner", "all"] as const).includes(initial.type as TypeTab) ? (initial.type as TypeTab) : "service",
  );
  const [view, setView] = useState<"board" | "list">(initial.view === "list" ? "list" : "board");
  const [q, setQ] = useState(initial.q);
  const [owner, setOwner] = useState(initial.owner);
  const [line, setLine] = useState(initial.line);
  const [calls, setCalls] = useState<Call[]>(initial.call ? (initial.call.split(",").filter((c) => CALLS.some((x) => x.value === c)) as Call[]) : []);
  const [nudge, setNudge] = useState(initial.nudge === "1");
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  useEffect(() => {
    const u = new URL(window.location.href);
    const set = (k: string, v: string) => (v ? u.searchParams.set(k, v) : u.searchParams.delete(k));
    set("type", type === "service" ? "" : type);
    set("view", view === "board" ? "" : view);
    set("q", q.trim());
    set("owner", owner);
    set("line", line);
    set("call", calls.join(","));
    set("nudge", nudge ? "1" : "");
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  }, [type, view, q, owner, line, calls, nudge]);

  /* ---------- filtering ---------- */
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return deals.filter((d) => {
      if (needle && !`${d.accountName} ${d.title} ${d.ref} ${d.nextStep} ${d.product ?? ""} ${d.city}`.toLowerCase().includes(needle)) return false;
      if (owner && d.ownerId !== owner) return false;
      if (line && d.line !== line) return false;
      if (calls.length && !calls.includes(d.call)) return false;
      if (nudge && !needsNudge(d)) return false;
      return true;
    });
  }, [deals, q, owner, line, calls, nudge]);

  const counts = useMemo(() => {
    const c: Record<TypeTab, number> = { all: filtered.length, service: 0, tender: 0, product: 0, partner: 0 };
    for (const d of filtered) c[d.type]++;
    return c;
  }, [filtered]);

  const shown = type === "all" ? filtered : filtered.filter((d) => d.type === type);
  const open = shown.filter((d) => d.stage !== LOST && d.stage !== "Won");
  const openValue = open.reduce((s, d) => s + d.pkr, 0);
  const nudgeCount = deals.filter((d) => (type === "all" || d.type === type) && needsNudge(d)).length;
  const activeFilters = [owner && "owner", line && "line", calls.length && "call", nudge && "nudge", q.trim() && "q"].filter(Boolean).length;
  const dragEnabled = canEdit && type !== "all";

  const cols: Col[] = useMemo(() => {
    if (type === "all") {
      const c: Col[] = PHASES.map((p) => ({ ...p, deals: [], drop: false }));
      const lost: Col = { id: LOST, title: "Lost", means: "The client said no.", deals: [], drop: false };
      for (const d of shown) {
        if (d.stage === LOST) lost.deals.push(d);
        else c.find((x) => x.id === dealThread(d.type, d.stage))?.deals.push(d);
      }
      return closedShown ? [...c, lost] : c;
    }
    const c: Col[] = PIPELINES[type].map((s) => ({ id: s.stage, title: s.stage, means: stepMeans(s.stage), deals: [], drop: true }));
    const lost: Col = { id: LOST, title: "Lost", means: "The client said no.", deals: [], drop: true };
    for (const d of shown) (d.stage === LOST ? lost : c.find((x) => x.id === d.stage))?.deals.push(d);
    return closedShown ? [...c, lost] : c;
  }, [shown, type, closedShown]);

  /* ---------- actions ---------- */
  function send(fn: (s: Res, f: FormData) => Promise<Res>, fields: Record<string, string>, patch: Patch, undo?: () => void, extra?: (r: Res) => void) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    startTransition(async () => {
      apply(patch);
      const res = await fn(undefined, fd);
      if (!res || res.error) {
        notify.error(res?.error ?? "That didn't save. Check your connection and try again.");
        return;
      }
      notify.success(res.ok ?? "Saved.", {
        description: res.next,
        action: undo ? { label: "Undo", onClick: undo } : undefined,
      });
      extra?.(res);
    });
  }

  function moveTo(d: BoardDeal, target: string, reason = "") {
    const prev = d.stage;
    send(
      changeStage,
      { dealId: d.id, stage: target, lostReason: reason },
      { id: d.id, stage: target },
      () => moveTo({ ...d, stage: target }, prev, prev === LOST ? "Put back with Undo" : ""),
      target === "Won"
        ? () =>
            notify.message("Next: the handover form", {
              description: "Tell Delivery what was sold so they can start.",
              action: { label: "Open it", onClick: () => router.push(`/deals/${d.id}#handover`) },
            })
        : undefined,
    );
  }

  function requestMove(d: BoardDeal, target: string) {
    if (!canEdit || target === d.stage) return;
    if (d.handover === "accepted") return notify.error("Delivery has accepted this win, so it's locked. Its project carries it from here.");
    if (target === "Won") return setDialog({ kind: "won", deal: d });
    if (target === LOST) return setDialog({ kind: "lost", deal: d });
    if (d.stage === "Won") return setDialog({ kind: "unwin", deal: d, target });
    moveTo(d, target);
  }

  /* ---------- drag & drop ---------- */
  const sensors = useSensors(
    // Mouse: drag after moving 6px (a click still opens the card).
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Touch: press and hold briefly, so a normal swipe still scrolls the board.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] } }),
  );
  const onStart = (e: DragStartEvent) => setDragId(String(e.active.id));
  const onEnd = (e: DragEndEvent) => {
    setDragId(null);
    const d = deals.find((x) => x.id === e.active.id);
    if (d && e.over) requestMove(d, String(e.over.id));
  };
  const dragging = dragId ? deals.find((d) => d.id === dragId) : null;
  const selected = openId ? deals.find((d) => d.id === openId) ?? null : null;

  const clearAll = () => {
    setQ("");
    setOwner("");
    setLine("");
    setCalls([]);
    setNudge(false);
  };

  /* ---------- render ---------- */
  return (
    <div className="db">
      <header className="db-head">
        <div className="db-title">
          <h1>Deals</h1>
          <p>
            <span>
              <b>{open.length}</b> open {open.length === 1 ? "deal" : "deals"} worth <b>PKR {short(openValue)}</b>
            </span>
            {nudgeCount > 0 && (
              <>
                <button type="button" className={`db-nudge${nudge ? " on" : ""}`} onClick={() => setNudge(!nudge)} aria-pressed={nudge}>
                  <WarningCircle size={15} weight="fill" aria-hidden />
                  {nudgeCount} need a nudge
                </button>
              </>
            )}
          </p>
        </div>
        <label className="db-search">
          <MagnifyingGlass size={16} aria-hidden />
          <span className="sr-only">Search deals</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, deal or next step" />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </label>
        {canEdit && (
          <Link href="/deals/new" className="btn primary">
            <Plus size={16} weight="bold" aria-hidden /> New deal
          </Link>
        )}
      </header>

      {guide}

      {pending.length > 0 && (
        <div className="db-banner" role="status">
          <Trophy size={20} weight="duotone" aria-hidden />
          <span>
            <b>
              {pending.length} won {pending.length === 1 ? "deal is" : "deals are"} waiting for Delivery to accept the handover.
            </b>{" "}
            {pending.slice(0, 2).map((p, i) => {
              const left = p.due ? workingDaysLeft(new Date(p.due)) : null;
              return (
                <span key={p.id}>
                  {i > 0 && " · "}
                  <Link href={`/deals/${p.id}`}>
                    {p.account}: {p.title}
                  </Link>
                  {left !== null && <em className={left < 0 ? "late" : ""}>{left < 0 ? ` (${-left} days late)` : ` (${left} days left)`}</em>}
                </span>
              );
            })}
          </span>
        </div>
      )}

      <div className="db-bar">
        <div className="db-tabs" role="tablist" aria-label="Type of deal">
          {DEAL_TYPES.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={type === t.value} title={t.plain} onClick={() => setType(t.value)}>
              {t.tab} <i>{counts[t.value]}</i>
            </button>
          ))}
          <button type="button" role="tab" aria-selected={type === "all"} title="Every deal, grouped by how far along it is" onClick={() => setType("all")}>
            All <i>{counts.all}</i>
          </button>
        </div>
        <div className="db-tools">
          <FilterMenu
            active={activeFilters - (q.trim() ? 1 : 0)}
            owners={owners}
            me={me}
            owner={owner}
            setOwner={setOwner}
            line={line}
            setLine={setLine}
            calls={calls}
            setCalls={setCalls}
            nudge={nudge}
            setNudge={setNudge}
            closedShown={closedShown}
            onClear={clearAll}
          />
          <Legend />
          <div className="db-view" role="group" aria-label="Show as">
            <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")} title="Cards in columns">
              <Columns size={16} aria-hidden /> Board
            </button>
            <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")} title="One row per deal">
              <Rows size={16} aria-hidden /> List
            </button>
          </div>
        </div>
      </div>

      {activeFilters > 0 && (
        <div className="db-chips" aria-label="Active filters">
          {q.trim() && <Chip onClear={() => setQ("")}>Search: “{q.trim()}”</Chip>}
          {owner && <Chip onClear={() => setOwner("")}>Looked after by {owner === me ? "me" : owners.find((o) => o.id === owner)?.name ?? "someone"}</Chip>}
          {line && <Chip onClear={() => setLine("")}>{LINES[line as Line]?.label ?? line}</Chip>}
          {calls.length > 0 && <Chip onClear={() => setCalls([])}>Confidence: {calls.map(callLabel).join(", ")}</Chip>}
          {nudge && <Chip onClear={() => setNudge(false)}>Only deals that need a nudge</Chip>}
          <button type="button" className="db-clear" onClick={clearAll}>
            Clear all
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="empty-state db-empty">
          <Illo name="empty" size={130} />
          <b>{deals.length === 0 ? "No deals yet" : "No deals match"}</b>
          <p>{deals.length === 0 ? "Create the first one, or turn a website enquiry into a deal." : "Try another tab, or clear the filters to see everything."}</p>
          {deals.length === 0 ? (
            canEdit && (
              <Link className="btn primary" href="/deals/new">
                <Plus size={16} /> New deal
              </Link>
            )
          ) : (
            <button type="button" className="btn" onClick={clearAll}>
              Clear filters
            </button>
          )}
        </div>
      ) : view === "list" ? (
        <DealList deals={shown} onOpen={setOpenId} />
      ) : (
        <DndContext id={dndId} sensors={sensors} onDragStart={onStart} onDragEnd={onEnd} onDragCancel={() => setDragId(null)}>
          {type === "all" && canEdit && (
            <p className="db-hint">
              <Info size={15} aria-hidden /> To drag cards between steps, pick a type of deal above (e.g. Services).
            </p>
          )}
          <div className="db-board" style={{ ["--cols" as string]: cols.length }}>
            {cols.map((c) => (
              <Column key={c.id} col={c} droppable={dragEnabled && c.drop} isLost={c.id === LOST}>
                {c.deals.map((d) => (
                  <DraggableCard key={d.id} deal={d} draggable={dragEnabled && d.handover !== "accepted"} onOpen={() => setOpenId(d.id)} />
                ))}
              </Column>
            ))}
          </div>
          {dragEnabled && !closedShown && <LostDrop visible={!!dragging} />}
          <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }}>
            {dragging ? <CardBody deal={dragging} lifted /> : null}
          </DragOverlay>
        </DndContext>
      )}

      <QuickPanel
        deal={selected}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onMove={(t) => selected && requestMove(selected, t)}
        onCall={(c) =>
          selected &&
          c !== selected.call &&
          send(changeCall, { dealId: selected.id, call: c }, { id: selected.id, call: c }, () =>
            send(changeCall, { dealId: selected.id, call: selected.call }, { id: selected.id, call: selected.call }),
          )
        }
        onNext={(text, due) => selected && send(updateNextStep, { dealId: selected.id, nextStep: text, nextStepDue: due }, { id: selected.id, nextStep: text, nextStepDue: due })}
        onTouch={(kind, ball, note) => selected && send(logTouch, { dealId: selected.id, kind, ball, note }, { id: selected.id, ball })}
      />

      <MoveDialog
        dialog={dialog}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => {
          if (!dialog) return;
          if (dialog.kind === "won") moveTo(dialog.deal, "Won");
          else if (dialog.kind === "lost") moveTo(dialog.deal, LOST, reason);
          else moveTo(dialog.deal, dialog.target);
          setDialog(null);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <span className="db-chip">
      {children}
      <button type="button" onClick={onClear} aria-label="Remove this filter">
        <X size={12} weight="bold" />
      </button>
    </span>
  );
}

function Column({ col, droppable, isLost, children }: { col: Col; droppable: boolean; isLost: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.id, disabled: !droppable });
  const total = col.deals.reduce((s, d) => s + d.pkr, 0);
  return (
    <section ref={setNodeRef} className={`db-col${isOver ? " over" : ""}${isLost ? " lost" : ""}${col.id === "Won" || col.id === "won" ? " won" : ""}`} aria-label={`${col.title}: ${col.deals.length} deals`}>
      <header>
        <h2>
          {col.title} <i>{col.deals.length}</i>
        </h2>
        {col.deals.length > 0 && <span className="db-col-total">PKR {short(total)}</span>}
        <p>{col.means}</p>
      </header>
      <div className="db-cards">
        {children}
        {col.deals.length === 0 && <div className="db-col-empty">{droppable ? "Drop a card here" : "Nothing here"}</div>}
      </div>
    </section>
  );
}

function DraggableCard({ deal, draggable, onOpen }: { deal: BoardDeal; draggable: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id, disabled: !draggable });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      aria-roledescription={draggable ? "Deal card. Press Space to pick up and move, Enter to open." : "Deal card"}
      className={`db-card-wrap${isDragging ? " ghost" : ""}${draggable ? " can-drag" : ""}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter") onOpen();
      }}
    >
      <CardBody deal={deal} />
    </div>
  );
}

function CardBody({ deal: d, lifted }: { deal: BoardDeal; lifted?: boolean }) {
  const due = dueLabel(d.nextStepDue);
  return (
    <article className={`dc${lifted ? " lifted" : ""}${d.stalled !== null ? " quiet" : ""}`} style={{ ["--c" as string]: lineColor(d.line) }}>
      <div className="dc-top">
        <span className="dc-client">{d.accountName}</span>
        <span className="dc-owner" title={`Looked after by ${d.ownerName ?? "nobody yet"}`}>
          {d.ownerName ? initials(d.ownerName) : "?"}
        </span>
      </div>
      <h3>{d.title}</h3>
      <div className="dc-money">
        <b>
          {d.currency} {short(d.value)}
        </b>
        <span className={`dc-call ${d.call}`} title={CALLS.find((c) => c.value === d.call)?.plain}>
          {callLabel(d.call)}
        </span>
      </div>
      {d.stage === "Won" && d.handover !== "accepted" ? (
        <p className="dc-flag won">
          <Trophy size={14} weight="fill" aria-hidden /> Waiting for Delivery
        </p>
      ) : d.stalled !== null ? (
        <p className="dc-flag quiet">
          <WarningCircle size={14} weight="fill" aria-hidden /> Quiet for {d.stalled} days
        </p>
      ) : null}
      <p className={`dc-next${due.tone === "overdue" ? " late" : ""}`}>
        <CalendarBlank size={14} aria-hidden />
        <span>{d.nextStep ? d.nextStep : <em>No next step yet</em>}</span>
        {d.nextStepDue && <b>{due.text}</b>}
      </p>
      <div className="dc-foot">
        <Over balls={d.balls} />
      </div>
    </article>
  );
}

function LostDrop({ visible }: { visible: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: LOST });
  return (
    <div ref={setNodeRef} className={`db-lostdrop${visible ? " show" : ""}${isOver ? " over" : ""}`} aria-hidden={!visible}>
      <XCircle size={22} weight="duotone" aria-hidden /> Drop here if the client said no (mark as lost)
    </div>
  );
}

function DealList({ deals, onOpen }: { deals: BoardDeal[]; onOpen: (id: string) => void }) {
  return (
    <div className="table-wrap db-list">
      <table className="tbl">
        <thead>
          <tr>
            <th>Client and deal</th>
            <th>Step</th>
            <th className="r">Worth</th>
            <th>How sure</th>
            <th>Next step</th>
            <th>Recent contact</th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => {
            const due = dueLabel(d.nextStepDue);
            return (
              <tr key={d.id} className={d.stalled !== null ? "is-stalled" : undefined} onClick={() => onOpen(d.id)} style={{ cursor: "pointer" }}>
                <td>
                  <div className="db-cell">
                    <span className="db-dot" style={{ background: lineColor(d.line) }} aria-hidden />
                    <button type="button" className="db-linkbtn" onClick={() => onOpen(d.id)}>
                      <b>{d.title}</b>
                      <small>{d.accountName}</small>
                    </button>
                  </div>
                </td>
                <td>{d.stage}</td>
                <td className="r">
                  <span className="money">
                    {d.currency} {short(d.value)}
                  </span>
                </td>
                <td>
                  <span className={`dc-call ${d.call}`}>{callLabel(d.call)}</span>
                </td>
                <td>
                  <b style={{ fontWeight: 500 }}>{d.nextStep || "—"}</b>
                  {d.nextStepDue && <small className={due.tone === "overdue" ? "late-txt" : ""}>{due.text}</small>}
                </td>
                <td>
                  <Over balls={d.balls} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ filter menu & legend */

function Popover({ label, icon, badge, children }: { label: string; icon: React.ReactNode; badge?: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details ref={ref} className="db-pop">
      <summary className="btn">
        {icon}
        {label}
        {badge ? <i className="db-badge">{badge}</i> : null}
        <CaretDown size={12} aria-hidden />
      </summary>
      <div className="db-pop-body">{children}</div>
    </details>
  );
}

function FilterMenu(p: {
  active: number;
  owners: { id: string; name: string }[];
  me: string;
  owner: string;
  setOwner: (v: string) => void;
  line: string;
  setLine: (v: string) => void;
  calls: Call[];
  setCalls: (v: Call[]) => void;
  nudge: boolean;
  setNudge: (v: boolean) => void;
  closedShown: boolean;
  onClear: () => void;
}) {
  const router = useRouter();
  const toggleClosed = () => {
    const u = new URL(window.location.href);
    if (p.closedShown) u.searchParams.delete("closed");
    else u.searchParams.set("closed", "1");
    router.push(u.pathname + u.search, { scroll: false });
  };
  return (
    <Popover label="Filter" icon={<Funnel size={16} aria-hidden />} badge={p.active}>
      <label className="field">
        <span>Looked after by</span>
        <select className="select" value={p.owner} onChange={(e) => p.setOwner(e.target.value)}>
          <option value="">Everyone</option>
          {p.owners.some((o) => o.id === p.me) && <option value={p.me}>Only me</option>}
          {p.owners
            .filter((o) => o.id !== p.me)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </label>
      <label className="field">
        <span>Type of service</span>
        <select className="select" value={p.line} onChange={(e) => p.setLine(e.target.value)}>
          <option value="">All services</option>
          {(Object.keys(LINES) as Line[]).map((l) => (
            <option key={l} value={l}>
              {LINES[l].label}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>How sure</span>
        <div className="db-seg">
          {CALLS.map((c) => {
            const on = p.calls.includes(c.value);
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={on}
                title={c.plain}
                onClick={() => p.setCalls(on ? p.calls.filter((x) => x !== c.value) : [...p.calls, c.value])}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={p.nudge} onChange={(e) => p.setNudge(e.target.checked)} />
        Only deals that need a nudge (late, quiet or no next step)
      </label>
      <label className="check">
        <input type="checkbox" checked={p.closedShown} onChange={toggleClosed} />
        Also show lost deals and finished wins
      </label>
      <button type="button" className="btn ghost sm" onClick={p.onClear}>
        Clear filters
      </button>
    </Popover>
  );
}

function Legend() {
  return (
    <Popover label="What do the marks mean?" icon={<Info size={16} aria-hidden />}>
      <div className="db-legend">
        <b>Recent contact (oldest → newest)</b>
        <ul>
          {OUTCOMES.map((b) => (
            <li key={b}>
              <BallMark ball={b} /> {BALLS[b].label}
            </li>
          ))}
        </ul>
        <b>How sure</b>
        <ul>
          {CALLS.map((c) => (
            <li key={c.value}>
              <span className={`dc-call ${c.value}`}>{c.label}</span> {c.plain}
            </li>
          ))}
        </ul>
        <b>Colour along the top of a card</b>
        <ul className="db-legend-lines">
          {(Object.keys(LINES) as Line[]).map((l) => (
            <li key={l}>
              <span className="db-dot" style={{ background: lineColor(l) }} /> {LINES[l].label}
            </li>
          ))}
        </ul>
      </div>
    </Popover>
  );
}

/* ------------------------------------------------------------------ quick panel */

function QuickPanel({
  deal,
  canEdit,
  onClose,
  onMove,
  onCall,
  onNext,
  onTouch,
}: {
  deal: BoardDeal | null;
  canEdit: boolean;
  onClose: () => void;
  onMove: (target: string) => void;
  onCall: (c: Call) => void;
  onNext: (text: string, due: string) => void;
  onTouch: (kind: string, ball: Ball, note: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Non-modal on purpose: pop-up confirmations (toasts) must show above the panel.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (deal && !el.open) el.show();
    if (!deal && el.open) el.close();
  }, [deal]);
  useEffect(() => {
    if (!deal) return;
    const onKey = (e: KeyboardEvent) => {
      // A confirm box on top closes first.
      if (e.key === "Escape" && !document.querySelector("dialog.confirm[open], dialog.sheet[open]")) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deal, onClose]);

  return (
    <>
      {deal && <div className="db-scrim" onClick={onClose} aria-hidden />}
      <dialog ref={ref} className="db-panel" onClose={onClose} aria-label={deal ? `Deal: ${deal.title}` : "Deal"}>
        {deal && <PanelBody key={deal.id} deal={deal} canEdit={canEdit} onClose={onClose} onMove={onMove} onCall={onCall} onNext={onNext} onTouch={onTouch} />}
      </dialog>
    </>
  );
}

function PanelBody({
  deal: d,
  canEdit,
  onClose,
  onMove,
  onCall,
  onNext,
  onTouch,
}: {
  deal: BoardDeal;
  canEdit: boolean;
  onClose: () => void;
  onMove: (target: string) => void;
  onCall: (c: Call) => void;
  onNext: (text: string, due: string) => void;
  onTouch: (kind: string, ball: Ball, note: string) => void;
}) {
  const steps = PIPELINES[d.type].map((s) => s.stage);
  const idx = steps.indexOf(d.stage);
  const nextStage = idx >= 0 && idx < steps.length - 1 ? steps[idx + 1] : null;
  const locked = d.handover === "accepted";
  const editable = canEdit && !locked;

  const [nextText, setNextText] = useState(d.nextStep);
  const [nextDue, setNextDue] = useState(d.nextStepDue ?? "");
  const [kind, setKind] = useState<string>("call");
  const [ball, setBall] = useState<Ball>(DEFAULT_BALL.call);
  const [note, setNote] = useState("");
  const due = dueLabel(d.nextStepDue);

  return (
    <div className="dp">
      <header className="dp-head" style={{ ["--c" as string]: lineColor(d.line) }}>
        <div>
          <Link href={`/accounts/${d.accountId}`} className="dp-client">
            {d.accountName}
          </Link>
          <h2>{d.title}</h2>
          <p className="dp-meta">
            {d.ref} · {d.product ?? LINES[d.line].label} · looked after by {d.ownerName ?? "nobody yet"}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" autoFocus>
          <X size={18} />
        </button>
      </header>

      <div className="dp-money">
        <b>
          {d.currency} {short(d.value)}
        </b>
        {d.currency !== "PKR" && <span>≈ PKR {short(d.pkr)}</span>}
      </div>

      {locked && (
        <p className="msg info">
          <CheckCircle size={16} weight="fill" aria-hidden /> Delivery accepted this win. It&apos;s now a project, so it can&apos;t be changed here.
        </p>
      )}
      {!canEdit && <p className="msg info">You can look, but only sales and admins can change deals.</p>}

      <section className="dp-sec">
        <h3>Where it is</h3>
        <ol className="dp-steps">
          {steps.map((s, i) => (
            <li key={s} className={d.stage === LOST ? "" : i < idx ? "done" : i === idx ? "now" : ""}>
              {editable && s !== d.stage ? (
                <button type="button" onClick={() => onMove(s)} title={`Move to ${s}: ${stepMeans(s)}`}>
                  {s}
                </button>
              ) : (
                <span title={stepMeans(s)}>{s}</span>
              )}
            </li>
          ))}
        </ol>
        <p className="dp-hint">
          {d.stage === LOST ? "This deal is lost. Pick any step above to reopen it." : <>Now: <b>{d.stage}</b>. {stepMeans(d.stage)}</>}
        </p>
        {editable && nextStage && d.stage !== LOST && (
          <button type="button" className="btn primary dp-advance" onClick={() => onMove(nextStage)}>
            {nextStage === "Won" ? <Trophy size={16} weight="fill" aria-hidden /> : null}
            Move to {nextStage}
            <ArrowRight size={16} aria-hidden />
          </button>
        )}
        {editable && d.stage !== LOST && (
          <button type="button" className="btn ghost sm dp-lost" onClick={() => onMove(LOST)}>
            The client said no
          </button>
        )}
      </section>

      <section className="dp-sec">
        <h3>How sure are you?</h3>
        <div className="dp-calls">
          {CALLS.map((c) => (
            <button key={c.value} type="button" aria-pressed={d.call === c.value} disabled={!editable} onClick={() => onCall(c.value)}>
              <b>{c.label}</b>
              <span>{c.plain}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="dp-sec">
        <h3>Next step</h3>
        {editable ? (
          <form
            className="dp-next"
            onSubmit={(e) => {
              e.preventDefault();
              if (nextText.trim().length < 3) return notify.error("Write the next step (at least 3 characters).");
              if (!nextDue) return notify.error("Pick a date for the next step.");
              onNext(nextText.trim(), nextDue);
            }}
          >
            <input className="input" value={nextText} onChange={(e) => setNextText(e.target.value)} placeholder="e.g. Call their IT head about the scope" maxLength={200} aria-label="Next step" />
            <input className="input" type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} aria-label="By when" />
            <button className="btn dark" type="submit">
              Save
            </button>
          </form>
        ) : (
          <p>{d.nextStep || "No next step yet."}</p>
        )}
        {d.nextStepDue && <p className={`dp-hint${due.tone === "overdue" ? " late-txt" : ""}`}>Due: {due.text}</p>}
        {editable && d.stage !== LOST && d.stage !== "Won" && <p className="dp-hint">Tip: usually the next move here is to {stepNext(d.stage)}</p>}
      </section>

      <section className="dp-sec">
        <h3>Recent contact</h3>
        <Over balls={d.balls} size="lg" />
        {editable && (
          <form
            className="dp-touch"
            onSubmit={(e) => {
              e.preventDefault();
              onTouch(kind, ball, note.trim());
              setNote("");
            }}
          >
            <span className="dp-label">What happened?</span>
            <div className="dp-kinds">
              {QUICK_KINDS.map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kind === value}
                  onClick={() => {
                    setKind(value);
                    setBall(DEFAULT_BALL[value]);
                  }}
                >
                  <Icon size={18} weight="duotone" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <span className="dp-label">How did it go?</span>
            <div className="dp-outcomes">
              {OUTCOMES.map((b) => (
                <button key={b} type="button" aria-pressed={ball === b} onClick={() => setBall(b)}>
                  <BallMark ball={b} /> {BALLS[b].label}
                </button>
              ))}
            </div>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Short note (optional)" maxLength={500} aria-label="Note" />
            <button className="btn primary" type="submit">
              Log this contact
            </button>
          </form>
        )}
      </section>

      {canEdit && (
        <div className="dp-fix">
          <EditDealButton dealId={d.id} className="btn" label="Edit or delete this deal" />
        </div>
      )}
      <Link href={`/deals/${d.id}`} className="btn dp-full">
        Open the full deal page (price, handover form, history)
        <ArrowSquareOut size={16} aria-hidden />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ confirm dialogs */

function MoveDialog({ dialog, onCancel, onConfirm }: { dialog: Dialog; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (dialog && !el.open) el.showModal();
    if (!dialog && el.open) el.close();
  }, [dialog]);
  return (
    <dialog ref={ref} className="sheet confirm" onClose={onCancel} aria-label="Confirm the move">
      {dialog && <DialogBody key={dialog.deal.id + dialog.kind} dialog={dialog} onCancel={onCancel} onConfirm={onConfirm} />}
    </dialog>
  );
}

function DialogBody({ dialog, onCancel, onConfirm }: { dialog: NonNullable<Dialog>; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const d = dialog.deal;
  if (dialog.kind === "won")
    return (
      <>
        <div className="confirm-body">
          <Illo name="trophy" size={110} />
          <div>
            <h2>Mark “{d.title}” as won?</h2>
            <ul className="confirm-text">
              <li>It counts toward this quarter&apos;s sales goal.</li>
              <li>Delivery gets 3 working days to accept the handover.</li>
              <li>Next, you fill in a short handover form saying what was sold.</li>
            </ul>
          </div>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onCancel} autoFocus>
            Not yet
          </button>
          <button type="button" className="btn primary" onClick={() => onConfirm("")}>
            <Trophy size={16} weight="fill" aria-hidden /> Yes, they signed
          </button>
        </div>
      </>
    );
  if (dialog.kind === "unwin")
    return (
      <>
        <div className="confirm-body">
          <span className="confirm-icon danger" aria-hidden>
            <WarningCircle size={26} weight="duotone" />
          </span>
          <div>
            <h2>Move “{d.title}” out of Won?</h2>
            <ul className="confirm-text">
              <li>It goes back to {dialog.target} and stops counting toward the goal.</li>
              <li>The handover to Delivery is cancelled for now.</li>
              <li>You can undo this straight after.</li>
            </ul>
          </div>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onCancel} autoFocus>
            No, keep it won
          </button>
          <button type="button" className="btn danger-solid" onClick={() => onConfirm("")}>
            Yes, move it back
          </button>
        </div>
      </>
    );
  const ok = reason.trim().length >= 5;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onConfirm(reason.trim());
      }}
    >
      <div className="confirm-body">
        <span className="confirm-icon danger" aria-hidden>
          <XCircle size={26} weight="duotone" />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>Mark “{d.title}” as lost?</h2>
          <p className="confirm-text">It leaves the board and stops counting toward the goal. You can reopen it any time.</p>
          <span className="dp-label" style={{ marginTop: 10 }}>
            Why didn&apos;t it happen?
          </span>
          <div className="dp-reasons">
            {LOST_REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>
                {r}
              </button>
            ))}
          </div>
          <textarea className="textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Or write it in your own words" maxLength={300} />
          {!ok && <p className="next-hint">Pick a reason or write one (at least 5 characters).</p>}
        </div>
      </div>
      <div className="confirm-actions">
        <button type="button" className="btn" onClick={onCancel} autoFocus>
          No, go back
        </button>
        <button type="submit" className="btn danger-solid" disabled={!ok}>
          Mark as lost
        </button>
      </div>
    </form>
  );
}
