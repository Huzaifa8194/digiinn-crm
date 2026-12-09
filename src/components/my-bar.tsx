"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlarmIcon,
  ArrowCounterClockwiseIcon,
  BriefcaseIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckIcon,
  ClockIcon,
  FlagCheckeredIcon,
  HandshakeIcon,
  ListChecksIcon,
  MoonStarsIcon,
  PencilSimpleIcon,
  SlidersHorizontalIcon,
  SpeedometerIcon,
  SunHorizonIcon,
  SunIcon,
  TargetIcon,
  TrayIcon,
  UsersThreeIcon,
  XIcon,
  type Icon,
} from "@phosphor-icons/react";
import { saveBarPrefs } from "@/lib/actions/prefs";
import {
  ACCENTS,
  CITIES,
  CORNERS,
  GREETINGS,
  LOOKS,
  LOOK_INFO,
  PATTERNS,
  TEXT_SIZES,
  THEMES,
  THEME_INFO,
  TILES,
  appAttrs,
  defaultPrefs,
  tilesFor,
  type Accent,
  type BarData,
  type BarPrefs,
  type City,
  type Greeting,
  type TileId,
} from "@/lib/bar";
import { short } from "@/lib/format";
import { NumberInput } from "@/components/number-input";
import { parseAmount } from "@/lib/numbers";

const TZ = "Asia/Karachi";
const hourIn = (d: Date, tz: string) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: tz }).format(d)) % 24;
const timeIn = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(d);
const dateHere = (d: Date) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(d);

const TILE_ICON: Record<TileId, Icon> = {
  myGoal: TargetIcon,
  todo: ListChecksIcon,
  myDeals: BriefcaseIcon,
  teamGoal: FlagCheckeredIcon,
  pace: SpeedometerIcon,
  reminders: AlarmIcon,
  leads: TrayIcon,
  handovers: HandshakeIcon,
  weeks: UsersThreeIcon,
  clock: ClockIcon,
};

/**
 * Your bar: the strip across the top of every page, shaped by each person. A greeting by name,
 * today's focus in their own words, and the tiles they chose, in their order, in the look they like.
 */
export function MyBar({ data, initial, role, nowIso }: { data: BarData; initial: BarPrefs; role: string; nowIso: string }) {
  const [prefs, setPrefs] = useState<BarPrefs>(initial);
  const [now, setNow] = useState(() => new Date(nowIso));
  const [open, setOpen] = useState(false);
  const [goalFocus, setGoalFocus] = useState(false);
  const [remDue, setRemDue] = useState(data.remindersDue);
  const [saving, start] = useTransition();
  const timer = useRef<number | null>(null);

  // Clocks and the greeting move with real time.
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(t);
  }, []);
  // Your look applies to the whole app the moment you pick it.
  useEffect(() => {
    const app = document.querySelector<HTMLElement>(".app");
    if (!app) return;
    for (const [k, v] of Object.entries(appAttrs(prefs))) {
      if (v === undefined) app.removeAttribute(k);
      else app.setAttribute(k, v);
    }
  }, [prefs]);
  // The notes dock says how many reminders are due.
  useEffect(() => {
    const on = (e: Event) => setRemDue((e as CustomEvent<number>).detail ?? 0);
    window.addEventListener("notes:due", on);
    return () => window.removeEventListener("notes:due", on);
  }, []);

  const update = (patch: Partial<BarPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () =>
        start(async () => {
          const r = await saveBarPrefs(next);
          if (r.error) toast.error(r.error);
        }),
      500,
    );
  };

  const h = hourIn(now, TZ);
  const GreetIcon = h >= 5 && h < 17 ? SunIcon : h >= 17 && h < 20 ? SunHorizonIcon : MoonStarsIcon;
  const name = prefs.name || data.firstName;
  const hello =
    prefs.greeting === "time"
      ? `Good ${h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : "evening"}, ${name}`
      : prefs.greeting === "salaam"
        ? `Assalam-o-Alaikum, ${name}`
        : prefs.greeting === "hey"
          ? `Hey ${name}`
          : name;

  const openCustomise = (focusGoal = false) => {
    setGoalFocus(focusGoal);
    setOpen(true);
  };

  return (
    <>
      <header className={`strip mybar t-${prefs.theme} s-${prefs.size}`} aria-label="Your bar">
        <div className="mb-hello">
          <GreetIcon className="mb-sun" size={prefs.size === "mini" ? 16 : 22} weight="duotone" aria-hidden />
          <div className="mb-hello-txt">
            <b className="mb-name" title={dateHere(now)}>
              {hello}
            </b>
            <Focus value={prefs.focus} onSave={(focus) => update({ focus })} compact={prefs.size === "mini"} />
          </div>
        </div>
        <div className="mb-tiles">
          {prefs.tiles.map((t) => (
            <Tile key={t} id={t} data={data} prefs={prefs} now={now} remDue={remDue} onSetGoal={() => openCustomise(true)} />
          ))}
          {prefs.tiles.length === 0 && (
            <button type="button" className="mb-empty" onClick={() => openCustomise()}>
              Your bar is empty. Add some tiles
            </button>
          )}
        </div>
        <button type="button" className="mb-custom" onClick={() => openCustomise()} title="Make this bar yours" aria-haspopup="dialog">
          <SlidersHorizontalIcon size={17} weight="bold" aria-hidden />
          <span>Make it yours</span>
        </button>
      </header>
      {open && <Customise prefs={prefs} role={role} data={data} saving={saving} focusGoal={goalFocus} onChange={update} onClose={() => setOpen(false)} />}
    </>
  );
}

