"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowsClockwise, Copy, Fingerprint, SignOut } from "@phosphor-icons/react";
import { regenerateRecoveryCodesAction, signOutOtherDevicesAction } from "@/lib/actions/users";
import { ConfirmSubmit, NextHint, notify, useFeedback } from "@/components/feedback";

export function RecoveryCodes({ fresh }: { fresh: boolean }) {
  const [state, run] = useActionState(regenerateRecoveryCodesAction, undefined);
  useFeedback(state);

  if (state?.codes) {
    const codes = state.codes;
    const copyAll = async () => {
      try {
        await navigator.clipboard.writeText(codes.join("\n"));
        notify.success("Backup codes copied", { description: "Paste them into your password manager or another safe place now." });
      } catch {
        notify.error("Couldn't copy automatically. Select the codes and copy them by hand.");
      }
    };
    return (
      <div className="stack ac-codes">
        <p className="msg ok" role="status">
          <span>
            <b>{state.ok}</b> {state.next}
          </span>
        </p>
        <p className="small">
          Save these somewhere safe, like your password manager. Each code works once, in place of a phone code. They won&apos;t be shown
          again.
        </p>
        <div className="codes">
          {codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <div>
          <button type="button" className="btn" onClick={copyAll}>
            <Copy size={16} weight="duotone" aria-hidden />
            Copy all codes
          </button>
        </div>
      </div>
    );
  }

  if (!fresh) {
    return (
      <div>
        <Link
          className="btn"
          href={`/step-up?next=${encodeURIComponent("/account#backup-codes")}&why=${encodeURIComponent("Making new backup codes")}`}
        >
          <Fingerprint size={16} weight="duotone" aria-hidden />
          Make new backup codes
        </Link>
        <NextHint>You&apos;ll be asked for a code from your phone first (to confirm it&apos;s you), then brought back here.</NextHint>
      </div>
    );
  }

  return (
    <form action={run} className="stack">
      {state?.error && (
        <p className="msg error" role="alert">
          {state.error}
        </p>
      )}
      <div>
        <ConfirmSubmit
          tone="normal"
          className="btn dark"
          title="Make new backup codes?"
          confirmLabel="Yes, make new codes"
          pendingText="Making codes…"
          body={
            <>
              <p>You&apos;ll get 10 new codes, shown once. Have your password manager or a safe place ready to save them.</p>
              <ul>
                <li>Your old backup codes stop working straight away, including any you printed.</li>
                <li>Your phone sign-in keeps working as before.</li>
                <li>This is written to the activity record.</li>
              </ul>
            </>
          }
        >
          <ArrowsClockwise size={16} weight="duotone" aria-hidden />
          Make new backup codes
        </ConfirmSubmit>
      </div>
      <NextHint>Your old codes stop working the moment new ones are made.</NextHint>
    </form>
  );
}

export function SignOutOthers({ others }: { others: number }) {
  const [state, run] = useActionState(signOutOtherDevicesAction, undefined);
  useFeedback(state);
  return (
    <form action={run} className="stack">
      <ConfirmSubmit
        className="btn danger block"
        disabled={others === 0}
        title={`Sign out ${others === 1 ? "your other device" : `your ${others} other devices`}?`}
        confirmLabel="Yes, sign them out"
        pendingText="Signing out…"
        body={
          <>
            <p>Use this if you left the CRM open somewhere, or lost a laptop or phone.</p>
            <ul>
              <li>This device stays signed in.</li>
              <li>Anyone using the others must sign in again with your password and a phone code.</li>
              <li>Nothing you&apos;ve saved is lost.</li>
            </ul>
          </>
        }
      >
        <SignOut size={16} weight="duotone" aria-hidden />
        {others === 0 ? "Sign out other devices" : `Sign out ${others} other device${others === 1 ? "" : "s"}`}
      </ConfirmSubmit>
      {others === 0 ? (
        <NextHint>Nothing to do: you&apos;re only signed in on this device.</NextHint>
      ) : (
        <NextHint>This device stays signed in.</NextHint>
      )}
    </form>
  );
}
