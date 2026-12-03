"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Lock, Minus, Plus, Trash2 } from "lucide-react";
import {
  addAssignmentAction,
  addFindingAction,
  addSocItemAction,
  changeStateAction,
  confirmWeekAction,
  removeAssignmentAction,
  saveDeliveredAction,
  saveGoAction,
  saveRetestAction,
  saveScopeAction,
  saveServiceDatesAction,
  setFindingStatusAction,
  toggleSocItemAction,
  type EngFormState,
} from "@/lib/actions/engagements";

type Action = (s: EngFormState, f: FormData) => Promise<EngFormState>;

/**
 * Submits without React's automatic form reset, so a rejected form keeps what was typed.
 * `resetOnOk` clears the form after a successful add.
 */
function useForm(action: Action, resetOnOk = false) {
  const [state, run, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => run(fd));
  };
  useEffect(() => {
    if (resetOnOk && state?.ok) ref.current?.reset();
  }, [state, resetOnOk]);
  return { state, onSubmit, pending, ref };
}

export function FormMsg({ state }: { state: EngFormState }) {
  if (!state) return null;
  return (
    <>
      {state.error && (
        <div className="msg error" role="alert">
          <AlertCircle aria-hidden />
          <div>
            <b>{state.error}</b>
            {state.missing && state.missing.length > 0 && (
              <ul className="missing">
                {state.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {state.ok && (
        <p className="msg ok" role="status">
          <CheckCircle2 aria-hidden />
          {state.ok}
        </p>
      )}
      {state.warn && (
        <p className="msg warn" role="status">
          <AlertTriangle aria-hidden />
          {state.warn}
        </p>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------------
   Lifecycle state control with live gate preview + admin override
   --------------------------------------------------------------------------- */

export function StateControl({
  id,
  current,
  states,
  blocked,
  isAdmin,
  stepUpFresh,
  here,
}: {
  id: string;
  current: string;
  states: string[];
  blocked: Record<string, string[]>;
  isAdmin: boolean;
  stepUpFresh: boolean;
  here: string;
}) {
  const { state, onSubmit, pending } = useForm(changeStateAction);
  const nextIdx = Math.min(states.indexOf(current) + 1, states.length - 1);
  const [to, setTo] = useState(states[nextIdx] ?? current);
  // After a move lands, point the picker at the next state again.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setTo(states[nextIdx] ?? current);
  }
  const missing = blocked[to] ?? [];
  const isBlocked = to !== current && missing.length > 0;
  const stepUpHref = `/step-up?next=${encodeURIComponent(here)}&why=${encodeURIComponent("Overriding a gate")}`;

  return (
    <form onSubmit={onSubmit} className="state-ctl" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="state-row">
        <label className="field state-field">
          <span>Move to</span>
          <select className="select" name="to" value={to} onChange={(e) => setTo(e.target.value)} disabled={pending}>
            {states.map((s, i) => (
              <option key={s} value={s}>
                {i + 1}. {s}
                {s === current ? " (current)" : blocked[s]?.length ? ` (gated: ${blocked[s].length} missing)` : ""}
              </option>
            ))}
          </select>
        </label>
        <button className="btn dark" disabled={pending || to === current || isBlocked} aria-busy={pending}>
          {pending ? "Moving…" : isBlocked ? (
            <>
              <Lock aria-hidden /> Gated
            </>
          ) : (
            `Move to ${to}`
          )}
        </button>
      </div>

      {isBlocked && (
        <div className="msg error gate-block" role="status">
          <AlertCircle aria-hidden />
          <div>
            <b>
              {to} is gated. {missing.length} item{missing.length === 1 ? "" : "s"} missing:
            </b>
            <ul className="missing">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {isBlocked && isAdmin && (
        <div className="override">
          <b className="label">Admin override</b>
          {stepUpFresh ? (
            <>
              <label className="field">
                <span>Reason (kept on the record and shown on the Leak report)</span>
                <textarea className="textarea" name="reason" minLength={10} maxLength={500} required placeholder="Why is it safe to skip the gate this time?" />
              </label>
              <input type="hidden" name="override" value="1" />
              <button className="btn danger" disabled={pending} aria-busy={pending} formNoValidate>
                Override gate and move to {to}
              </button>
            </>
          ) : (
            <p className="small">
              Overriding a gate needs a fresh authenticator code.{" "}
              <Link className="btn sm danger" href={stepUpHref}>
                Confirm it&apos;s you
              </Link>
            </p>
          )}
        </div>
      )}
      {/* While the preview already lists what's missing, only repeat server errors about the override itself. */}
      <FormMsg state={state?.blocked && isBlocked ? (state.error?.startsWith("Can't move") ? undefined : { error: state.error }) : state} />
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Go / No-Go fields
   --------------------------------------------------------------------------- */

export function GoForm({
  id,
  values,
  contacts,
}: {
  id: string;
  values: { authSigner: string; authDate: string; sourceIps: string; whitelistConfirmed: boolean; credsInVault: string; emergencyContactId: string };
  contacts: { id: string; name: string; title: string; phone: string }[];
}) {
  const { state, onSubmit, pending } = useForm(saveGoAction);
  return (
    <form onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label className="field">
          <span>Authorisation signer</span>
          <input className="input" name="authSigner" defaultValue={values.authSigner} maxLength={120} autoComplete="off" />
        </label>
        <label className="field">
          <span>Authorisation date</span>
          <input className="input" type="date" name="authDate" defaultValue={values.authDate} />
        </label>
        <label className="field full">
          <span>Our source IPs</span>
          <input className="input" name="sourceIps" defaultValue={values.sourceIps} maxLength={400} placeholder="198.51.100.24, 203.0.113.0/28" autoComplete="off" spellCheck={false} />
        </label>
        <label className="check full">
          <input type="checkbox" name="whitelistConfirmed" defaultChecked={values.whitelistConfirmed} />
          Client confirmed the whitelist in writing
        </label>
        <label className="field full">
          <span>Test credentials held in vault (reference only)</span>
          <input
            className="input"
            name="credsInVault"
            defaultValue={values.credsInVault}
            maxLength={80}
            placeholder="Bitwarden › MCB-INT collection"
            autoComplete="off"
            spellCheck={false}
          />
          <small className="mute">Where the credentials live. Never the credentials themselves.</small>
        </label>
        <label className="field full">
          <span>Emergency stop contact</span>
          <select className="select" name="emergencyContactId" defaultValue={values.emergencyContactId}>
            <option value="">Choose from the account&apos;s contacts…</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.title ? `, ${c.title}` : ""} {c.phone ? `· ${c.phone}` : "· no phone on file"}
              </option>
            ))}
          </select>
          {contacts.length === 0 && <small className="mute">This account has no contacts yet. Add one on the account page first.</small>}
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save launch checks"}
        </button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Scope sheet editor
   --------------------------------------------------------------------------- */

type Asset = { type: string; label: string; count: number; inScope: boolean };

export function ScopeEditor({
  id,
  values,
  assetTypes,
  approaches,
}: {
  id: string;
  values: { environment: string; approach: string; methodology: string; assets: Asset[] };
  assetTypes: readonly string[];
  approaches: readonly string[];
}) {
  const { state, onSubmit, pending } = useForm(saveScopeAction);
  const seq = useRef(values.assets.length);
  const [rows, setRows] = useState(() => values.assets.map((a, i) => ({ ...a, key: i })));
  const add = () => setRows((r) => [...r, { key: seq.current++, type: assetTypes[0], label: "", count: 1, inScope: true }]);
  const remove = (key: number) => setRows((r) => r.filter((x) => x.key !== key));
  const inCount = rows.filter((r) => r.inScope).reduce((s, r) => s + (Number(r.count) || 0), 0);

  return (
    <form onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid form-pad scope-meta">
        <label className="field">
          <span>Environment</span>
          <input className="input" name="environment" defaultValue={values.environment} maxLength={80} placeholder="Production, UAT…" />
        </label>
        <label className="field">
          <span>Approach</span>
          <select className="select" name="approach" defaultValue={values.approach}>
            <option value="">Not set</option>
            {approaches.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label className="field full">
          <span>Methodology</span>
          <input className="input" name="methodology" defaultValue={values.methodology} maxLength={200} placeholder="OWASP WSTG + PTES" />
        </label>
      </div>
      <div className="table-wrap flush">
        <table className="tbl scope-tbl">
          <thead>
            <tr>
              <th style={{ width: 150 }}>Asset type</th>
              <th>Label</th>
              <th className="r" style={{ width: 96 }}>
                Count
              </th>
              <th style={{ width: 140 }}>Scope</th>
              <th style={{ width: 44 }}>
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className={r.inScope ? "" : "is-out"}>
                <td>
                  <select
                    className="select sm"
                    name="assetType"
                    aria-label={`Asset ${i + 1} type`}
                    value={r.type}
                    onChange={(e) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, type: e.target.value } : x)))}
                  >
                    {assetTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    className="input sm"
                    name="assetLabel"
                    aria-label={`Asset ${i + 1} label`}
                    value={r.label}
                    maxLength={160}
                    placeholder="Customer portal, /24 range, corp.example…"
                    onChange={(e) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, label: e.target.value } : x)))}
                  />
                </td>
                <td className="r">
                  <input
                    className="input sm num r"
                    name="assetCount"
                    aria-label={`Asset ${i + 1} count`}
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    inputMode="numeric"
                    value={r.count}
                    onChange={(e) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, count: Number(e.target.value) } : x)))}
                  />
                </td>
                <td>
                  <select
                    className="select sm"
                    name="assetIn"
                    aria-label={`Asset ${i + 1} in or out of scope`}
                    value={r.inScope ? "in" : "out"}
                    onChange={(e) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, inScope: e.target.value === "in" } : x)))}
                  >
                    <option value="in">In scope</option>
                    <option value="out">Out of scope</option>
                  </select>
                </td>
                <td>
                  <button type="button" className="icon-btn ghost-del" onClick={() => remove(r.key)} aria-label={`Remove asset ${i + 1}`}>
                    <Trash2 aria-hidden size={15} strokeWidth={1.75} />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5}>
                  <div className="empty">
                    <b>No assets on the scope sheet</b>
                    Add each URL, range, app or domain, and mark what&apos;s out of scope so nobody tests it by mistake.
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="form-pad stack">
        <FormMsg state={state} />
        <div className="row">
          <button type="button" className="btn sm" onClick={add} disabled={rows.length >= 200}>
            <Plus aria-hidden /> Add asset row
          </button>
          <span className="small mute">
            {rows.length}/200 rows · <b className="num">{inCount.toLocaleString("en-GB")}</b> in-scope items
          </span>
          <button className="btn dark push" disabled={pending} aria-busy={pending}>
            {pending ? "Saving…" : "Save scope sheet"}
          </button>
        </div>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Findings
   --------------------------------------------------------------------------- */

