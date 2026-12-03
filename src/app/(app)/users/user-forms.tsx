"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, CheckCircle2, Copy, KeyRound, UserPlus, X } from "lucide-react";
import { createUserAction, manageUserAction, type PeopleState } from "@/lib/actions/users";

const ROLE_LABEL = { admin: "Admin", sales: "Sales", delivery: "Delivery" } as const;
type Role = keyof typeof ROLE_LABEL;

function Msg({ state }: { state: PeopleState }) {
  if (state?.error)
    return (
      <p className="msg error" role="alert">
        <AlertCircle aria-hidden />
        {state.error}
      </p>
    );
  if (state?.ok)
    return (
      <p className="msg ok" role="status">
        <CheckCircle2 aria-hidden />
        {state.ok}
      </p>
    );
  return null;
}

/** The temporary password, shown once, with a copy button. */
function TempPassword({ temp }: { temp: NonNullable<NonNullable<PeopleState>["temp"]> }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(temp.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="pa-temp">
      <span className="label">Temporary password for {temp.email}</span>
      <div className="pa-temp-row">
        <output className="pa-temp-pw" aria-label="Temporary password">
          {temp.password}
        </output>
        <button type="button" className="btn sm" onClick={copy} aria-live="polite">
          {copied ? <Check strokeWidth={1.75} aria-hidden /> : <Copy strokeWidth={1.75} aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="small mute">
        Shown once. Hand it over in person or by phone, never in the same email as the sign-in link. They must set their own password and
        enrol two-factor when they first sign in.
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
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>
      <div className="pa-sheet-b">{children}</div>
    </dialog>
  );
}

function StepUpNote({ next, why }: { next: string; why: string }) {
  return (
    <div className="msg warn" role="note">
      <KeyRound aria-hidden />
      <span>
        Changes to people and access need a fresh code from your authenticator app.{" "}
        <Link className="pa-link" href={`/step-up?next=${encodeURIComponent(next)}&why=${encodeURIComponent(why)}`}>
          Confirm it&apos;s you
        </Link>{" "}
        and you&apos;ll come straight back. It stays confirmed for 10 minutes.
      </span>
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
      <Link className="btn primary" href={`/step-up?next=${encodeURIComponent("/users?new=1")}&why=${encodeURIComponent("Adding a person")}`}>
        <UserPlus strokeWidth={1.75} aria-hidden />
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
        <UserPlus strokeWidth={1.75} aria-hidden />
        Add a person
      </button>
      <Sheet open={open} onClose={close} title="Add a person" labelId="pa-add-title">
        <CreateForm key={round} onDone={close} />
      </Sheet>
    </>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const [state, run, pending] = useActionState(createUserAction, undefined);
  if (state?.temp) {
    return (
      <div className="stack">
        <Msg state={state} />
        <TempPassword temp={state.temp} />
        <div className="pa-actions">
          <button type="button" className="btn primary" onClick={onDone}>
            I&apos;ve handed it over
          </button>
        </div>
      </div>
    );
  }
  return (
    <form action={run} className="stack" noValidate>
      <Msg state={state} />
      <div className="form-grid">
        <label className="field">
          <span>Full name</span>
          <input className="input" name="name" required maxLength={120} autoComplete="off" autoFocus />
        </label>
        <label className="field">
          <span>Work email</span>
          <input className="input" name="email" type="email" required maxLength={254} autoComplete="off" inputMode="email" />
        </label>
        <label className="field">
          <span>Role</span>
          <select className="select" name="role" defaultValue="sales" required>
            <option value="sales">Sales: leads, accounts, deals</option>
            <option value="delivery">Delivery: assigned engagements, bench</option>
            <option value="admin">Admin: everything, users, exports</option>
          </select>
        </label>
        <label className="field">
          <span>Title</span>
          <input className="input" name="title" maxLength={120} placeholder="e.g. Senior consultant" autoComplete="off" />
        </label>
        <label className="field">
          <span>Capacity · days a week</span>
          <input className="input" name="capacityDays" type="number" min={0} max={7} step={0.5} defaultValue={5} inputMode="decimal" />
        </label>
      </div>
      <p className="small mute">
        They get a 16-character temporary password, shown to you once. At first sign-in they set their own password and enrol two-factor.
      </p>
      <div className="pa-actions">
        <button className="btn primary" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : "Create account"}
        </button>
      </div>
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
      <button type="button" className="btn sm" onClick={() => setOpen(true)} aria-label={`Manage ${person.name}`}>
        Manage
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
  const lock = !fresh || pending;
  const selfNote = person.self ? "You can't change your own role, deactivate or reset yourself. Ask another admin." : null;
  const adminNote = person.lastAdmin ? "This is the last active admin, so it can't be demoted or deactivated." : null;

  return (
    <div className="stack">
      <p className="small mute pa-who">
        {person.email} · {ROLE_LABEL[person.role]} · {person.active ? "Active" : "Deactivated"}
        {person.locked ? " · Locked" : ""}
      </p>
      {!fresh && <StepUpNote next="/users" why="Changing someone's access" />}
      <Msg state={state} />
      {state?.temp && <TempPassword temp={state.temp} />}
      {(selfNote || adminNote) && <p className="msg info">{selfNote ?? adminNote}</p>}

      <form action={run} className="pa-row">
        <input type="hidden" name="op" value="role" />
        <input type="hidden" name="userId" value={person.id} />
        <label className="field">
          <span>Role</span>
          <select className="select" name="role" defaultValue={person.role} disabled={person.self || lock}>
            <option value="sales">Sales</option>
            <option value="delivery">Delivery</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="btn dark" disabled={person.self || lock} aria-busy={pending}>
          Change role
        </button>
      </form>

      <div className="pa-row pa-split">
        {person.locked && (
          <form action={run}>
            <input type="hidden" name="op" value="unlock" />
            <input type="hidden" name="userId" value={person.id} />
            <button className="btn" disabled={lock} aria-busy={pending}>
              Unlock sign-in
            </button>
          </form>
        )}
        <form action={run}>
          <input type="hidden" name="op" value={person.active ? "deactivate" : "reactivate"} />
          <input type="hidden" name="userId" value={person.id} />
          <button className={person.active ? "btn danger" : "btn"} disabled={lock || (person.active && (person.self || person.lastAdmin))} aria-busy={pending}>
            {person.active ? "Deactivate and sign out" : "Reactivate"}
          </button>
        </form>
      </div>

      <form action={run} className="pa-reset">
        <input type="hidden" name="op" value="reset" />
        <input type="hidden" name="userId" value={person.id} />
        <b>Reset access</b>
        <p className="small mute">
          Issues a new temporary password, turns off their two-factor so they enrol again, deletes their recovery codes and signs them out
          everywhere. Use it when someone loses their phone or leaves a device behind.
        </p>
        <label className="check">
          <input type="checkbox" name="confirm" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={person.self || lock} />
          I&apos;ve confirmed who is asking, in person or by phone
        </label>
        <div>
          <button className="btn danger" disabled={!confirm || person.self || lock} aria-busy={pending}>
            {pending ? "Working…" : "Reset access"}
          </button>
        </div>
      </form>
    </div>
  );
}
