"use client";

import { useActionState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { FormState } from "@/lib/auth/actions";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

export function Message({ state }: { state: FormState }) {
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

export function LoginForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} noValidate>
      <Message state={state} />
      <label className="field">
        <span>Work email</span>
        <input className="input" name="email" type="email" autoComplete="username" required autoFocus inputMode="email" />
      </label>
      <label className="field">
        <span>Password</span>
        <input className="input" name="password" type="password" autoComplete="current-password" required />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        {pending ? "Checking…" : "Continue"}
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
        <span>{allowRecovery ? "6-digit code or recovery code" : "6-digit code"}</span>
        <input
          className="input otp"
          name="code"
          autoComplete="one-time-code"
          inputMode={allowRecovery ? "text" : "numeric"}
          maxLength={allowRecovery ? 11 : 6}
          required
          autoFocus
        />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        {pending ? "Checking…" : cta}
      </button>
    </form>
  );
}

export function EnrolForm({ action, done }: { action: Action; done?: boolean }) {
  const [state, run, pending] = useActionState(action, undefined);
  if (done && !state?.codes) {
    return (
      <div style={{ marginTop: 18 }}>
        <a className="btn primary lg" href="/pipeline">
          Open the CRM
        </a>
      </div>
    );
  }
  if (state?.codes) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 18, maxWidth: 380 }}>
        <Message state={state} />
        <p className="hint">
          Save these recovery codes somewhere safe, like your password manager. Each works once if you lose your phone. They won&apos;t be shown
          again.
        </p>
        <div className="codes">
          {state.codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <a className="btn primary lg" href="/pipeline">
          I&apos;ve saved them — open the CRM
        </a>
      </div>
    );
  }
  return (
    <form action={run}>
      <Message state={state} />
      <label className="field">
        <span>Code from the app</span>
        <input className="input otp" name="code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} required />
      </label>
      <button className="btn primary lg" disabled={pending} aria-busy={pending}>
        {pending ? "Checking…" : "Turn on two-factor"}
      </button>
    </form>
  );
}

export function PasswordForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 380 }}>
      <Message state={state} />
      <label className="field">
        <span>Current password</span>
        <input className="input" name="current" type="password" autoComplete="current-password" required />
      </label>
      <label className="field">
        <span>New password · 12+ characters</span>
        <input className="input" name="next" type="password" autoComplete="new-password" minLength={12} required />
      </label>
      <label className="field">
        <span>New password again</span>
        <input className="input" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      </label>
      <button className="btn dark" disabled={pending} aria-busy={pending}>
        {pending ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
