/**
 * Redirect and message guards shared by pages and actions (no I/O, safe anywhere).
 */

/**
 * Only same-site paths survive. Rejects "//evil.com", "/\evil.com", "/%5Cevil.com", "/%09/evil.com",
 * control characters and anything whose resolved origin isn't ours. Returns pathname + search + hash.
 */
export function safeNext(p: unknown, fallback = "/pipeline"): string {
  const s = typeof p === "string" ? p : "";
  if (s.length > 300) return fallback;
  let decoded = s;
  try {
    decoded = decodeURIComponent(s);
  } catch {
    return fallback;
  }
  const SAFE = /^\/(?![/\\])[^\\\s\u0000-\u001f\u007f]*$/;
  for (const v of [s, decoded]) {
    if (!SAFE.test(v)) return fallback;
    // No "." or ".." path segments: URL parsing would collapse "/.//evil.com" into "//evil.com".
    if (/(^|\/)\.{1,2}(\/|$|\?|#)/.test(v)) return fallback;
  }
  try {
    const base = "http://same.invalid";
    const u = new URL(s, base);
    if (u.origin !== base) return fallback;
    const out = u.pathname + u.search + u.hash;
    // Check what we return, not only what came in.
    return SAFE.test(out) ? out : fallback;
  } catch {
    return fallback;
  }
}

/** The only reasons the "Confirm it's you" page will show. Anything else shows a neutral line. */
const STEP_UP_REASONS: Record<string, string> = {
  "Making new backup codes": "Making new backup codes",
  "Overriding a gate": "Overriding a safety check",
  "Managing people and access": "Managing people and access",
  "Adding a person": "Adding a person",
  "Changing someone's access": "Changing someone's access",
  "Ending a session": "Ending a session",
  "Signing someone out everywhere": "Signing someone out everywhere",
  "Exporting the audit log": "Downloading the activity record",
  "approve-discount": "Approving a big discount",
};

export function stepUpReason(why: unknown): string | null {
  return typeof why === "string" && Object.hasOwn(STEP_UP_REASONS, why) ? STEP_UP_REASONS[why] : null;
}
