"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { regenerateRecoveryCodesAction } from "@/lib/actions/users";

export function RecoveryCodes({ fresh }: { fresh: boolean }) {
  const [state, run, pending] = useActionState(regenerateRecoveryCodesAction, undefined);

  if (state?.codes) {
    return (
      <div className="stack ac-codes">
        <p className="msg ok" role="status">
          <CheckCircle2 aria-hidden />
          {state.ok}
        </p>
        <p className="small">Save these somewhere safe, like your password manager. Each works once. They won&apos;t be shown again.</p>
        <div className="codes">
          {state.codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
      </div>
    );
  }

  if (!fresh) {
    return (
      <Link
        className="btn"
        href={`/step-up?next=${encodeURIComponent("/account#two-factor")}&why=${encodeURIComponent("Regenerating recovery codes")}`}
      >
        <RefreshCw strokeWidth={1.75} aria-hidden />
        Regenerate recovery codes
      </Link>
    );
  }

  return (
    <form action={run} className="stack">
      {state?.error && (
        <p className="msg error" role="alert">
          <AlertCircle aria-hidden />
          {state.error}
        </p>
      )}
      <p className="small mute">Your old codes stop working the moment new ones are made.</p>
      <div>
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          <RefreshCw strokeWidth={1.75} aria-hidden />
          {pending ? "Making codes…" : "Regenerate recovery codes"}
        </button>
      </div>
    </form>
  );
}