/* ------------------------------------------------------------------ focus line */

function Focus({ value, onSave, compact }: { value: string; onSave: (v: string) => void; compact: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  if (editing)
    return (
      <form
        className="mb-focus-edit"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(text.trim());
          setEditing(false);
        }}
      >
        <input
          className="mb-focus-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            onSave(text.trim());
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setText(value);
              setEditing(false);
            }
          }}
          maxLength={140}
          placeholder="Today I'm going to…"
          aria-label="Today's focus"
          autoFocus
        />
      </form>
    );
  return (
    <button
      type="button"
      className={`mb-focus${value ? "" : " empty"}`}
      onClick={() => {
        setText(value);
        setEditing(true);
      }}
      title="Click to change today's focus"
    >
      {value ? (
        <>
          <span className="mb-focus-tag">{compact ? "" : "Focus"}</span>
          {value}
        </>
      ) : (
        <>
          <PencilSimpleIcon size={12} aria-hidden /> What&apos;s your focus today?
        </>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ tiles */

function Ring({ pct }: { pct: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <svg className="mb-ring" width="38" height="38" viewBox="0 0 38 38" aria-hidden>
      <circle cx="19" cy="19" r={r} className="track" />
      <circle cx="19" cy="19" r={r} className="fill" strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`} transform="rotate(-90 19 19)" />
      {pct >= 100 && <path d="M13 19.5l4 4 8-9" className="tick" />}
    </svg>
  );
}

function TileShell({ id, href, onClick, children, tone }: { id: TileId; href?: string; onClick?: () => void; children: React.ReactNode; tone?: "good" | "bad" | "" }) {
  const I = TILE_ICON[id];
  const inner = (
    <>
      <span className="mb-l">
        <I size={13} weight="bold" aria-hidden />
        {TILES[id].name}
      </span>
      {children}
    </>
  );
  const cls = `mb-tile${tone ? ` ${tone}` : ""}`;
  if (href)
    return (
      <Link href={href} className={cls} title={TILES[id].what}>
        {inner}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick} title={TILES[id].what}>
        {inner}
      </button>
    );
  return (
    <div className={cls} title={TILES[id].what}>
      {inner}
    </div>
  );
}

function Tile({ id, data, prefs, now, remDue, onSetGoal }: { id: TileId; data: BarData; prefs: BarPrefs; now: Date; remDue: number; onSetGoal: () => void }) {
  const { team, mine, quarter } = data;
  switch (id) {
    case "myGoal": {
      if (!prefs.myGoal)
        return (
          <TileShell id={id} onClick={onSetGoal}>
            <span className="mb-v mb-cta">Set my goal</span>
            <span className="mb-s">PKR {short(mine.signed)} signed so far</span>
          </TileShell>
        );
      const pct = Math.round((mine.signed / prefs.myGoal) * 100);
      return (
        <TileShell id={id} onClick={onSetGoal} tone={pct >= 100 ? "good" : ""}>
          <span className="mb-row">
            <Ring pct={pct} />
            <span className="mb-col">
              <span className="mb-v">{pct}%</span>
              <span className="mb-s">
                {short(mine.signed)} of {short(prefs.myGoal)}
              </span>
            </span>
          </span>
        </TileShell>
      );
    }
    case "todo": {
      const n = mine.dueToday + mine.late;
      return (
        <TileShell id={id} href="/today" tone={mine.late ? "bad" : n === 0 ? "good" : ""}>
          <span className="mb-v">{n}</span>
          <span className="mb-s">{mine.late ? `${mine.late} late, chase first` : n ? "all on time" : "nothing due. Nice."}</span>
        </TileShell>
      );
    }
    case "myDeals":
      return (
        <TileShell id={id} href="/pipeline">
          <span className="mb-v">{mine.openCount}</span>
          <span className="mb-s">PKR {short(mine.openPkr)} in play</span>
        </TileShell>
      );
    case "teamGoal": {
      const pct = team.target ? Math.min(100, Math.round((team.scored / team.target) * 100)) : 0;
      const expected = Math.round(((quarter.week - 1) / quarter.weeks) * 100);
      return (
        <TileShell id={id} tone={pct >= expected ? "good" : ""}>
          <span className="mb-v">
            {pct}%<small> of {short(team.target)}</small>
          </span>
          <span className="mb-bar" role="img" aria-label={`${pct}% signed; about ${expected}% expected by now`}>
            <i style={{ width: `${pct}%` }} />
            <em style={{ left: `${expected}%` }} />
          </span>
        </TileShell>
      );
    }
    case "pace": {
      const behind = team.requiredRate - team.runRate;
      const ok = behind <= 0 || team.needed === 0;
      return (
        <TileShell id={id} tone={ok ? "good" : "bad"}>
          <span className="mb-v">
            {short(team.runRate)}
            <small>/wk</small>
          </span>
          <span className="mb-s">{ok ? "on track" : `need ${short(team.requiredRate)}/wk`}</span>
        </TileShell>
      );
    }
    case "reminders":
      return (
        <TileShell id={id} onClick={() => window.dispatchEvent(new Event("notes:open"))} tone={remDue ? "bad" : ""}>
          <span className="mb-v">{remDue}</span>
          <span className="mb-s">{remDue ? "due now. Tap to see" : "none due"}</span>
        </TileShell>
      );
    case "leads":
      return (
        <TileShell id={id} href="/leads" tone={data.newLeads ? "bad" : "good"}>
          <span className="mb-v">{data.newLeads}</span>
          <span className="mb-s">{data.newLeads ? "waiting for a reply" : "all answered"}</span>
        </TileShell>
      );
    case "handovers":
      return (
        <TileShell id={id} href="/pipeline" tone={data.pendingHandovers ? "bad" : ""}>
          <span className="mb-v">{data.pendingHandovers}</span>
          <span className="mb-s">{data.pendingHandovers ? "waiting for Delivery" : "none waiting"}</span>
        </TileShell>
      );
    case "weeks":
      return (
        <TileShell id={id}>
          <span className="mb-v">
            {quarter.weeksLeft}
            <small> of {quarter.weeks}</small>
          </span>
          <span className="mb-weeks" aria-hidden>
            {Array.from({ length: quarter.weeks }, (_, i) => (
              <i key={i} className={i + 1 < quarter.week ? "d" : i + 1 === quarter.week ? "now" : ""} />
            ))}
          </span>
        </TileShell>
      );
    case "clock": {
      const city = CITIES[prefs.city];
      return (
        <TileShell id={id}>
          <span className="mb-clocks">
            <span>
              <b className="mb-v">{timeIn(now, TZ)}</b>
              <small>Islamabad</small>
            </span>
            {city.tz && (
              <span>
                <b className="mb-v">{timeIn(now, city.tz)}</b>
                <small>{city.name}</small>
              </span>
            )}
          </span>
        </TileShell>
      );
    }
  }
}

/* ------------------------------------------------------------------ customise panel */

function Seg<K extends string>({ value, options, label, onPick }: { value: K; options: Record<K, string>; label: string; onPick: (v: K) => void }) {
  const keys = Object.keys(options) as K[];
  return (
    <div className={`mb-seg${keys.length > 3 ? " four" : ""}`} role="radiogroup" aria-label={label}>
      {keys.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onPick(k)}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}

function Customise({
  prefs,
  role,
  data,
  saving,
  focusGoal,
  onChange,
  onClose,
}: {
  prefs: BarPrefs;
  role: string;
  data: BarData;
  saving: boolean;
  focusGoal: boolean;
  onChange: (p: Partial<BarPrefs>) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const goalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [goalText, setGoalText] = useState(prefs.myGoal ? String(prefs.myGoal) : "");
  useEffect(() => {
    ref.current?.showModal();
    if (focusGoal) goalRef.current?.querySelector("input")?.focus();
  }, [focusGoal]);

  const all = tilesFor(role);
  const on = prefs.tiles;
  const off = all.filter((t) => !on.includes(t));
  const move = (t: TileId, d: -1 | 1) => {
    const i = on.indexOf(t);
    const j = i + d;
    if (j < 0 || j >= on.length) return;
    const next = [...on];
    [next[i], next[j]] = [next[j], next[i]];
    onChange({ tiles: next });
  };

  return (
    <dialog ref={ref} className="nd-drawer mb-drawer" aria-labelledby={titleId} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()}>
      <div className="nd-inner">
        <div className="nd-head mb-head">
          <h2 id={titleId}>
            <SlidersHorizontalIcon size={18} weight="bold" aria-hidden />
            Make it yours
          </h2>
          <span className="mb-saved" aria-live="polite">
            {saving ? "Saving…" : "Saved"}
          </span>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => ref.current?.close()}>
            <XIcon size={16} aria-hidden />
          </button>
        </div>
        <div className="nd-body mb-body">
          <p className="mb-intro">Everything changes as you pick it and follows you to any computer you sign in on. Only you see your choices.</p>

          <section className="mb-sec">
            <h3>Theme for the whole app</h3>
            <div className="lk-grid" role="radiogroup" aria-label="App theme">
              {LOOKS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={prefs.look === l} className="lk-card" data-look={l} onClick={() => onChange({ look: l })}>
                  <span className="lk-mini" aria-hidden>
                    <span className="r">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="s">
                      <i />
                      <i />
                    </span>
                    <span className="p">
                      <span>
                        <i />
                      </span>
                      <span>
                        <i />
                      </span>
                      <span className="btn-dot" />
                    </span>
                  </span>
                  <b>{LOOK_INFO[l].name}</b>
                  <small>{LOOK_INFO[l].feel}</small>
                  {prefs.look === l && <CheckIcon className="mb-check" size={14} weight="bold" aria-hidden />}
                </button>
              ))}
            </div>
            <div className="lk-row">
              <span>Accent colour</span>
              <div className="lk-accents" role="radiogroup" aria-label="Accent colour">
                {(Object.keys(ACCENTS) as Accent[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={prefs.accent === a}
                    aria-label={a === "theme" ? "The theme's own accent" : a}
                    title={a === "theme" ? "The theme's own accent" : a[0].toUpperCase() + a.slice(1)}
                    className={`lk-acc${a === "theme" ? " theme" : ""}`}
                    data-look={a === "theme" ? prefs.look : undefined}
                    style={a === "theme" ? undefined : { background: ACCENTS[a] }}
                    onClick={() => onChange({ accent: a })}
                  >
                    {prefs.accent === a && <CheckIcon size={13} weight="bold" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
            <div className="lk-row">
              <span>Text size</span>
              <Seg value={prefs.text} options={TEXT_SIZES} label="Text size" onPick={(text) => onChange({ text })} />
            </div>
            <div className="lk-row">
              <span>Corners</span>
              <Seg value={prefs.corners} options={CORNERS} label="Corners" onPick={(corners) => onChange({ corners })} />
            </div>
            <div className="lk-row">
              <span>Behind the pages</span>
              <Seg value={prefs.pattern} options={PATTERNS} label="Background pattern" onPick={(pattern) => onChange({ pattern })} />
            </div>
            <label className="check lk-calm">
              <input type="checkbox" checked={prefs.calm} onChange={(e) => onChange({ calm: e.target.checked })} />
              Keep things still (no animations)
            </label>
          </section>

          <section className="mb-sec">
            <h3>You</h3>
            <div className="mb-grid">
              <label className="field">
                <span>Call me</span>
                <input className="input" value={prefs.name} maxLength={40} placeholder={data.firstName} onChange={(e) => onChange({ name: e.target.value })} />
              </label>
              <label className="field">
                <span>Greeting</span>
                <select className="select" value={prefs.greeting} onChange={(e) => onChange({ greeting: e.target.value as Greeting })}>
                  {(Object.keys(GREETINGS) as Greeting[]).map((g) => (
                    <option key={g} value={g}>
                      {GREETINGS[g]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field full">
                <span>Today&apos;s focus</span>
                <input className="input" value={prefs.focus} maxLength={140} placeholder="Close the NBP renewal before Friday" onChange={(e) => onChange({ focus: e.target.value })} />
              </label>
            </div>
          </section>

          <section className="mb-sec">
            <h3>Top bar</h3>
            <div className="mb-themes" role="radiogroup" aria-label="Colours">
              {THEMES.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={prefs.theme === t} className={`mb-theme t-${t}`} onClick={() => onChange({ theme: t })}>
                  <span className="mb-swatch" aria-hidden>
                    <i />
                    <i />
                    <i />
                  </span>
                  <b>{THEME_INFO[t].name}</b>
                  <small>{THEME_INFO[t].feel}</small>
                  {prefs.theme === t && <CheckIcon className="mb-check" size={14} weight="bold" aria-hidden />}
                </button>
              ))}
            </div>
            <div className="mb-seg" role="radiogroup" aria-label="Size">
              {(
                [
                  ["comfy", "Roomy"],
                  ["compact", "Compact"],
                  ["mini", "One slim line"],
                ] as const
              ).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={prefs.size === v} onClick={() => onChange({ size: v })}>
                  {l}
                </button>
              ))}
            </div>
          </section>

          <section className="mb-sec">
            <h3>
              Tiles <span>{on.length} showing · use the arrows to reorder</span>
            </h3>
            <ul className="mb-list">
              {on.map((t, i) => {
                const I = TILE_ICON[t];
                return (
                  <li key={t} className="on">
                    <button type="button" className="mb-toggle on" aria-pressed="true" aria-label={`Hide ${TILES[t].name}`} onClick={() => onChange({ tiles: on.filter((x) => x !== t) })}>
                      <CheckIcon size={12} weight="bold" aria-hidden />
                    </button>
                    <I size={18} weight="duotone" aria-hidden />
                    <div>
                      <b>{TILES[t].name}</b>
                      <small>{TILES[t].what}</small>
                    </div>
                    <span className="mb-arrows">
                      <button type="button" className="icon-btn" disabled={i === 0} aria-label={`Move ${TILES[t].name} left`} onClick={() => move(t, -1)}>
                        <CaretUpIcon size={14} aria-hidden />
                      </button>
                      <button type="button" className="icon-btn" disabled={i === on.length - 1} aria-label={`Move ${TILES[t].name} right`} onClick={() => move(t, 1)}>
                        <CaretDownIcon size={14} aria-hidden />
                      </button>
                    </span>
                  </li>
                );
              })}
              {off.map((t) => {
                const I = TILE_ICON[t];
                return (
                  <li key={t}>
                    <button type="button" className="mb-toggle" aria-pressed="false" aria-label={`Show ${TILES[t].name}`} onClick={() => onChange({ tiles: [...on, t] })} />
                    <I size={18} weight="duotone" aria-hidden />
                    <div>
                      <b>{TILES[t].name}</b>
                      <small>{TILES[t].what}</small>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="mb-sec">
            <h3>Your numbers</h3>
            <div className="mb-grid">
              <div className="field" ref={goalRef}>
                <span>My goal this quarter (PKR)</span>
                <NumberInput
                  value={goalText}
                  unit="PKR"
                  placeholder="e.g. 10M or 10,000,000"
                  onValueChange={(t) => {
                    setGoalText(t);
                    const n = t.trim() ? parseAmount(t) : null;
                    if (t.trim() === "") onChange({ myGoal: null });
                    else if (n !== null && n >= 0) onChange({ myGoal: n });
                  }}
                />
                <small className="mb-hint">Just for you. The team goal is set separately.</small>
              </div>
              <label className="field">
                <span>Second clock</span>
                <select className="select" value={prefs.city} onChange={(e) => onChange({ city: e.target.value as City })}>
                  {(Object.keys(CITIES) as City[]).map((c) => (
                    <option key={c} value={c}>
                      {CITIES[c].name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        </div>
        <div className="mb-foot">
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              const d = defaultPrefs(role);
              setGoalText("");
              onChange(d);
            }}
          >
            <ArrowCounterClockwiseIcon size={14} aria-hidden />
            Start over
          </button>
          <button type="button" className="btn dark" onClick={() => ref.current?.close()}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
