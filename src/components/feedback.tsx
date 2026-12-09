"use client";

import { useEffect, useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Toaster, toast } from "sonner";
import { CheckCircle, WarningCircle, Info, Warning, CircleNotch } from "@phosphor-icons/react";

/**
 * Feedback kit. Every action a person takes gets a visible answer:
 *  - the button shows it's working ("Saving…"),
 *  - a pop-up says what happened in plain words (and what happens next),
 *  - risky actions ask first and say exactly what will change.
 */

export function FeedbackToaster() {
  return (
    <Toaster
      position="bottom-right"
      closeButton
      duration={6000}
      visibleToasts={4}
      icons={{
        success: <CheckCircle size={20} weight="fill" color="var(--ok)" />,
        error: <WarningCircle size={20} weight="fill" color="var(--red)" />,
        info: <Info size={20} weight="fill" color="var(--l-grc)" />,
        warning: <Warning size={20} weight="fill" color="var(--amber)" />,
      }}
      toastOptions={{ className: "dg-toast" }}
    />
  );
}

export type ActionResult = { error?: string; ok?: string; next?: string } | undefined | null;

/**
 * Pops a toast whenever a server action returns. Pass the state from useActionState.
 * `ok` → success with optional `next` ("What happens next: …"); `error` → error.
 */
export function useFeedback(state: ActionResult) {
  const last = useRef<ActionResult>(undefined);
  useEffect(() => {
    if (!state || state === last.current) return;
    last.current = state;
    if (state.error) toast.error(state.error);
    else if (state.ok) toast.success(state.ok, state.next ? { description: state.next } : undefined);
  }, [state]);
}

/** Same as useFeedback, as a component, for places that can't call hooks. */
export function Feedback({ state }: { state: ActionResult }) {
  useFeedback(state);
  return null;
}

export const notify = toast;

/** A submit button that shows progress and can't be double-clicked. */
export function SubmitButton({
  children,
  pendingText = "Saving…",
  className = "btn primary",
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} aria-busy={pending} {...rest}>
      {pending ? (
        <>
          <CircleNotch size={16} className="spin" aria-hidden />
          {pendingText}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Ask before doing something that's hard to undo. Place inside the <form> it submits.
 * The dialog says, in plain words, what will happen; the form only submits on "Yes".
 */
export function ConfirmSubmit({
  children,
  title,
  body,
  confirmLabel,
  tone = "danger",
  className,
  disabled,
  pendingText = "Working…",
}: {
  children: React.ReactNode;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  tone?: "danger" | "normal";
  className?: string;
  disabled?: boolean;
  pendingText?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { pending } = useFormStatus();
  useEffect(() => {
    if (!pending) ref.current?.close();
  }, [pending]);
  return (
    <>
      <button
        type="button"
        className={className ?? (tone === "danger" ? "btn danger" : "btn primary")}
        disabled={disabled || pending}
        aria-busy={pending}
        onClick={() => ref.current?.showModal()}
      >
        {pending ? pendingText : children}
      </button>
      <dialog ref={ref} className="sheet confirm" aria-labelledby={titleId}>
        <div className="confirm-body">
          <span className={`confirm-icon ${tone}`} aria-hidden>
            {tone === "danger" ? <Warning size={26} weight="duotone" /> : <Info size={26} weight="duotone" />}
          </span>
          <div>
            <h2 id={titleId}>{title}</h2>
            <div className="confirm-text">{body}</div>
          </div>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()} autoFocus>
            No, go back
          </button>
          <button type="submit" className={tone === "danger" ? "btn danger-solid" : "btn primary"} disabled={pending} aria-busy={pending}>
            {pending ? pendingText : confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}

/** A short "what happens when I press this" line under a button. */
export function NextHint({ children }: { children: React.ReactNode }) {
  return <p className="next-hint">{children}</p>;
}

/**
 * For actions that redirect (so useActionState never sees a result): redirect to
 * `…?flash=<key>` and render <FlashFromUrl messages={{ key: { ok, next } }} /> on the target page.
 * It shows the toast once and removes `flash` from the address bar.
 */
export function FlashFromUrl({ messages }: { messages: Record<string, { ok?: string; error?: string; next?: string }> }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const key = url.searchParams.get("flash");
    if (!key) return;
    const m = messages[key];
    if (m?.error) toast.error(m.error);
    else if (m?.ok) toast.success(m.ok, m.next ? { description: m.next } : undefined);
    url.searchParams.delete("flash");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [messages]);
  return null;
}
