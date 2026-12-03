"use client";

import Form from "next/form";
import { useEffect } from "react";

/** A GET filter form that applies itself on change (client-side navigation); the URL stays shareable. */
export function AutoSubmitForm({ children, className, label }: { children: React.ReactNode; className?: string; label: string }) {
  return (
    <Form
      action="/pipeline"
      className={className}
      aria-label={label}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.tagName === "SELECT" || t.type === "checkbox") e.currentTarget.requestSubmit();
      }}
    >
      {children}
      <noscript>
        <button className="btn sm">Apply</button>
      </noscript>
    </Form>
  );
}

/** "/" focuses the search box from anywhere on the page (not while typing in a field). */
export function SearchHotkey({ inputId }: { inputId: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      const el = document.getElementById(inputId) as HTMLInputElement | null;
      if (!el) return;
      e.preventDefault();
      el.focus();
      el.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inputId]);
  return null;
}
