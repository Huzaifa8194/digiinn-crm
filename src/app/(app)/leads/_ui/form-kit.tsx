"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react";
import { Message } from "@/components/auth-forms";
import { ConfirmSubmit, NextHint, SubmitButton, useFeedback, type ActionResult } from "@/components/feedback";

export type Action = (s: ActionResult, f: FormData) => Promise<ActionResult>;

type Confirm = { title: string; body: ReactNode; confirmLabel: string; tone?: "danger" | "normal" };

type FormProps = {
  action: Action;
  children?: ReactNode;
  /** What the button does, in words ("Save next step"). */
  submit: ReactNode;
  pending?: string;
  /** Extra classes for the submit button, e.g. "primary", "danger", "sm". */
  tone?: string;
  className?: string;
  /** Clear the fields after a successful save (for "add" forms). */
  resetOnOk?: boolean;
  /** Put the message under the button instead of above the fields. */
  inline?: boolean;
  /** Ask first: the button opens a dialog that says what will happen. */
  confirm?: Confirm;
  /** One short line under the button saying what happens when it's pressed. */
  hint?: ReactNode;
  onOk?: () => void;
};

/** Puts back what the person typed after React resets the form, so an error never wipes their work. */
function restore(form: HTMLFormElement, data: FormData) {
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) || !el.name) continue;
    const vals = data.getAll(el.name).map(String);
    if (el instanceof HTMLInputElement) {
      if (el.type === "hidden" || el.type === "file" || el.type === "submit" || el.type === "button") continue;
      if (el.type === "checkbox" || el.type === "radio") {
        if (!el.disabled) el.checked = vals.includes(el.value);
        continue;
      }
    }
    if (vals.length) el.value = vals[0];
  }
}

/**
 * One form with complete feedback: the button shows progress and can't be double-pressed,
 * a toast says what happened and what happens next, the same message stays inline for screen
 * readers, and typed values survive an error. Risky forms pass `confirm` to ask first.
 * Without JavaScript the plain form action still works.
 */
export function ActionForm({ action, children, submit, pending: pendingLabel, tone = "", className, resetOnOk, inline, confirm, hint, onOk }: FormProps) {
  const [state, run] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const typed = useRef<FormData | null>(null);
  useFeedback(state);

  useEffect(() => {
    if (!state) return;
    if (state.error) {
      if (ref.current && typed.current) restore(ref.current, typed.current);
      return;
    }
    if (state.ok) {
      // React clears the form after every action; edit forms keep what was saved.
      if (!resetOnOk && ref.current && typed.current) restore(ref.current, typed.current);
      onOk?.();
    }
    // Only react to a new result object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const cls = `btn ${tone}`.trim();
  return (
    <form
      ref={ref}
      action={run}
      className={className}
      onSubmit={(e) => {
        typed.current = new FormData(e.currentTarget);
      }}
    >
      {!inline && <Message state={state ?? undefined} />}
      {children}
      <div className="form-actions">
        {confirm ? (
          <ConfirmSubmit title={confirm.title} body={confirm.body} confirmLabel={confirm.confirmLabel} tone={confirm.tone} className={cls} pendingText={pendingLabel}>
            {submit}
          </ConfirmSubmit>
        ) : (
          <SubmitButton className={cls} pendingText={pendingLabel}>
            {submit}
          </SubmitButton>
        )}
      </div>
      {hint && <NextHint>{hint}</NextHint>}
      {inline && <Message state={state ?? undefined} />}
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
            <XIcon size={16} aria-hidden />
          </button>
        </div>
        <div className="sheet-b">
          {intro && <p className="sheet-intro">{intro}</p>}
          <ActionForm {...form} className={`sheet-form ${form.className ?? ""}`} onOk={() => dialog.current?.close()} />
        </div>
      </dialog>
    </>
  );
}
