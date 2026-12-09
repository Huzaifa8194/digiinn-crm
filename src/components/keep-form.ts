"use client";

import { useActionState, useLayoutEffect, useRef } from "react";

/**
 * Put what the person typed back into a form. React 19 resets a form after its action runs,
 * so without this an error (or a save on an edit form) wipes everything they typed.
 * Handles repeated names (line items), checkboxes and radios; never puts passwords back.
 */
export function restoreForm(form: HTMLFormElement, fd: FormData) {
  const seen: Record<string, number> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
    if (!el.name || el.disabled) continue;
    if (el instanceof HTMLInputElement) {
      if (["hidden", "submit", "button", "file", "password", "reset", "image"].includes(el.type)) continue;
      if (el.type === "checkbox" || el.type === "radio") {
        el.checked = fd.getAll(el.name).map(String).includes(el.value);
        continue;
      }
    }
    const all = fd.getAll(el.name).map(String);
    const i = seen[el.name] ?? 0;
    seen[el.name] = i + 1;
    if (i < all.length && el.value !== all[i]) el.value = all[i];
  }
}

type Result = { error?: string } | undefined | null;

/**
 * useActionState that keeps the person's typing.
 * keep: "error" (default) puts it back after an error, so add forms still clear after a successful save;
 * "always" for edit forms, which should keep showing what was just saved.
 * Attach the returned ref to the <form>.
 */
export function useKeptAction<S extends Result>(action: (prev: Awaited<S>, fd: FormData) => Promise<S>, keep: "error" | "always" = "error") {
  const sent = useRef<FormData | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState<S, FormData>(async (prev, fd) => {
    sent.current = fd;
    return action(prev, fd);
  }, undefined as Awaited<S>);
  useLayoutEffect(() => {
    if (!state || !ref.current || !sent.current) return;
    if (keep === "always" || state.error) restoreForm(ref.current, sent.current);
  }, [state, keep]);
  return [state, run, pending, ref] as const;
}
