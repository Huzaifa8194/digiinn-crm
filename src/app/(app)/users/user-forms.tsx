"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useKeptAction } from "@/components/keep-form";
import { NumberInput } from "@/components/number-input";
import Link from "next/link";
import {
  ArrowCounterClockwise,
  Check,
  Copy,
  Crown,
  Fingerprint,
  Handshake,
  Key,
  LockOpen,
  Prohibit,
  UserCirclePlus,
  UserPlus,
  Wrench,
  X,
} from "@phosphor-icons/react";
import { createUserAction, manageUserAction, type PeopleState } from "@/lib/actions/users";
import { ConfirmSubmit, NextHint, notify, SubmitButton, useFeedback } from "@/components/feedback";
import { Term } from "@/components/help";
import { Avatar, ROLE_INFO, type Role } from "./people-bits";

const ROLE_ICON: Record<Role, React.ReactNode> = {
  admin: <Crown size={26} weight="duotone" aria-hidden />,
  sales: <Handshake size={26} weight="duotone" aria-hidden />,
  delivery: <Wrench size={26} weight="duotone" aria-hidden />,
};
const ROLES: Role[] = ["sales", "delivery", "admin"];

/** Inline copy of the toast, for screen readers and for anyone who missed the pop-up. */
function Msg({ state }: { state: PeopleState }) {
  if (state?.error)
    return (
      <p className="msg error" role="alert">
        {state.error}
      </p>
    );
  if (state?.ok)
    return (
      <p className="msg ok" role="status">
        <span>
          <b>{state.ok}</b>
          {state.next && <span className="pa-msg-next"> {state.next}</span>}
        </span>
      </p>
    );
  return null;
}

/** The temporary password, shown once, with a copy button. */
function TempPassword({ temp }: { temp: NonNullable<NonNullable<PeopleState>["temp"]> }) {
  const [copied, setCopied] = useState(false);
  const first = temp.name.trim().split(/\s+/)[0] || temp.name;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(temp.password);
      setCopied(true);
      notify.success("Password copied", { description: `Paste it only where ${first} will see it, then clear it. It won't be shown again.` });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      notify.error("Couldn't copy automatically. Select the password and copy it by hand.");
    }
  };
  return (
    <div className="pa-temp">
      <div className="pa-temp-head">
        <span className="pa-temp-icon" aria-hidden>
          <Key size={26} weight="duotone" />
        </span>
        <div>
          <b>
            Give this password to {first} in person or by phone, never by email.
          </b>
          <p>It works once; they&apos;ll choose their own, then set up phone sign-in.</p>
        </div>
      </div>
      <div className="pa-temp-row">
        <output className="pa-temp-pw" aria-label={`Temporary password for ${temp.name}`}>
          {temp.password}
        </output>
        <button type="button" className="btn" onClick={copy} aria-live="polite">
          {copied ? <Check size={16} weight="bold" aria-hidden /> : <Copy size={16} weight="duotone" aria-hidden />}
          {copied ? "Copied" : "Copy password"}
        </button>
      </div>
      <p className="small mute">
        For {temp.email}. Shown only this once: if it&apos;s lost, use Reset access to make a new one.
      </p>
    </div>
  );
}

function Sheet({
  open,
  onClose,
  title,
  children,
  labelId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  labelId: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet pa-sheet" aria-labelledby={labelId} onClose={onClose}>
      <div className="pa-sheet-h">
        <h2 id={labelId}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={18} weight="bold" />
        </button>
      </div>
      <div className="pa-sheet-b">{children}</div>
    </dialog>
  );
}

function StepUpNote({ next, why }: { next: string; why: string }) {
  return (
    <div className="pa-stepup" role="note">
      <span className="pa-stepup-icon" aria-hidden>
        <Fingerprint size={24} weight="duotone" />
      </span>
      <div>
        <b>First, confirm it&apos;s you</b>
        <p>
          Changing someone&apos;s access is a risky action, so the CRM asks for a fresh code from your phone (
          <Term k="stepUp">Confirm it&apos;s you</Term>). You&apos;ll come straight back here, and it stays confirmed for 10 minutes.
        </p>
        <Link className="btn primary sm" href={`/step-up?next=${encodeURIComponent(next)}&why=${encodeURIComponent(why)}`}>
          <Fingerprint size={16} weight="duotone" aria-hidden />
          Confirm it&apos;s you
        </Link>
      </div>
    </div>
  );
}

