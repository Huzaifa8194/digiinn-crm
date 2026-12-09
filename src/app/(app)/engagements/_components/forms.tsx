"use client";

import Link from "next/link";
import { useActionState, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CheckCircle,
  CheckSquare,
  Cloud,
  DeviceMobile,
  Globe,
  HardDrives,
  Lock,
  Minus,
  Package,
  Plugs,
  Plus,
  Prohibit,
  ShieldWarning,
  Square,
  Trash,
  TreeStructure,
  UsersThree,
  Warning,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import { ConfirmSubmit, NextHint, SubmitButton, notify, useFeedback } from "@/components/feedback";
import { Term } from "@/components/help";
import { restoreForm } from "@/components/keep-form";
import { NumberInput } from "@/components/number-input";
import { parseAmount } from "@/lib/numbers";
import {
  addAssignmentAction,
  addFindingAction,
  addSocItemAction,
  changeStateAction,
  confirmWeekAction,
  deleteFindingAction,
  editFindingAction,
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

const restore = restoreForm;

/**
 * One server action per form, with a toast for every result.
 * keep: "always" for edit forms (show what was saved), "error" for add forms (clear after a
 * successful add), "never" when the saved value should win.
 */
function useForm(action: Action, keep: "always" | "error" | "never" = "always") {
  const sent = useRef<FormData | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(async (prev: EngFormState, fd: FormData) => {
    sent.current = fd;
    return action(prev, fd);
  }, undefined);
  useFeedback(state);
  useLayoutEffect(() => {
    if (!state || keep === "never" || !ref.current || !sent.current) return;
    if (keep === "always" || state.error) restore(ref.current, sent.current);
  }, [state, keep]);
  useEffect(() => {
    if (state?.warn) notify.warning(state.warn);
  }, [state]);
  return { state, formAction, pending, ref };
}

/** The inline answer under a form (also read out by screen readers). */
export function FormMsg({ state }: { state: EngFormState }) {
  if (!state) return null;
  return (
    <>
      {state.error && (
        <div className="msg error" role="alert">
          <WarningCircle weight="duotone" aria-hidden />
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
          <CheckCircle weight="duotone" aria-hidden />
          <span>
            {state.ok}
            {state.next && <span className="msg-next"> {state.next}</span>}
          </span>
        </p>
      )}
      {state.warn && (
        <p className="msg warn" role="status">
          <Warning weight="duotone" aria-hidden />
          {state.warn}
        </p>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------------
   Moving the project along its journey (with the safety locks)
   --------------------------------------------------------------------------- */

export type StepOption = { state: string; label: string; what: string };

export function StateControl({
  id,
  current,
  steps,
  blocked,
  isAdmin,
  stepUpFresh,
  here,
  stopName,
  retestDays,
}: {
  id: string;
  current: string;
  steps: StepOption[];
  blocked: Record<string, string[]>;
  isAdmin: boolean;
  stepUpFresh: boolean;
  here: string;
  stopName: string | null;
  retestDays: number;
}) {
  const { state, formAction, ref } = useForm(changeStateAction, "error");
  const order = steps.map((s) => s.state);
  const curIdx = order.indexOf(current);
  const nextState = order[Math.min(curIdx + 1, order.length - 1)] ?? current;
  const [to, setTo] = useState(nextState);
  // After a move lands, point the picker at the new next step.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setTo(nextState);
  }
  const target = steps.find((s) => s.state === to) ?? steps[0];
  const toIdx = order.indexOf(to);
  const missing = blocked[to] ?? [];
  const isBlocked = to !== current && missing.length > 0;
  const backwards = toIdx < curIdx;
  const stepUpHref = `/step-up?next=${encodeURIComponent(here)}&why=${encodeURIComponent("Overriding a gate")}`;
  const label = `"${target.label}"`;

  let confirm: { title: string; body: React.ReactNode; yes: string; tone: "danger" | "normal" } | null = null;
  if (to === "Testing live") {
    confirm = {
      title: "Start testing now?",
      tone: "danger",
      yes: "Yes, start testing",
      body: (
        <>
          Everyone on this project will see a red <b>LIVE</b> bar at the top of every page, with the emergency contact&apos;s phone number,
          until you move the project on.
          <ul>
            <li>Only start if the client is expecting us now.</li>
            <li>{stopName ? `If anything breaks, call ${stopName} straight away.` : "If anything breaks, call the client's stop contact straight away."}</li>
          </ul>
          If you started by mistake, you can move it back.
        </>
      ),
    };
  } else if (to === "Delivered") {
    confirm = {
      title: "Mark the report as sent?",
      tone: "normal",
      yes: "Yes, the report is sent",
      body: (
        <>
          This records today as the day the client received the report, and starts their <b>{retestDays}-day</b> window to ask us to re-check
          their fixes. Sales will see the project as &ldquo;Report sent&rdquo;.
          <ul>
            <li>Only do this once the report and its password have actually gone out.</li>
          </ul>
        </>
      ),
    };
  } else if (backwards) {
    confirm = {
      title: `Move back to ${label}?`,
      tone: "danger",
      yes: "Yes, move it back",
      body: (
        <>
          Projects normally only move forward. Moving back is saved in this project&apos;s history with your name, and the team will see the
          earlier step again. Do this only to fix a mistake. You can move it forward again afterwards.
        </>
      ),
    };
  }

  return (
    <form ref={ref} action={formAction} className="state-ctl" noValidate>
      <input type="hidden" name="id" value={id} />
      <label className="field state-field">
        <span>Move this project to…</span>
        <select key={current} className="select" name="to" defaultValue={nextState} onChange={(e) => setTo(e.target.value)}>
          {steps.map((s, i) => (
            <option key={s.state} value={s.state}>
              {i + 1}. {s.label}
              {s.state === current ? " (where it is now)" : blocked[s.state]?.length ? " (locked until checks are done)" : ""}
            </option>
          ))}
        </select>
      </label>

      {to !== current && target.what && (
        <p className="move-explain">
          <b>{target.label}:</b> {target.what}
        </p>
      )}

      {to === current ? (
        <p className="why-disabled">That&apos;s where the project is now. Pick another step to move it.</p>
      ) : isBlocked ? (
        <>
          <div className="row">
            <button type="button" className="btn dark" disabled>
              <Lock weight="duotone" aria-hidden /> Locked
            </button>
            <span className="why-disabled">
              Can&apos;t move to {label} yet: {missing.length === 1 ? "one thing is" : `${missing.length} things are`} missing.
            </span>
          </div>
          <div className="blocked-list" role="status">
            <b>Before {label}, finish these:</b>
            <ul>
              {missing.map((m) => (
                <li key={m}>
                  <XCircle size={18} weight="duotone" aria-hidden />
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : confirm ? (
        <div>
          <ConfirmSubmit title={confirm.title} body={confirm.body} confirmLabel={confirm.yes} tone={confirm.tone} className="btn dark" pendingText="Moving…">
            Move to {label}
          </ConfirmSubmit>
          <NextHint>You&apos;ll be asked to confirm first.</NextHint>
        </div>
      ) : (
        <div>
          <SubmitButton className="btn dark" pendingText="Moving…">
            Move to {label}
          </SubmitButton>
          <NextHint>The team sees the new step straight away. It&apos;s saved in the history below.</NextHint>
        </div>
      )}

      {isBlocked && isAdmin && (
        <div className="override">
          <b className="label">
            <ShieldWarning size={15} weight="duotone" aria-hidden /> Admin only: skip the lock
          </b>
          <p className="small">Only in a real emergency. The checks exist so testing is always legal and safe.</p>
          {stepUpFresh ? (
            <>
              <label className="field">
                <span>Why is it safe to skip the lock? (required)</span>
                <textarea className="textarea" name="reason" minLength={10} maxLength={500} placeholder="e.g. Client's CISO gave written permission by email; signed letter follows tomorrow." />
              </label>
              <p className="next-hint">At least 10 characters. Everyone who opens this project will see your reason.</p>
              <input type="hidden" name="override" value="1" />
              <ConfirmSubmit
                title="Skip the safety lock?"
                tone="danger"
                confirmLabel="Yes, skip the lock and move it"
                pendingText="Moving…"
                body={
                  <>
                    You&apos;re moving this project to {label} even though these are missing:
                    <ul>
                      {missing.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                    Your name, the time and your reason are saved <b>permanently</b> in the activity record. Nobody can edit or delete it.
                  </>
                }
              >
                Skip the lock and move to {label}
              </ConfirmSubmit>
            </>
          ) : (
            <p className="small">
              To skip a lock, first <Term k="stepUp" /> with a fresh code from your authenticator app.{" "}
              <Link className="btn sm danger" href={stepUpHref}>
                Confirm it&apos;s you
              </Link>
            </p>
          )}
        </div>
      )}
      {/* The checklist above already lists what's missing; only repeat other errors. */}
      <FormMsg state={state?.blocked && isBlocked && state.error?.startsWith("Not yet") ? undefined : state} />
    </form>
  );
}

/* ---------------------------------------------------------------------------
   "Ready to test?" safety checks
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
  const { state, formAction, ref } = useForm(saveGoAction);
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <fieldset className="go-fs">
        <legend>1 · Client signed permission to test</legend>
        <div className="form-grid">
          <label className="field">
            <span>Who signed it?</span>
            <input className="input" name="authSigner" defaultValue={values.authSigner} maxLength={120} autoComplete="off" placeholder="e.g. Ayesha Khan, CISO" />
          </label>
          <label className="field">
            <span>Date they signed</span>
            <input className="input" type="date" name="authDate" defaultValue={values.authDate} />
          </label>
        </div>
      </fieldset>
      <fieldset className="go-fs">
        <legend>2 · Our computers&apos; addresses are approved</legend>
        <label className="field">
          <span>Internet addresses our testers will use (source IPs)</span>
          <input className="input" name="sourceIps" defaultValue={values.sourceIps} maxLength={400} placeholder="198.51.100.24, 203.0.113.0/28" autoComplete="off" spellCheck={false} />
        </label>
        <p className="next-hint">The client adds these to their allow-list so they know the test traffic is us.</p>
        <label className="check">
          <input type="checkbox" name="whitelistConfirmed" defaultChecked={values.whitelistConfirmed} />
          The client confirmed in writing that these addresses are approved
        </label>
      </fieldset>
      <fieldset className="go-fs">
        <legend>3 · Test logins are stored safely</legend>
        <label className="field">
          <span>Where are the test logins kept?</span>
          <input className="input" name="credsInVault" defaultValue={values.credsInVault} maxLength={80} placeholder="Bitwarden › MCB-INT collection" autoComplete="off" spellCheck={false} />
        </label>
        <p className="next-hint warn-hint">
          <Lock size={13} weight="fill" aria-hidden /> Write only <b>where</b> they&apos;re stored. Never type a username or password here.
        </p>
      </fieldset>
      <fieldset className="go-fs">
        <legend>4 · Someone to call if we must stop</legend>
        <label className="field">
          <span>Person at the client</span>
          <select className="select" name="emergencyContactId" defaultValue={values.emergencyContactId}>
            <option value="">Choose from the client&apos;s people…</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.title ? `, ${c.title}` : ""} {c.phone ? `· ${c.phone}` : "· no phone number saved"}
              </option>
            ))}
          </select>
        </label>
        {contacts.length === 0 ? (
          <p className="next-hint">This client has no people saved yet. Add one on the client&apos;s page first.</p>
        ) : (
          <p className="next-hint">They must have a phone number saved, so we can ring them at once.</p>
        )}
      </fieldset>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn dark" pendingText="Saving…">
          Save safety checks
        </SubmitButton>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   What we're testing (scope sheet)
   --------------------------------------------------------------------------- */

type Asset = { type: string; label: string; count: number; inScope: boolean };

const ASSET_ICON: Record<string, typeof Globe> = {
  URL: Globe,
  "IP range": TreeStructure,
  Hosts: HardDrives,
  "Mobile app": DeviceMobile,
  API: Plugs,
  "AD domain": UsersThree,
  "Cloud account": Cloud,
  Other: Package,
};
const ASSET_WORD: Record<string, string> = {
  URL: "Website (URL)",
  "IP range": "Block of internet addresses (IP range)",
  Hosts: "Computers or servers (hosts)",
  "Mobile app": "Mobile app",
  API: "App connection (API)",
  "AD domain": "Company logins network (AD domain)",
  "Cloud account": "Cloud account",
  Other: "Something else",
};
const APPROACH_WORD: Record<string, string> = {
  "Black box": "Black box: we start knowing nothing, like an outsider",
  "Grey box": "Grey box: we get a normal user's login",
  "White box": "White box: we get full access and documents",
};

export function AssetIcon({ type, size = 18 }: { type: string; size?: number }) {
  const Icon = ASSET_ICON[type] ?? Package;
  return <Icon size={size} weight="duotone" aria-hidden />;
}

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
  const { state, formAction, ref } = useForm(saveScopeAction);
  const [rows, setRows] = useState(() => values.assets.map((a, i) => ({ ...a, count: String(a.count), key: i })));
  const [seq, setSeq] = useState(values.assets.length);
  const add = () => {
    setRows((r) => [...r, { key: seq, type: assetTypes[0], label: "", count: "1", inScope: true }]);
    setSeq((n) => n + 1);
  };
  const remove = (key: number) => setRows((r) => r.filter((x) => x.key !== key));
  const set = (key: number, patch: Partial<(typeof rows)[number]>) => setRows((all) => all.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const ins = rows.filter((r) => r.inScope);
  const outs = rows.length - ins.length;
  const byType = assetTypes
    .map((t) => ({ t, n: ins.filter((r) => r.type === t).reduce((s, r) => s + (parseAmount(r.count) || 0), 0) }))
    .filter((x) => x.n > 0);
  const dirty =
    JSON.stringify(rows.map((r) => ({ type: r.type, label: r.label, count: parseAmount(r.count), inScope: r.inScope }))) !==
    JSON.stringify(values.assets.map((a) => ({ type: a.type, label: a.label, count: Number(a.count), inScope: a.inScope })));

  return (
    <form ref={ref} action={formAction} noValidate>
      <input type="hidden" name="id" value={id} />
      {byType.length > 0 && (
        <ul className="asset-sum" aria-label="What we're testing, by kind">
          {byType.map((x) => (
            <li key={x.t} title={ASSET_WORD[x.t]}>
              <AssetIcon type={x.t} size={22} />
              <b className="num">{x.n.toLocaleString("en-GB")}</b>
              <span>{ASSET_WORD[x.t]}</span>
            </li>
          ))}
          {outs > 0 && (
            <li className="out" title="Rows marked Never test">
              <Prohibit size={22} weight="duotone" aria-hidden />
              <b className="num">{outs}</b>
              <span>never test</span>
            </li>
          )}
        </ul>
      )}
      <div className="form-grid form-pad scope-meta">
        <label className="field">
          <span>Which copy of their system?</span>
          <input className="input" name="environment" defaultValue={values.environment} maxLength={80} placeholder="Live (production), test copy (UAT)…" />
        </label>
        <label className="field">
          <span>How much we know going in</span>
          <select className="select" name="approach" defaultValue={values.approach}>
            <option value="">Not decided yet</option>
            {approaches.map((a) => (
              <option key={a} value={a}>
                {APPROACH_WORD[a] ?? a}
              </option>
            ))}
          </select>
        </label>
        <label className="field full">
          <span>Testing method we follow</span>
          <input className="input" name="methodology" defaultValue={values.methodology} maxLength={200} placeholder="e.g. OWASP WSTG + PTES" />
        </label>
      </div>
      <div className="table-wrap flush">
        <table className="tbl scope-tbl">
          <thead>
            <tr>
              <th style={{ width: 230 }}>What kind of thing</th>
              <th>Name it</th>
              <th className="r" style={{ width: 90 }}>
                How many
              </th>
              <th style={{ width: 140 }}>Test it?</th>
              <th style={{ width: 44 }}>
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className={r.inScope ? "" : "is-out"}>
                <td>
                  <span className="asset-type">
                    <AssetIcon type={r.type} />
                    <select className="select sm" name="assetType" aria-label={`Row ${i + 1}: kind of thing`} value={r.type} onChange={(e) => set(r.key, { type: e.target.value })}>
                      {assetTypes.map((t) => (
                        <option key={t} value={t}>
                          {ASSET_WORD[t] ?? t}
                        </option>
                      ))}
                    </select>
                  </span>
                </td>
                <td>
                  <input
                    className="input sm"
                    name="assetLabel"
                    aria-label={`Row ${i + 1}: name`}
                    value={r.label}
                    maxLength={160}
                    placeholder="Customer portal, office network, iOS app…"
                    onChange={(e) => set(r.key, { label: e.target.value })}
                  />
                </td>
                <td className="r">
                  <NumberInput
                    integer
                    className="input sm num r"
                    name="assetCount"
                    aria-label={`Row ${i + 1}: how many`}
                    value={r.count}
                    onValueChange={(t) => set(r.key, { count: t })}
                  />
                </td>
                <td>
                  <select
                    className={`select sm ${r.inScope ? "yes" : "no"}`}
                    name="assetIn"
                    aria-label={`Row ${i + 1}: test it or never test`}
                    value={r.inScope ? "in" : "out"}
                    onChange={(e) => set(r.key, { inScope: e.target.value === "in" })}
                  >
                    <option value="in">Test it</option>
                    <option value="out">Never test</option>
                  </select>
                </td>
                <td>
                  <button type="button" className="icon-btn ghost-del" onClick={() => remove(r.key)} aria-label={`Remove row ${i + 1}`} title="Remove this row (only gone once you save)">
                    <Trash size={16} weight="duotone" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5}>
                  <div className="empty-state compact">
                    <b>Nothing listed yet</b>
                    <p>Add each website, address range, app or network we&apos;ll test, and mark anything we must never touch as &ldquo;Never test&rdquo;.</p>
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
            <Plus weight="bold" aria-hidden /> Add a row
          </button>
          {rows.length >= 200 && <span className="why-disabled">The list is full (200 rows).</span>}
          <span className="small mute">
            {rows.length} {rows.length === 1 ? "row" : "rows"} · {ins.length} to test · {outs} never test
          </span>
          <SubmitButton className="btn dark push" pendingText="Saving…">
            Save what we&apos;re testing
          </SubmitButton>
        </div>
        {dirty && <NextHint>You have unsaved changes. Rows you add or remove only count once you press Save.</NextHint>}
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Security problems found
   --------------------------------------------------------------------------- */

export function AddFindingForm({ id, today, suggestCode }: { id: string; today: string; suggestCode: string }) {
  const { state, formAction, ref } = useForm(addFindingAction, "error");
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="finding-grid">
        <label className="field">
          <span>Short code</span>
          <input className="input" name="code" defaultValue={suggestCode} maxLength={20} required autoComplete="off" spellCheck={false} />
        </label>
        <label className="field grow">
          <span>One-line summary (required)</span>
          <input className="input" name="title" maxLength={140} required placeholder="Anyone can read other customers' receipts" />
        </label>
        <label className="field">
          <span>How serious?</span>
          <select className="select" name="severity" defaultValue="high">
            <option value="critical">Critical: fix now</option>
            <option value="high">High: fix soon</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="field">
          <span>Date found</span>
          <input className="input" type="date" name="reportedAt" defaultValue={today} max={today} required />
        </label>
      </div>
      <NextHint>One line only. The full description and proof stay in the report, never in the CRM.</NextHint>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn dark" pendingText="Adding…">
          <Plus weight="bold" aria-hidden /> Log this problem
        </SubmitButton>
      </div>
    </form>
  );
}

const STATUS_LABEL = { open: "Still open", fixed: "Fixed", risk_accepted: "Client accepts the risk", retest_failed: "Re-check failed" } as const;

export function FindingStatus({ id, findingId, status, code }: { id: string; findingId: string; status: keyof typeof STATUS_LABEL; code: string }) {
  const { state, formAction, pending, ref } = useForm(setFindingStatusAction, "never");
  return (
    <form ref={ref} action={formAction} className="fstatus">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="findingId" value={findingId} />
      <select
        key={status}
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
      {pending && <span className="small mute">Saving…</span>}
      {state?.error && (
        <span className="small err" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/** "Fix" under a logged problem: edit its code, summary, severity or date, or delete it if it was logged by mistake. */
export function FindingFix({
  id,
  finding,
  today,
}: {
  id: string;
  finding: { id: string; code: string; title: string; severity: string; reportedAt: string };
  today: string;
}) {
  const { state: editState, formAction: editAction, ref: editRef } = useForm(editFindingAction);
  const { state: delState, formAction: delAction, ref: delRef } = useForm(deleteFindingAction, "never");
  return (
    <details className="edit ffix">
      <summary>Fix a mistake</summary>
      <form ref={editRef} action={editAction} className="stack form-pad" noValidate>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="findingId" value={finding.id} />
        <div className="form-grid">
          <label className="field">
            <span>Code</span>
            <input className="input" name="code" defaultValue={finding.code} maxLength={20} required autoComplete="off" spellCheck={false} />
          </label>
          <label className="field">
            <span>How serious</span>
            <select className="select" name="severity" defaultValue={finding.severity}>
              <option value="critical">Critical: fix now</option>
              <option value="high">High: fix soon</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
          <label className="field full">
            <span>One-line summary</span>
            <input className="input" name="title" defaultValue={finding.title} maxLength={140} required />
          </label>
          <label className="field">
            <span>Date found</span>
            <input className="input" type="date" name="reportedAt" defaultValue={finding.reportedAt} max={today} required />
          </label>
        </div>
        <FormMsg state={editState} />
        <div className="row">
          <SubmitButton className="btn sm dark">Save changes</SubmitButton>
        </div>
      </form>
      <form ref={delRef} action={delAction} className="row form-pad">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="findingId" value={finding.id} />
        <ConfirmSubmit
          className="btn sm danger"
          title={`Delete ${finding.code}?`}
          pendingText="Deleting…"
          confirmLabel="Yes, delete it"
          body={
            <ul>
              <li>Only for a problem logged by mistake, like a duplicate or the wrong project.</li>
              <li>If the client fixed it, set its status to Fixed instead, so the history stays.</li>
              <li>The activity record keeps a note. This can&apos;t be undone.</li>
            </ul>
          }
        >
          Delete this problem
        </ConfirmSubmit>
        {delState?.error && (
          <span className="small err" role="alert">
            {delState.error}
          </span>
        )}
      </form>
    </details>
  );
}

/* ---------------------------------------------------------------------------
   Re-check terms + report checks
   --------------------------------------------------------------------------- */

export function RetestForm({ id, included, days }: { id: string; included: number; days: number }) {
  const { state, formAction, ref } = useForm(saveRetestAction);
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label className="field">
          <span>Re-checks included</span>
          <NumberInput integer className="input num" name="retestsIncluded" defaultValue={included} />
        </label>
        <label className="field">
          <span>Days the client has (after the report)</span>
          <NumberInput integer className="input num" name="retestWindowDays" defaultValue={days} />
        </label>
      </div>
      <NextHint>Copy these from the signed contract.</NextHint>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn sm dark" pendingText="Saving…">
          Save re-check terms
        </SubmitButton>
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
  const { state, formAction, ref } = useForm(saveDeliveredAction);
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        <label className="field">
          <span>Who checked the report?</span>
          <input className="input" name="qaReviewer" defaultValue={values.qaReviewer} maxLength={120} autoComplete="off" />
        </label>
        <label className="field">
          <span>Date it was approved</span>
          <input className="input" type="date" name="signoffDate" defaultValue={values.signoffDate} />
        </label>
        <label className="field full">
          <span>Where the report is kept (link or ID)</span>
          <input className="input" name="reportRef" defaultValue={values.reportRef} maxLength={300} placeholder="Reporting tool › MCB-2026-INT" autoComplete="off" spellCheck={false} />
          <small className="mute">A link or ID in the reporting tool. Never upload or paste the report itself.</small>
        </label>
        <label className="check full">
          <input type="checkbox" name="passwordSeparate" defaultChecked={values.passwordSeparate} />
          The report&apos;s password was sent by a different route (e.g. SMS)
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn sm dark" pendingText="Saving…">
          Save report checks
        </SubmitButton>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Monitoring set-up checklist + service dates
   --------------------------------------------------------------------------- */

export function SocItem({ id, index, item, done }: { id: string; index: number; item: string; done: boolean }) {
  const { state, formAction, ref } = useForm(toggleSocItemAction, "never");
  return (
    <li className={done ? "done" : ""}>
      <form ref={ref} action={formAction} className="soc-item">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="index" value={index} />
        <SubmitButton className="soc-toggle" pendingText="Saving…" aria-pressed={done} title={done ? "Mark as not done" : "Mark as done"}>
          <span className="mark" aria-hidden>
            {done ? <CheckSquare size={20} weight="fill" /> : <Square size={20} weight="duotone" />}
          </span>
          <span className="soc-text">{item}</span>
          <span className={`soc-state${done ? " is-done" : ""}`}>{done ? "Done" : "To do"}</span>
        </SubmitButton>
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
  const { state, formAction, ref } = useForm(addSocItemAction, "error");
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="row">
        <input className="input grow" name="item" maxLength={120} placeholder="Add a step, e.g. Connect the firewall logs" aria-label="New set-up step" required />
        <SubmitButton className="btn sm" pendingText="Adding…">
          <Plus weight="bold" aria-hidden /> Add step
        </SubmitButton>
      </div>
      <FormMsg state={state?.ok ? undefined : state} />
    </form>
  );
}

export function ServiceDatesForm({ id, goLive, contractEnd, showGoLive }: { id: string; goLive: string; contractEnd: string; showGoLive: boolean }) {
  const { state, formAction, ref } = useForm(saveServiceDatesAction);
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="form-grid">
        {showGoLive && (
          <label className="field">
            <span>Service started (go-live)</span>
            <input className="input" type="date" name="goLive" defaultValue={goLive} />
          </label>
        )}
        <label className="field">
          <span>Contract ends</span>
          <input className="input" type="date" name="contractEnd" defaultValue={contractEnd} />
        </label>
      </div>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn sm dark" pendingText="Saving…">
          Save dates
        </SubmitButton>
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
  const { state, formAction, ref } = useForm(addAssignmentAction, "error");
  return (
    <form ref={ref} action={formAction} className="stack form-pad" noValidate>
      <input type="hidden" name="id" value={id} />
      <label className="field">
        <span>Who? (required)</span>
        <select className="select" name="userId" required defaultValue="">
          <option value="" disabled>
            Choose a person…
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
          <span>Their role</span>
          <select className="select" name="role" defaultValue="support">
            <option value="lead">Lead (in charge)</option>
            <option value="support">Support</option>
            <option value="analyst">Analyst</option>
          </select>
        </label>
        <label className="field">
          <span>Days a week</span>
          <select className="select" name="daysPerWeek" defaultValue="5">
            {Array.from({ length: 10 }, (_, i) => (i + 1) / 2).map((d) => (
              <option key={d} value={d}>
                {d === 0.5 ? "Half a day" : `${d} ${d === 1 ? "day" : "days"}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>From</span>
          <input className="input" type="date" name="startDate" defaultValue={defaults.start} required />
        </label>
        <label className="field">
          <span>Until</span>
          <input className="input" type="date" name="endDate" defaultValue={defaults.end} required />
        </label>
      </div>
      <FormMsg state={state} />
      <SubmitButton className="btn sm dark" pendingText="Booking…">
        Book this person
      </SubmitButton>
      <NextHint>They appear on the Team schedule straight away. If they&apos;d have too much work, you&apos;ll get a warning.</NextHint>
    </form>
  );
}

export function RemoveAssignment({ id, assignmentId, name }: { id: string; assignmentId: string; name: string }) {
  const { state, formAction, ref } = useForm(removeAssignmentAction, "never");
  const first = name.split(" ")[0];
  return (
    <form ref={ref} action={formAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <ConfirmSubmit
        title={`Take ${first} off this project?`}
        confirmLabel={`Yes, remove ${first}`}
        pendingText="Removing…"
        className="icon-btn ghost-del"
        body={
          <>
            {name}&apos;s booking on this project is deleted, and their days show as free on the Team schedule. Days they already worked stay in
            the history. To undo, book them again.
          </>
        }
      >
        <Trash size={16} weight="duotone" aria-hidden />
        <span className="sr-only">Remove {name}&apos;s booking</span>
      </ConfirmSubmit>
      {state?.error && (
        <span className="small err" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Confirm this week's days
   --------------------------------------------------------------------------- */

const dayWords = (n: number) => `${n.toFixed(1)} ${n === 1 ? "day" : "days"}`;

export function ActualsForm({ id, week, rows }: { id: string; week: number; rows: { assignmentId: string; name: string; booked: number }[] }) {
  const { state, formAction, ref } = useForm(confirmWeekAction, "never");
  const [edits, setEdits] = useState<Record<string, number>>({});
  // Rows can change under the form after a refresh; anything not edited falls back to the booking.
  const val = (r: { assignmentId: string; booked: number }) => edits[r.assignmentId] ?? r.booked;
  const step = (r: { assignmentId: string; booked: number }, d: number) =>
    setEdits((v) => ({ ...v, [r.assignmentId]: Math.min(7, Math.max(0, (v[r.assignmentId] ?? r.booked) + d)) }));
  const total = rows.reduce((s, r) => s + val(r), 0);
  return (
    <form ref={ref} action={formAction} noValidate>
      <input type="hidden" name="id" value={id} />
      <ul>
        {rows.map((r) => (
          <li key={r.assignmentId} className="panel-row">
            <input type="hidden" name="assignmentId" value={r.assignmentId} />
            <input type="hidden" name={`days_${r.assignmentId}`} value={val(r)} />
            <div className="grow">
              <b>{r.name}</b>
              <small>Booked for {dayWords(r.booked)}</small>
            </div>
            <div className="stepper" role="group" aria-label={`${r.name}'s days this week`}>
              <button type="button" onClick={() => step(r, -0.5)} disabled={val(r) <= 0} aria-label={`Half a day less for ${r.name}`}>
                <Minus size={14} weight="bold" aria-hidden />
              </button>
              <output className={`num${val(r) !== r.booked ? " changed" : ""}`} aria-live="polite">
                {val(r).toFixed(1)}
                <small>days</small>
              </output>
              <button type="button" onClick={() => step(r, 0.5)} disabled={val(r) >= 7} aria-label={`Half a day more for ${r.name}`}>
                <Plus size={14} weight="bold" aria-hidden />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="form-pad stack">
        <FormMsg state={state} />
        <div className="row">
          <SubmitButton className="btn sm dark" pendingText="Confirming…">
            Confirm week {week}
          </SubmitButton>
          <span className="small mute push">
            Team total <b className="num">{dayWords(total)}</b>
          </span>
        </div>
      </div>
    </form>
  );
}
