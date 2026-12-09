"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Question, X, LockSimple } from "@phosphor-icons/react";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";

/* ---------------- persisted "hide this help" flags ---------------- */

const listeners = new Set<() => void>();
const read = (key: string) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const write = (key: string, v: boolean) => {
  try {
    if (v) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {}
  listeners.forEach((l) => l());
};
function useFlag(key: string): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => read(key),
    () => false,
  );
  return [v, (x) => write(key, x)];
}

/**
 * The interactive frame of a page guide (hide / show, remembered per person).
 * Use <PageGuide> from "@/components/help"; it renders the points on the server.
 */
export function GuideFrame({
  id,
  title,
  art,
  children,
  compact,
}: {
  id: string;
  title: string;
  art: React.ReactNode;
  children: React.ReactNode;
  compact?: boolean;
}) {
  const [hidden, setHidden] = useFlag(`dg-help:${id}`);
  if (hidden) {
    return (
      <button type="button" className="guide-chip" onClick={() => setHidden(false)}>
        <Question size={16} weight="duotone" aria-hidden />
        How this page works
      </button>
    );
  }
  return (
    <section className={`guide-card${compact ? " compact" : ""}`} aria-label={`About this page: ${title}`}>
      <div className="guide-art" aria-hidden>
        {art}
      </div>
      <div className="guide-body">{children}</div>
      <button type="button" className="guide-close" onClick={() => setHidden(true)}>
        Got it, hide this
        <X size={14} aria-hidden />
      </button>
    </section>
  );
}

/**
 * A word with a plain-language explanation. Tap or focus it to read what it means.
 * <Term k="handover" /> or <Term k="handover">handed over</Term>
 */
export function Term({ k, children }: { k: GlossaryKey; children?: React.ReactNode }) {
  const g = GLOSSARY[k];
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <span className="term" ref={ref}>
      <button type="button" className="term-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {children ?? g.word}
        <Question size={12} weight="bold" aria-hidden />
      </button>
      <span id={id} role="status" className="term-pop" hidden={!open}>
        {open && (
          <>
            <b>{g.word}</b>
            {g.plain}
          </>
        )}
      </span>
    </span>
  );
}

/** Small "Who can see this" note for sensitive panels. */
export function Visibility({ children }: { children: React.ReactNode }) {
  return (
    <span className="visibility">
      <LockSimple size={12} weight="fill" aria-hidden />
      {children}
    </span>
  );
}
