"use client";

import { useActionState } from "react";
import { DownloadSimple, SignOut, X } from "@phosphor-icons/react";
import { endSessionAction, signOutEverywhereAction, type SimpleState } from "@/lib/actions/users";
import { ConfirmSubmit, notify } from "@/components/feedback";

/**
 * Toast straight from the action's result. The row holding the form disappears once the session
 * ends, so an effect-based toast (useFeedback) would never get to run.
 */
function withToast(fn: (s: SimpleState, f: FormData) => Promise<SimpleState>) {
  return async (s: SimpleState, f: FormData): Promise<SimpleState> => {
    const r = await fn(s, f);
    if (r?.error) notify.error(r.error);
    else if (r?.ok) notify.success(r.ok, r.next ? { description: r.next } : undefined);
    return r;
  };
}
const endWithToast = withToast(endSessionAction);
const everywhereWithToast = withToast(signOutEverywhereAction);

/** End one signed-in device. Asks first, then toasts the result. */
export function EndSessionForm({ sessionId, name, device }: { sessionId: string; name: string; device: string }) {
  const [state, run] = useActionState(endWithToast, undefined);
  return (
    <form action={run} className="wt-inline">
      <input type="hidden" name="sessionId" value={sessionId} />
      <ConfirmSubmit
        className="btn sm"
        title={`Sign ${name} out of this device?`}
        confirmLabel="Yes, sign out this device"
        pendingText="Signing out…"
        body={
          <>
            <p>
              {name} is signed out of <b>{device}</b> straight away. Their other devices stay signed in.
            </p>
            <ul>
              <li>Anyone using that device must sign in again with the password and a phone code.</li>
              <li>Nothing they&apos;ve saved is lost.</li>
              <li>This is written to the activity record.</li>
            </ul>
          </>
        }
      >
        <X size={14} weight="bold" aria-hidden />
        End session
      </ConfirmSubmit>
      {state?.error && (
        <span className="sr-only" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/** Sign one person out of every device. */
export function SignOutEverywhereForm({ userId, name, count }: { userId: string; name: string; count: number }) {
  const [state, run] = useActionState(everywhereWithToast, undefined);
  return (
    <form action={run} className="wt-inline">
      <input type="hidden" name="userId" value={userId} />
      <ConfirmSubmit
        className="btn sm danger"
        title={`Sign ${name} out everywhere?`}
        confirmLabel={`Yes, sign ${name} out everywhere`}
        pendingText="Signing out…"
        body={
          <>
            <p>
              {name} is signed out of {count === 1 ? "their device" : `all ${count} devices`} at once. Use this if a laptop or phone is lost,
              or something looks wrong.
            </p>
            <ul>
              <li>They must sign in again with their password and a phone code.</li>
              <li>Their account stays on and nothing they&apos;ve saved is lost.</li>
              <li>This is written to the activity record.</li>
            </ul>
          </>
        }
      >
        <SignOut size={14} weight="duotone" aria-hidden />
        Sign out everywhere{count > 1 ? ` (${count})` : ""}
      </ConfirmSubmit>
      {state?.error && (
        <span className="sr-only" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}

/**
 * Download the activity record as a spreadsheet file (CSV). A plain GET to the export route,
 * which re-checks admin, a fresh "Confirm it's you" and the rate limit on every call.
 */
export function ExportForm({
  filters,
  filtered,
  cap,
  fresh,
}: {
  filters: Record<string, string>;
  filtered: boolean;
  cap: number;
  fresh: boolean;
}) {
  return (
    <form
      method="get"
      action="/watchtower/export"
      className="wt-export"
      onSubmit={(e) => {
        e.currentTarget.querySelectorAll("dialog").forEach((d) => d.close());
        if (fresh) notify.success("Your download is starting.", { description: "What happens next: the file lands in your Downloads folder. This export is now in the activity record." });
      }}
    >
      {Object.entries(filters).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <ConfirmSubmit
        tone="normal"
        className="btn dark"
        title="Download the activity record?"
        confirmLabel={fresh ? "Yes, download the file" : "Yes, confirm it's me first"}
        body={
          <>
            <p>
              This makes a spreadsheet file (CSV) of {filtered ? "the entries that match your filters" : "every entry"}, up to{" "}
              {cap.toLocaleString("en-GB")} rows.
            </p>
            <ul>
              <li>It includes names, email addresses, internet addresses and client-sensitive details. Keep it on a work device and delete it when done.</li>
              <li>The download itself is written to the activity record permanently, with your name.</li>
              {!fresh && <li>You&apos;ll be asked for a fresh code from your phone first, then brought back here.</li>}
            </ul>
          </>
        }
      >
        <DownloadSimple size={16} weight="duotone" aria-hidden />
        Download activity record
      </ConfirmSubmit>
    </form>
  );
}