/** Three big choice cards: what each role can see and do. */
function RolePicker({
  value,
  onChange,
  disabled,
  name,
  compact = false,
}: {
  value: Role;
  onChange: (r: Role) => void;
  disabled?: boolean;
  name: string;
  compact?: boolean;
}) {
  return (
    <div className={`pa-roles${compact ? " compact" : ""}`} role="radiogroup" aria-label="Role">
      {ROLES.map((r) => (
        <label key={r} className={`pa-role-card ${r}${value === r ? " is-on" : ""}${disabled ? " is-off" : ""}`}>
          <input type="radio" name={name} value={r} checked={value === r} onChange={() => onChange(r)} disabled={disabled} />
          <span className="pa-role-icon">{ROLE_ICON[r]}</span>
          <span className="pa-role-name">{ROLE_INFO[r].name}</span>
          {!compact && (
            <ul>
              {ROLE_INFO[r].can.map((c) => (
                <li key={c}>
                  <Check size={13} weight="bold" aria-hidden />
                  {c}
                </li>
              ))}
            </ul>
          )}
          <span className="pa-role-not">{ROLE_INFO[r].cannot}</span>
        </label>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Add a person
   --------------------------------------------------------------------------- */

export function AddPerson({ fresh, autoOpen }: { fresh: boolean; autoOpen: boolean }) {
  const [open, setOpen] = useState(autoOpen && fresh);
  const [round, setRound] = useState(0);
  if (!fresh) {
    return (
      <Link
        className="btn primary"
        href={`/step-up?next=${encodeURIComponent("/users?new=1")}&why=${encodeURIComponent("Adding a person")}`}
        title="You'll be asked for a code from your phone first, then the form opens."
      >
        <UserPlus size={18} weight="duotone" aria-hidden />
        Add a person
      </Link>
    );
  }
  const close = () => {
    setOpen(false);
    setRound((r) => r + 1); // fresh form next time; the temp password is gone for good
  };
  return (
    <>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}>
        <UserPlus size={18} weight="duotone" aria-hidden />
        Add a person
      </button>
      <Sheet open={open} onClose={close} title="Add a person" labelId="pa-add-title">
        <CreateForm key={round} onDone={close} />
      </Sheet>
    </>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const [state, run, , ref] = useKeptAction(createUserAction);
  const [role, setRole] = useState<Role>("sales");
  useFeedback(state);
  if (state?.temp) {
    return (
      <div className="stack">
        <Msg state={state} />
        <TempPassword temp={state.temp} />
        <div className="pa-actions">
          <button type="button" className="btn primary" onClick={onDone}>
            <Check size={16} weight="bold" aria-hidden />
            I&apos;ve noted it down, close
          </button>
        </div>
      </div>
    );
  }
  return (
    <form ref={ref} action={run} className="stack" noValidate>
      <p className="pa-intro">
        <UserCirclePlus size={22} weight="duotone" aria-hidden />
        Give a colleague their own sign-in. You&apos;ll get a one-time password to hand to them.
      </p>
      <Msg state={state} />
      <div className="form-grid">
        <label className="field">
          <span>Full name (required)</span>
          <input className="input" name="name" required maxLength={120} autoComplete="off" autoFocus placeholder="e.g. Hafsa Malik" />
        </label>
        <label className="field">
          <span>Work email (required)</span>
          <input className="input" name="email" type="email" required maxLength={254} autoComplete="off" inputMode="email" placeholder="name@digiinn360.com" />
          <span className="next-hint">They sign in with this. It must be their own, not a shared inbox.</span>
        </label>
      </div>
      <fieldset className="pa-fieldset">
        <legend>What should they be able to see? (required)</legend>
        <RolePicker value={role} onChange={setRole} name="role" />
      </fieldset>
      <div className="form-grid">
        <label className="field">
          <span>Job title</span>
          <input className="input" name="title" maxLength={120} placeholder="e.g. Senior consultant" autoComplete="off" />
        </label>
        <label className="field">
          <span>Days a week they work</span>
          <NumberInput name="capacityDays" defaultValue="5" />
          <span className="next-hint">Used for the team schedule. Half days are fine, like 4.5.</span>
        </label>
      </div>
      <div className="pa-actions">
        <SubmitButton pendingText="Creating their account…">
          <UserPlus size={18} weight="duotone" aria-hidden />
          Create their account
        </SubmitButton>
      </div>
      <NextHint>
        Next you&apos;ll see a one-time password. At first sign-in they choose their own password and set up phone sign-in. The new account
        is written to the activity record.
      </NextHint>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Manage a person
   --------------------------------------------------------------------------- */

export type ManagedPerson = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  locked: boolean;
  self: boolean;
  lastAdmin: boolean;
};

export function ManagePerson({ person, fresh }: { person: ManagedPerson; fresh: boolean }) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const close = () => {
    setOpen(false);
    setRound((r) => r + 1);
  };
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setOpen(true)} aria-label={`Manage access for ${person.name}`}>
        <Key size={15} weight="duotone" aria-hidden />
        Manage access
      </button>
      <Sheet open={open} onClose={close} title={`Manage ${person.name}`} labelId={`pa-m-${person.id}`}>
        <ManageBody key={round} person={person} fresh={fresh} />
      </Sheet>
    </>
  );
}

function ManageBody({ person, fresh }: { person: ManagedPerson; fresh: boolean }) {
  const [state, run, pending] = useActionState(manageUserAction, undefined);
  const [confirm, setConfirm] = useState(false);
  const [role, setRole] = useState<Role>(person.role);
  useFeedback(state);
  const lock = !fresh || pending;
  const first = person.name.trim().split(/\s+/)[0] || person.name;

  // Why each action is unavailable, in words shown next to it.
  const needStepUp = !fresh ? "Confirm it's you first (see above)." : null;
  const roleWhy = person.self
    ? "You can't change your own role. Ask another admin."
    : person.lastAdmin
      ? "This is the only active admin, so their role can't change until someone else is an admin."
      : needStepUp ?? (role === person.role ? `Pick a different role above. ${first} is ${ROLE_INFO[person.role].name} now.` : null);
  const activeWhy = person.active
    ? person.self
      ? "You can't switch off your own account. Ask another admin."
      : person.lastAdmin
        ? "This is the only active admin. Make someone else an admin first."
        : needStepUp
    : needStepUp;
  const resetWhy = person.self
    ? "You can't reset your own access here. Change your password on Your account."
    : needStepUp ?? (!confirm ? "Tick the box above once you've checked who is asking." : null);

  return (
    <div className="stack">
      <div className="pa-who">
        <Avatar name={person.name} role={person.role} size={44} off={!person.active} />
        <div>
          <b>{person.name}</b>
          <span className="small mute">
            {person.email} · {ROLE_INFO[person.role].name} · {person.active ? (person.locked ? "Locked out" : "Can sign in") : "Switched off"}
          </span>
        </div>
      </div>
      {!fresh && <StepUpNote next="/users" why="Changing someone's access" />}
      <Msg state={state} />
      {state?.temp && <TempPassword temp={state.temp} />}

      {/* Role */}
      <form action={run} className="pa-section">
        <h3>What they can see (role)</h3>
        <input type="hidden" name="op" value="role" />
        <input type="hidden" name="userId" value={person.id} />
        <RolePicker value={role} onChange={setRole} name="role" compact disabled={person.self || person.lastAdmin || lock} />
        <div className="pa-act">
          <ConfirmSubmit
            tone="normal"
            className="btn dark"
            disabled={Boolean(roleWhy)}
            title={`Make ${first} ${ROLE_INFO[role].name}?`}
            confirmLabel={`Yes, make ${first} ${ROLE_INFO[role].name}`}
            pendingText="Changing role…"
            body={
              <>
                <p>{ROLE_INFO[role].becomes}</p>
                <ul>
                  <li>It applies on the next page they open; they don&apos;t need to sign in again.</li>
                  <li>You can change it back at any time.</li>
                  <li>The change is written to the activity record.</li>
                </ul>
              </>
            }
          >
            Change role to {ROLE_INFO[role].name}
          </ConfirmSubmit>
          {roleWhy && <span className="pa-why">{roleWhy}</span>}
        </div>
      </form>

      {/* Sign-in */}
      <div className="pa-section">
        <h3>Their sign-in</h3>
        {person.locked && (
          <form action={run} className="pa-act">
            <input type="hidden" name="op" value="unlock" />
            <input type="hidden" name="userId" value={person.id} />
            <ConfirmSubmit
              tone="normal"
              className="btn"
              disabled={lock}
              title={`Unlock ${first}'s sign-in?`}
              confirmLabel="Yes, unlock now"
              pendingText="Unlocking…"
              body={
                <>
                  <p>
                    {first} typed a wrong password or code too many times, so the CRM locked the account to stop anyone guessing.
                  </p>
                  <ul>
                    <li>Only unlock if you&apos;ve checked it was really {first}, in person or by phone.</li>
                    <li>They can try their password again straight away.</li>
                    <li>The unlock is written to the activity record.</li>
                  </ul>
                </>
              }
            >
              <LockOpen size={16} weight="duotone" aria-hidden />
              Unlock sign-in
            </ConfirmSubmit>
            {needStepUp && <span className="pa-why">{needStepUp}</span>}
          </form>
        )}
        <form action={run} className="pa-act">
          <input type="hidden" name="op" value={person.active ? "deactivate" : "reactivate"} />
          <input type="hidden" name="userId" value={person.id} />
          {person.active ? (
            <ConfirmSubmit
              className="btn danger"
              disabled={Boolean(activeWhy)}
              title={`Switch off ${first}'s account?`}
              confirmLabel={`Yes, switch off and sign out ${first}`}
              pendingText="Switching off…"
              body={
                <>
                  <p>Use this when someone leaves or shouldn&apos;t have access any more.</p>
                  <ul>
                    <li>{first} is signed out of every device at once and can&apos;t sign in again.</li>
                    <li>Their deals, notes and projects stay exactly as they are.</li>
                    <li>You can switch them back on later from here.</li>
                    <li>The change is written to the activity record.</li>
                  </ul>
                </>
              }
            >
              <Prohibit size={16} weight="duotone" aria-hidden />
              Deactivate and sign out
            </ConfirmSubmit>
          ) : (
            <ConfirmSubmit
              tone="normal"
              className="btn"
              disabled={Boolean(activeWhy)}
              title={`Switch ${first}'s account back on?`}
              confirmLabel={`Yes, let ${first} sign in again`}
              pendingText="Switching on…"
              body={
                <>
                  <p>
                    {first} can sign in again with their usual password and phone code, as {ROLE_INFO[person.role].name}.
                  </p>
                  <ul>
                    <li>If they&apos;ve forgotten the password or lost the phone, use Reset access afterwards.</li>
                    <li>The change is written to the activity record.</li>
                  </ul>
                </>
              }
            >
              <ArrowCounterClockwise size={16} weight="duotone" aria-hidden />
              Reactivate
            </ConfirmSubmit>
          )}
          {activeWhy && <span className="pa-why">{activeWhy}</span>}
        </form>
      </div>

      {/* Reset access */}
      <form action={run} className="pa-reset">
        <input type="hidden" name="op" value="reset" />
        <input type="hidden" name="userId" value={person.id} />
        <b>Reset access</b>
        <p className="small">
          For when someone forgets their password or loses their phone. They get a new one-time password and set up phone sign-in again.
        </p>
        <label className="check">
          <input type="checkbox" name="confirm" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={person.self || lock} />
          I&apos;ve checked who is asking, in person or by phone
        </label>
        <div className="pa-act">
          <ConfirmSubmit
            disabled={Boolean(resetWhy)}
            title={`Reset ${first}'s access?`}
            confirmLabel="Yes, reset their access"
            pendingText="Resetting…"
            body={
              <>
                <p>This can&apos;t be undone. For {first}:</p>
                <ul>
                  <li>Their current password stops working; you&apos;ll get a one-time password to give them.</li>
                  <li>Their phone sign-in and backup codes are removed; they set them up again.</li>
                  <li>They&apos;re signed out of every device at once.</li>
                  <li>The reset is written to the activity record.</li>
                </ul>
              </>
            }
          >
            <Key size={16} weight="duotone" aria-hidden />
            Reset access
          </ConfirmSubmit>
          {resetWhy && <span className="pa-why">{resetWhy}</span>}
        </div>
      </form>
    </div>
  );
}
