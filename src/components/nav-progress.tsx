"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * A thin gold bar along the top the moment a link inside the CRM is clicked, finishing when the
 * new page is on screen. It answers "did my click do anything?" before the page has loaded.
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const key = `${path}?${search.toString()}`;
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  // When the address changes, a running bar finishes and fades out.
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    if (status === "busy") setStatus("done");
  }
  const current = useRef(key);
  useEffect(() => {
    current.current = key;
  }, [key]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (`${url.pathname}?${url.searchParams.toString()}` === current.current) return; // same page, or a #hash
      setStatus("busy");
    };
    // Capture phase: Next.js links cancel the default click before a bubbling listener would see it.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return <div className={`nav-progress ${status}`} aria-hidden />;
}
