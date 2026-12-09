"use client";

import { useActionState, useState } from "react";
import { useKeptAction } from "@/components/keep-form";
import { WarningCircle, CheckCircle, Eye, EyeSlash, Copy, DownloadSimple, CircleNotch } from "@phosphor-icons/react";
import type { FormState } from "@/lib/auth/actions";
import { notify, useFeedback } from "./feedback";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

export function Message({ state }: { state: FormState }) {
  if (state?.error)
    return (
      <p className="msg error" role="alert">
        <WarningCircle size={18} weight="fill" aria-hidden />
        {state.error}
      </p>
    );
  if (state?.ok)
    return (
      <p className="msg ok" role="status">
        <CheckCircle size={18} weight="fill" aria-hidden />
        {state.ok}
      </p>
    );
  return null;
}

function Busy({ pending, idle, busy }: { pending: boolean; idle: React.ReactNode; busy: string }) {
  return pending ? (
    <>
      <CircleNotch size={18} className="spin" aria-hidden /> {busy}
    </>
  ) : (
    <>{idle}</>
  );
}

function PasswordInput({ name, autoComplete, minLength }: { name: string; autoComplete: string; minLength?: number }) {
  const [show, setShow] = useState(false);
  return (
    <span className="pw">
      <input className="input" name={name} type={show ? "text" : "password"} autoComplete={autoComplete} minLength={minLength} required />
      <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
        {show ? <EyeSlash size={18} /> : <Eye size={18} />}
      </button>
    </span>
  );
}

export function LoginForm({ action }: { action: Action }) {
  // Keeps the email after a wrong password; passwords are never put back.
  const [state, run, pending, ref] = useKeptAction(action);
  return (
    <form ref={ref} action={run} noValidate>
      <Message state={state} />
      <label className="field">
        <span>Work email</span>
        <input className="input" name="email" type="email" autoComplete="username" required autoFocus inputMode="email" placeholder="you@digiinn360.com" />
      </label>
      <label className="field">
        <span>Password</span>
        <PasswordInput name="password" autoComplete="current-password" />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        <Busy pending={pending} idle="Continue" busy="Checking your details…" />
      </button>
    </form>
  );
}

export function CodeForm({ action, cta, next, allowRecovery }: { action: Action; cta: string; next?: string; allowRecovery?: boolean }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run}>
      <Message state={state} />
      {next && <input type="hidden" name="next" value={next} />}
      <label className="field">
        <span>{allowRecovery ? "6-digit code (or a backup code)" : "6-digit code"}</span>
        <input
          className="input otp"
          name="code"
          autoComplete="one-time-code"
          inputMode={allowRecovery ? "text" : "numeric"}
          maxLength={allowRecovery ? 11 : 6}
          placeholder="123456"
          required
          autoFocus
        />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        <Busy pending={pending} idle={cta} busy="Checking the code…" />
      </button>
    </form>
  );
}

export function EnrolForm({ action, done }: { action: Action; done?: boolean }) {
  const [state, run, pending] = useActionState(action, undefined);
  const [saved, setSaved] = useState(false);
  if (done && !state?.codes) {
    return (
      <div style={{ marginTop: 18 }}>
        <a className="btn primary lg" href="/today">
          Open the CRM
        </a>
      </div>
    );
  }
  if (state?.codes) {
    const text = ["Digiinn360 CRM backup codes", "Each code works once if you lose your phone.", "", ...state.codes].join("\n");
    return (
      <div className="enrol-done">
        <Message state={{ ok: "Phone sign-in is on. One last step: save your backup codes." }} />
        <p className="hint">
          If you ever lose your phone, one of these codes lets you sign in once. Save them now in a safe place (a password manager, or a
          printout kept somewhere private). <b>You won&apos;t see them again.</b>
        </p>
        <div className="codes">
          {state.codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <div className="row">
          <button
            type="button"
            className="btn"
            onClick={() =>
              navigator.clipboard.writeText(text).then(
                () => notify.success("Copied. Paste them somewhere safe."),
                () => notify.error("Couldn't copy. Select the codes and copy them by hand."),
              )
            }
          >
            <Copy size={16} /> Copy codes
          </button>
          <a className="btn" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download="digiinn360-crm-backup-codes.txt" onClick={() => notify.success("Downloaded. Keep the file somewhere private.")}>
            <DownloadSimple size={16} /> Download as a file
          </a>
        </div>
        <label className="check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          I&apos;ve saved my backup codes somewhere safe
        </label>
        {saved ? (
          <a className="btn primary lg" href="/today">
            Open the CRM
          </a>
        ) : (
          <>
            <button type="button" className="btn primary lg" disabled>
              Open the CRM
            </button>
            <p className="next-hint">Tick the box above once your codes are saved.</p>
          </>
        )}
      </div>
    );
  }
  return (
    <form action={run}>
      <Message state={state} />
      <label className="field">
        <span>Step 3 · Type the 6-digit code your app shows</span>
        <input className="input otp" name="code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="123456" required />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        <Busy pending={pending} idle="Turn on phone sign-in" busy="Checking the code…" />
      </button>
    </form>
  );
}

export function PasswordForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, undefined);
  useFeedback(state);
  return (
    <form action={run} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 380 }}>
      <Message state={state} />
      <label className="field">
        <span>Current password</span>
        <PasswordInput name="current" autoComplete="current-password" />
      </label>
      <label className="field">
        <span>New password (at least 12 characters)</span>
        <PasswordInput name="next" autoComplete="new-password" minLength={12} />
      </label>
      <p className="next-hint" style={{ marginTop: -6 }}>
        Tip: a short sentence is easy to remember and hard to guess, e.g. &quot;green kettle sings at noon&quot;.
      </p>
      <label className="field">
        <span>Type the new password again</span>
        <PasswordInput name="confirm" autoComplete="new-password" minLength={12} />
      </label>
      <button className="btn dark" disabled={pending} aria-busy={pending}>
        <Busy pending={pending} idle="Change password" busy="Saving…" />
      </button>
    </form>
  );
}