export function AddFindingForm({ id, today, suggestCode }: { id: string; today: string; suggestCode: string }) {
  const { state, onSubmit, pending, ref } = useForm(addFindingAction, true);
  return (
    <form ref={ref} onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="finding-grid">
        <label className="field">
          <span>Code</span>
          <input className="input" name="code" defaultValue={suggestCode} maxLength={20} required autoComplete="off" spellCheck={false} />
        </label>
        <label className="field grow">
          <span>One-line title</span>
          <input className="input" name="title" maxLength={140} required placeholder="IDOR on transaction receipts" />
        </label>
        <label className="field">
          <span>Severity</span>
          <select className="select" name="severity" defaultValue="high">
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="field">
          <span>Reported</span>
          <input className="input" type="date" name="reportedAt" defaultValue={today} max={today} required />
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          {pending ? "Adding…" : "Add finding"}
        </button>
        <span className="small mute">Title only. Evidence and write-up stay in the reporting tool.</span>
      </div>
    </form>
  );
}

const STATUS_LABEL = { open: "Open", fixed: "Fixed", risk_accepted: "Risk accepted", retest_failed: "Retest failed" } as const;

export function FindingStatus({ id, findingId, status, code }: { id: string; findingId: string; status: keyof typeof STATUS_LABEL; code: string }) {
  const { state, onSubmit, pending, ref } = useForm(setFindingStatusAction);
  // A rejected change snaps the select back to the saved status.
  useEffect(() => {
    if (state?.error) ref.current?.reset();
  }, [state, ref]);
  return (
    <form ref={ref} onSubmit={onSubmit} className="fstatus">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="findingId" value={findingId} />
      <select
        className={`select sm st-${status}`}
        name="status"
        defaultValue={status}
        aria-label={`Status of ${code}`}
        aria-busy={pending}
        disabled={pending}
        onChange={() => ref.current?.requestSubmit()}
      >
        {Object.entries(STATUS_LABEL).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      {state?.error && (
        <span className="small err" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Retest + Delivered gate
   --------------------------------------------------------------------------- */

export function RetestForm({ id, included, days }: { id: string; included: number; days: number }) {
  const { state, onSubmit, pending } = useForm(saveRetestAction);
  return (
    <form onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label className="field">
          <span>Retests included</span>
          <input className="input num" type="number" name="retestsIncluded" min={0} max={10} defaultValue={included} inputMode="numeric" />
        </label>
        <label className="field">
          <span>Window (days after delivery)</span>
          <input className="input num" type="number" name="retestWindowDays" min={0} max={365} defaultValue={days} inputMode="numeric" />
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn sm dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save entitlement"}
        </button>
      </div>
    </form>
  );
}

export function DeliveredForm({
  id,
  values,
}: {
  id: string;
  values: { qaReviewer: string; signoffDate: string; passwordSeparate: boolean; reportRef: string };
}) {
  const { state, onSubmit, pending } = useForm(saveDeliveredAction);
  return (
    <form onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label className="field">
          <span>QA reviewer</span>
          <input className="input" name="qaReviewer" defaultValue={values.qaReviewer} maxLength={120} autoComplete="off" />
        </label>
        <label className="field">
          <span>Sign-off date</span>
          <input className="input" type="date" name="signoffDate" defaultValue={values.signoffDate} />
        </label>
        <label className="field full">
          <span>Report reference (reporting tool link or ID)</span>
          <input className="input" name="reportRef" defaultValue={values.reportRef} maxLength={300} placeholder="Reporting tool › MCB-2026-INT" autoComplete="off" spellCheck={false} />
        </label>
        <label className="check full">
          <input type="checkbox" name="passwordSeparate" defaultChecked={values.passwordSeparate} />
          Report password sent to the client by a separate channel
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn sm dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save Delivered gate"}
        </button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   SOC onboarding + service dates
   --------------------------------------------------------------------------- */

export function SocItem({ id, index, item, done }: { id: string; index: number; item: string; done: boolean }) {
  const { state, onSubmit, pending } = useForm(toggleSocItemAction);
  return (
    <li className={done ? "done" : ""}>
      <form onSubmit={onSubmit} className="soc-item">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="index" value={index} />
        <button className="soc-toggle" aria-pressed={done} aria-busy={pending} disabled={pending} title={done ? "Mark as not done" : "Mark as done"}>
          <span className="mark" aria-hidden>
            {done ? <CheckCircle2 size={14} strokeWidth={2} /> : null}
          </span>
          <span className="soc-text">{item}</span>
          <span className="small mute">{done ? "Done" : "To do"}</span>
        </button>
      </form>
      {state?.error && (
        <span className="small err" role="alert">
          {state.error}
        </span>
      )}
    </li>
  );
}

export function AddSocItem({ id }: { id: string }) {
  const { state, onSubmit, pending, ref } = useForm(addSocItemAction, true);
  return (
    <form ref={ref} onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="row">
        <input className="input grow" name="item" maxLength={120} placeholder="Add an onboarding item, e.g. EDR telemetry" aria-label="New checklist item" required />
        <button className="btn sm" disabled={pending} aria-busy={pending}>
          <Plus aria-hidden /> Add item
        </button>
      </div>
      <FormMsg state={state?.ok ? undefined : state} />
    </form>
  );
}

export function ServiceDatesForm({ id, goLive, contractEnd, showGoLive }: { id: string; goLive: string; contractEnd: string; showGoLive: boolean }) {
  const { state, onSubmit, pending } = useForm(saveServiceDatesAction);
  return (
    <form onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        {showGoLive && (
          <label className="field">
            <span>Go-live</span>
            <input className="input" type="date" name="goLive" defaultValue={goLive} />
          </label>
        )}
        <label className="field">
          <span>Contract end</span>
          <input className="input" type="date" name="contractEnd" defaultValue={contractEnd} />
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn sm dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save dates"}
        </button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Team
   --------------------------------------------------------------------------- */

export function AddAssignmentForm({
  id,
  people,
  defaults,
}: {
  id: string;
  people: { id: string; name: string; title: string }[];
  defaults: { start: string; end: string };
}) {
  const { state, onSubmit, pending, ref } = useForm(addAssignmentAction, true);
  return (
    <form ref={ref} onSubmit={onSubmit} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <label className="field">
        <span>Consultant</span>
        <select className="select" name="userId" required defaultValue="">
          <option value="" disabled>
            Choose…
          </option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.title ? ` · ${p.title}` : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="form-grid tight">
        <label className="field">
          <span>Role</span>
          <select className="select" name="role" defaultValue="support">
            <option value="lead">Lead</option>
            <option value="support">Support</option>
            <option value="analyst">Analyst</option>
          </select>
        </label>
        <label className="field">
          <span>Days / week</span>
          <select className="select" name="daysPerWeek" defaultValue="5">
            {Array.from({ length: 10 }, (_, i) => (i + 1) / 2).map((d) => (
              <option key={d} value={d}>
                {d.toFixed(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Start</span>
          <input className="input" type="date" name="startDate" defaultValue={defaults.start} required />
        </label>
        <label className="field">
          <span>End</span>
          <input className="input" type="date" name="endDate" defaultValue={defaults.end} required />
        </label>
      </div>
      <FormMsg state={state} />
      <button className="btn sm dark" disabled={pending} aria-busy={pending}>
        {pending ? "Booking…" : "Book consultant"}
      </button>
    </form>
  );
}

export function RemoveAssignment({ id, assignmentId, name }: { id: string; assignmentId: string; name: string }) {
  const { state, onSubmit, pending } = useForm(removeAssignmentAction);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <button className="icon-btn ghost-del" aria-label={`Remove ${name}'s booking`} title="Remove booking" disabled={pending} aria-busy={pending}>
        <Trash2 aria-hidden size={15} strokeWidth={1.75} />
      </button>
      {state?.error && (
        <span className="small err" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Weekly actuals (Friday confirm)
   --------------------------------------------------------------------------- */

export function ActualsForm({ id, week, rows }: { id: string; week: number; rows: { assignmentId: string; name: string; booked: number }[] }) {
  const { state, onSubmit, pending } = useForm(confirmWeekAction);
  const [edits, setEdits] = useState<Record<string, number>>({});
  // Rows can change under the form after a revalidation; anything not edited falls back to the booking.
  const val = (r: { assignmentId: string; booked: number }) => edits[r.assignmentId] ?? r.booked;
  const step = (r: { assignmentId: string; booked: number }, d: number) =>
    setEdits((v) => ({ ...v, [r.assignmentId]: Math.min(7, Math.max(0, (v[r.assignmentId] ?? r.booked) + d)) }));
  const total = rows.reduce((s, r) => s + val(r), 0);
  return (
    <form onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={id} />
      <ul>
        {rows.map((r) => (
          <li key={r.assignmentId} className="panel-row">
            <input type="hidden" name="assignmentId" value={r.assignmentId} />
            <input type="hidden" name={`days_${r.assignmentId}`} value={val(r)} />
            <div className="grow">
              <b>{r.name}</b>
              <small>Booked {r.booked.toFixed(1)}d</small>
            </div>
            <div className="stepper" role="group" aria-label={`${r.name}'s days this week`}>
              <button type="button" onClick={() => step(r, -0.5)} disabled={val(r) <= 0} aria-label={`Half a day less for ${r.name}`}>
                <Minus aria-hidden size={14} strokeWidth={2} />
              </button>
              <output className={`num${val(r) !== r.booked ? " changed" : ""}`} aria-live="polite">
                {val(r).toFixed(1)}
              </output>
              <button type="button" onClick={() => step(r, 0.5)} disabled={val(r) >= 7} aria-label={`Half a day more for ${r.name}`}>
                <Plus aria-hidden size={14} strokeWidth={2} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="form-pad stack">
        <FormMsg state={state} />
        <div className="row">
          <button className="btn sm dark" disabled={pending} aria-busy={pending}>
            {pending ? "Confirming…" : `Confirm W${week}`}
          </button>
          <span className="small mute push">
            Team total <b className="num">{total.toFixed(1)}d</b>
          </span>
        </div>
      </div>
    </form>
  );
}
