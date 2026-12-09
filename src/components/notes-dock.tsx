"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlarmIcon, BellRingingIcon, CheckIcon, LinkSimpleIcon, NoteIcon, PlusIcon, PushPinIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import {
  deleteNote,
  restoreNote,
  saveNote,
  saveReminder,
  setReminderDone,
  snoozeReminder,
  type MyNote,
  type NotesResult,
} from "@/lib/actions/notes";

/* ------------------------------------------------------------------ time helpers */

const pad = (n: number) => String(n).padStart(2, "0");
/** Date → value for <input type="datetime-local"> in the browser's own time zone. */
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (base: Date, days: number, h: number, m = 0) => {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return d;
};

function quickTimes(now: Date): { label: string; when: Date }[] {
  const out: { label: string; when: Date }[] = [{ label: "In 1 hour", when: new Date(now.getTime() + 3_600_000) }];
  if (now.getHours() < 16) out.push({ label: "This evening", when: at(now, 0, 17) });
  out.push({ label: "Tomorrow 9 am", when: at(now, 1, 9) });
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  out.push({ label: "Next Monday", when: at(now, toMonday, 9) });
  return out;
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

function whenLabel(iso: string, now: Date): { text: string; tone: "late" | "soon" | "" } {
  const d = new Date(iso);
  const mins = Math.round((d.getTime() - now.getTime()) / 60_000);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (mins < 0) {
    const ago = -mins < 60 ? `${-mins} min` : -mins < 60 * 48 ? `${Math.round(-mins / 60)} h` : `${Math.round(-mins / 1440)} days`;
    return { text: `Due ${ago} ago`, tone: "late" };
  }
  if (mins < 60) return { text: `In ${Math.max(1, mins)} min`, tone: "soon" };
  if (sameDay(d, now)) return { text: `Today ${timeFmt.format(d)}`, tone: "soon" };
  if (sameDay(d, at(now, 1, 12))) return { text: `Tomorrow ${timeFmt.format(d)}`, tone: "" };
  return { text: `${dayFmt.format(d)}, ${timeFmt.format(d)}`, tone: "" };
}

const COLORS: MyNote["color"][] = ["yellow", "green", "blue", "pink", "white"];
const COLOR_NAME: Record<MyNote["color"], string> = { yellow: "Yellow", green: "Green", blue: "Blue", pink: "Pink", white: "White" };

/* ------------------------------------------------------------------ dock */

/**
 * Notes & reminders, on every page: a button in the corner opens a drawer with your reminders
 * (with a time, and optionally the page they were set from) and your sticky notes. When a reminder
 * comes due a toast pops up wherever you are, with Done / Snooze / Open.
 */
export function NotesDock({ initial }: { initial: MyNote[] }) {
  const [items, setItems] = useState<MyNote[]>(initial);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"reminders" | "notes">("reminders");
  const [now, setNow] = useState(() => new Date());
  const [, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const shown = useRef<Set<string>>(new Set());

  const apply = useCallback((r: NotesResult) => {
    setItems(r.notes);
    if (r.error) toast.error(r.error);
    return r;
  }, []);
  const run = useCallback((fn: () => Promise<NotesResult>) => start(async () => void apply(await fn())), [apply]);

  const reminders = useMemo(() => items.filter((n) => n.kind === "reminder"), [items]);
  const notes = useMemo(() => items.filter((n) => n.kind === "note"), [items]);
  const due = reminders.filter((r) => !r.doneAt && r.remindAt && new Date(r.remindAt) <= now);

  // Tick every 30 s so "due" and the countdown labels stay true.
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // Pop a toast once per reminder (per time it's due), on whatever page you're on.
  useEffect(() => {
    for (const r of due) {
      const key = `${r.id}@${r.remindAt}`;
      if (shown.current.has(key) || sessionStorage.getItem(`rem:${key}`)) continue;
      shown.current.add(key);
      sessionStorage.setItem(`rem:${key}`, "1");
      toast.warning(r.body, {
        id: `rem-${r.id}`,
        duration: Infinity,
        icon: <BellRingingIcon size={20} weight="fill" color="var(--amber)" />,
        description: r.href ? (
          <Link href={r.href} onClick={() => toast.dismiss(`rem-${r.id}`)} className="nd-toast-link">
            Open {r.hrefLabel || "the page"}
          </Link>
        ) : (
          "Reminder"
        ),
        action: { label: "Done", onClick: () => run(() => setReminderDone(r.id, true)) },
        cancel: { label: "Snooze 1 h", onClick: () => run(() => snoozeReminder(r.id, 60)) },
      });
    }
  }, [due, run]);

  // Tell the top bar how many are due, and let its Reminders tile open this drawer.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("notes:due", { detail: due.length }));
  }, [due.length]);
  useEffect(() => {
    const o = () => {
      setTab("reminders");
      setOpen(true);
    };
    window.addEventListener("notes:open", o);
    return () => window.removeEventListener("notes:open", o);
  }, []);

  // Alt+N opens and closes the drawer from anywhere.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const remove = (n: MyNote) => {
    setItems((all) => all.filter((x) => x.id !== n.id));
    start(async () => {
      apply(await deleteNote(n.id));
      toast(n.kind === "note" ? "Note deleted." : "Reminder deleted.", {
        action: { label: "Undo", onClick: () => run(() => restoreNote(n)) },
      });
    });
  };

  return (
    <>
      <button type="button" className={`nd-fab${due.length ? " has-due" : ""}`} onClick={() => setOpen(true)} aria-haspopup="dialog" title="Notes & reminders (Alt+N)">
        <NoteIcon size={18} weight="duotone" aria-hidden />
        <span>Notes &amp; reminders</span>
        {due.length > 0 && (
          <b className="nd-badge" aria-label={`${due.length} due`}>
            {due.length}
          </b>
        )}
      </button>

      <dialog ref={dialog} className="nd-drawer" aria-label="Notes and reminders" onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="nd-inner">
          <div className="nd-head">
            <div className="nd-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "reminders"} onClick={() => setTab("reminders")}>
                <AlarmIcon size={16} weight="duotone" aria-hidden />
                Reminders
                {due.length > 0 && <b className="nd-badge">{due.length}</b>}
              </button>
              <button type="button" role="tab" aria-selected={tab === "notes"} onClick={() => setTab("notes")}>
                <NoteIcon size={16} weight="duotone" aria-hidden />
                Sticky notes <span className="nd-count">{notes.length}</span>
              </button>
            </div>
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>
              <XIcon size={16} aria-hidden />
            </button>
          </div>
          {open && (tab === "reminders" ? <Reminders items={reminders} now={now} run={run} remove={remove} /> : <Notes items={notes} run={run} remove={remove} apply={apply} />)}
          <p className="nd-foot">Only you can see these. Alt+N opens this from any page.</p>
        </div>
      </dialog>
    </>
  );
}

