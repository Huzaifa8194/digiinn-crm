"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveBarPrefs } from "@/lib/actions/prefs";
import { appAttrs, type BarPrefs } from "@/lib/bar";

type PrefsCtx = { prefs: BarPrefs; update: (patch: Partial<BarPrefs>) => void; saving: boolean; role: string };
const Ctx = createContext<PrefsCtx | null>(null);

/**
 * One copy of the person's settings for the whole app (theme, top bar, pet, notes), so the bar,
 * the notes drawer and the theme never disagree. Changes apply at once and save half a second later.
 */
export function PrefsProvider({ initial, role, children }: { initial: BarPrefs; role: string; children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<BarPrefs>(initial);
  const latest = useRef(initial);
  const timer = useRef<number | null>(null);
  const [saving, start] = useTransition();

  const update = useCallback((patch: Partial<BarPrefs>) => {
    latest.current = { ...latest.current, ...patch };
    setPrefs(latest.current);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () =>
        start(async () => {
          const r = await saveBarPrefs(latest.current);
          if (r.error) toast.error(r.error);
        }),
      500,
    );
  }, []);

  // The look applies to the whole app the moment it's picked.
  useEffect(() => {
    const app = document.querySelector<HTMLElement>(".app");
    if (!app) return;
    for (const [k, v] of Object.entries(appAttrs(prefs))) {
      if (v === undefined) app.removeAttribute(k);
      else app.setAttribute(k, v);
    }
  }, [prefs]);

  const value = useMemo(() => ({ prefs, update, saving, role }), [prefs, update, saving, role]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): PrefsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePrefs needs <PrefsProvider>");
  return c;
}
