"use client";

import { useActionState, useEffect, useRef, useTransition, type ReactNode } from "react";
import { X } from "lucide-react";
import { Message } from "@/components/auth-forms";
import type { FormState } from "@/lib/auth/actions";

export type Action = (s: FormState, f: FormData) => Promise<FormState>;

type FormProps = {
  action: Action;
  children?: ReactNode;
  submit: string;
  pending?: string;
  /** Extra classes for the submit button, e.g. "primary", "danger", "sm". */
  tone?: string;
  className?: string;
  /** Clear the fields after a successful save (for "add" forms). */
  resetOnOk?: boolean;
  /** Put the message under the button instead of above the fields. */
  inline?: boolean;
  onOk?: () => void;
};

/**
 * One form, three states: pending (aria-busy), error (the action's message, fields kept),
 * success (the action's message). Submits through a transition so typed values survive an error.
 * Without JavaScript the plain form action still works.
 */
export function ActionForm({ action, children, submit, pending: pendingLabel, tone = "", className, resetOnOk, inline, onOk }: FormProps) {
  const [state, run, pending] = useActionState(action, undefined);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state?.ok) return;
    if (resetOnOk) ref.current?.reset();
    onOk?.();
    // Only react to a new result object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form
      ref={ref}
      action={run}
      className={className}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      {!inline && <Message state={state} />}
      {children}
      <div className="form-actions">
        <button className={`btn ${tone}`} disabled={pending} aria-busy={pending}>
          {pending ? (pendingLabel ?? "Saving…") : submit}
        </button>
      </div>
      {inline && <Message state={state} />}
    </form>
  );
}

/** A button that opens a sheet (dialog) holding one ActionForm; the sheet closes on success. */
export function SheetForm({
  trigger,
  triggerTone = "sm",
  title,
  intro,
  ...form
}: FormProps & { trigger: ReactNode; triggerTone?: string; title: string; intro?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={`btn ${triggerTone}`} onClick={() => dialog.current?.showModal()}>
        {trigger}
      </button>
      <dialog ref={dialog} className="sheet" aria-label={title}>
        <div className="sheet-h">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
        <div className="sheet-b">
          {intro && <p className="mute small sheet-intro">{intro}</p>}
          <ActionForm {...form} className={`sheet-form ${form.className ?? ""}`} onOk={() => dialog.current?.close()} />
        </div>
      </dialog>
    </>
  );
}