/* ------------------------------------------------------------------ reminders */

function Reminders({
  items,
  now,
  run,
  remove,
}: {
  items: MyNote[];
  now: Date;
  run: (fn: () => Promise<NotesResult>) => void;
  remove: (n: MyNote) => void;
}) {
  const path = usePathname();
  const [body, setBody] = useState("");
  const [custom, setCustom] = useState(() => toLocalInput(at(now, 1, 9)));
  const [link, setLink] = useState(path !== "/" && path !== "/today");
  const [showDone, setShowDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pageName = typeof document !== "undefined" ? document.querySelector("main h1")?.textContent?.trim().slice(0, 160) || document.title : "";

  const add = (when: Date) => {
    const text = body.trim();
    if (!text) {
      input.current?.focus();
      toast.error("Write what to remind you about first.");
      return;
    }
    run(() => saveReminder({ body: text, remindAt: when.toISOString(), href: link ? path : null, hrefLabel: link ? pageName : null }));
    setBody("");
    toast.success(`Reminder set for ${whenLabel(when.toISOString(), new Date()).text.replace(/^In /, "in ").toLowerCase()}.`);
  };

  const open = items.filter((r) => !r.doneAt).sort((a, b) => (a.remindAt ?? "").localeCompare(b.remindAt ?? ""));
  const done = items.filter((r) => r.doneAt).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  const late = open.filter((r) => r.remindAt && new Date(r.remindAt) <= now);
  const later = open.filter((r) => !r.remindAt || new Date(r.remindAt) > now);

  return (
    <div className="nd-body">
      <form
        className="nd-add"
        onSubmit={(e) => {
          e.preventDefault();
          add(new Date(custom));
        }}
      >
        <label className="sr-only" htmlFor="nd-rem">
          Remind me to
        </label>
        <input id="nd-rem" ref={input} className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Remind me to… e.g. call Ali about the revised price" maxLength={500} autoFocus />
        <div className="nd-when" role="group" aria-label="When">
          {quickTimes(now).map((q) => (
            <button key={q.label} type="button" className="btn sm" onClick={() => add(q.when)}>
              {q.label}
            </button>
          ))}
        </div>
        <div className="nd-custom">
          <input className="input" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Pick a date and time" />
          <button type="submit" className="btn dark sm">
            Set reminder
          </button>
        </div>
        {path !== "/" && (
          <label className="check nd-link">
            <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} />
            <LinkSimpleIcon size={14} aria-hidden /> Link it to this page{pageName ? `: ${pageName}` : ""}
          </label>
        )}
      </form>

      {late.length > 0 && (
        <section className="nd-group">
          <h3 className="late">Due now · {late.length}</h3>
          <ul>
            {late.map((r) => (
              <ReminderRow key={r.id} r={r} now={now} run={run} remove={remove} />
            ))}
          </ul>
        </section>
      )}
      <section className="nd-group">
        <h3>Coming up · {later.length}</h3>
        {later.length ? (
          <ul>
            {later.map((r) => (
              <ReminderRow key={r.id} r={r} now={now} run={run} remove={remove} />
            ))}
          </ul>
        ) : (
          <p className="nd-empty">Nothing coming up. Type above and pick a time.</p>
        )}
      </section>
      {done.length > 0 && (
        <section className="nd-group">
          <button type="button" className="nd-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
            {showDone ? "Hide" : "Show"} done · {done.length}
          </button>
          {showDone && (
            <ul>
              {done.slice(0, 30).map((r) => (
                <ReminderRow key={r.id} r={r} now={now} run={run} remove={remove} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function ReminderRow({ r, now, run, remove }: { r: MyNote; now: Date; run: (fn: () => Promise<NotesResult>) => void; remove: (n: MyNote) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(r.body);
  const [when, setWhen] = useState(() => toLocalInput(r.remindAt ? new Date(r.remindAt) : new Date()));
  const w = r.remindAt ? whenLabel(r.remindAt, now) : { text: "No time", tone: "" as const };
  const isDone = !!r.doneAt;

  if (editing)
    return (
      <li className="nd-rem editing">
        <form
          className="nd-edit"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            run(() => saveReminder({ id: r.id, body: text.trim(), remindAt: new Date(when).toISOString(), href: r.href, hrefLabel: r.hrefLabel }));
            setEditing(false);
          }}
        >
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoFocus aria-label="Reminder" />
          <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When" />
          <div className="row">
            <button type="submit" className="btn sm dark">
              Save
            </button>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      </li>
    );

  return (
    <li className={`nd-rem${isDone ? " done" : ""}`}>
      <button
        type="button"
        className={`nd-tick${isDone ? " on" : ""}`}
        aria-label={isDone ? `Mark "${r.body}" not done` : `Mark "${r.body}" done`}
        onClick={() => run(() => setReminderDone(r.id, !isDone))}
      >
        {isDone && <CheckIcon size={12} weight="bold" aria-hidden />}
      </button>
      <div className="nd-rem-main">
        <button type="button" className="nd-rem-text" onClick={() => setEditing(true)} title="Click to edit">
          {r.body}
        </button>
        <div className="nd-rem-meta">
          <span className={`nd-when-tag ${isDone ? "" : w.tone}`}>{isDone ? "Done" : w.text}</span>
          {r.href && (
            <Link href={r.href} className="nd-open">
              <LinkSimpleIcon size={12} aria-hidden />
              {r.hrefLabel || "Open page"}
            </Link>
          )}
        </div>
      </div>
      <div className="nd-rem-acts">
        {!isDone && (
          <button type="button" className="btn sm ghost" onClick={() => run(() => snoozeReminder(r.id, w.tone === "late" ? 60 : 24 * 60))} title={w.tone === "late" ? "Remind me again in 1 hour" : "Push it back a day"}>
            {w.tone === "late" ? "+1 h" : "+1 day"}
          </button>
        )}
        <button type="button" className="icon-btn" aria-label={`Delete "${r.body}"`} onClick={() => remove(r)}>
          <TrashIcon size={14} aria-hidden />
        </button>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ sticky notes */

function Notes({
  items,
  run,
  remove,
  apply,
}: {
  items: MyNote[];
  run: (fn: () => Promise<NotesResult>) => void;
  remove: (n: MyNote) => void;
  apply: (r: NotesResult) => NotesResult;
}) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [, start] = useTransition();
  const add = (color: MyNote["color"] = "yellow") =>
    start(async () => {
      const before = new Set(items.map((n) => n.id));
      const r = apply(await saveNote({ body: "", color }));
      const fresh = r.notes.find((n) => n.kind === "note" && !before.has(n.id));
      if (fresh) setFocusId(fresh.id);
    });

  return (
    <div className="nd-body">
      <div className="nd-notes-bar">
        <button type="button" className="btn primary sm" onClick={() => add()}>
          <PlusIcon size={14} weight="bold" aria-hidden />
          New note
        </button>
        <span className="mute small">Saves as you type.</span>
      </div>
      {items.length === 0 ? (
        <p className="nd-empty">No notes yet. Jot down anything you want to keep in front of you: phone numbers, prices, things to mention on the next call.</p>
      ) : (
        <div className="nd-grid">
          {items.map((n) => (
            <StickyNote key={n.id} note={n} autoFocus={n.id === focusId} run={run} remove={remove} />
          ))}
        </div>
      )}
    </div>
  );
}

function StickyNote({ note, autoFocus, run, remove }: { note: MyNote; autoFocus: boolean; run: (fn: () => Promise<NotesResult>) => void; remove: (n: MyNote) => void }) {
  const [text, setText] = useState(note.body);
  const [saved, setSaved] = useState(true);
  const timer = useRef<number | null>(null);
  const latest = useRef({ text, color: note.color, pinned: note.pinned });

  const persist = useCallback(
    (patch: Partial<{ text: string; color: MyNote["color"]; pinned: boolean }> = {}) => {
      latest.current = { ...latest.current, ...patch };
      const v = latest.current;
      run(() => saveNote({ id: note.id, body: v.text, color: v.color, pinned: v.pinned }));
      setSaved(true);
    },
    [note.id, run],
  );

  // Save shortly after typing stops, and on the way out.
  const onType = (v: string) => {
    setText(v);
    setSaved(false);
    latest.current.text = v;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => persist(), 700);
  };
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  return (
    <div className={`nd-note c-${note.color}${note.pinned ? " pinned" : ""}`}>
      <textarea
        value={text}
        onChange={(e) => onType(e.target.value)}
        onBlur={() => {
          if (!saved) {
            if (timer.current) window.clearTimeout(timer.current);
            persist();
          }
        }}
        maxLength={4000}
        placeholder="Write anything…"
        aria-label="Sticky note"
        autoFocus={autoFocus}
        rows={5}
      />
      <div className="nd-note-bar">
        <div className="nd-swatches" role="group" aria-label="Note colour">
          {COLORS.map((c) => (
            <button key={c} type="button" className={`sw c-${c}`} aria-label={COLOR_NAME[c]} aria-pressed={note.color === c} onClick={() => persist({ color: c })} />
          ))}
        </div>
        <span className="nd-saved" aria-live="polite">
          {saved ? "" : "Saving…"}
        </span>
        <button type="button" className={`icon-btn${note.pinned ? " on" : ""}`} aria-pressed={note.pinned} aria-label={note.pinned ? "Unpin" : "Pin to the top"} title={note.pinned ? "Unpin" : "Pin to the top"} onClick={() => persist({ pinned: !note.pinned })}>
          <PushPinIcon size={14} weight={note.pinned ? "fill" : "regular"} aria-hidden />
        </button>
        <button type="button" className="icon-btn" aria-label="Delete note" onClick={() => remove({ ...note, body: latest.current.text })}>
          <TrashIcon size={14} aria-hidden />
        </button>
      </div>
    </div>
  );
}
