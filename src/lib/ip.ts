/**
 * The visitor's IP address, from headers we can trust.
 *
 * - On Vercel (VERCEL=1): `x-vercel-forwarded-for` / `x-real-ip`, which Vercel's edge sets itself.
 * - Behind your own reverse proxy that overwrites X-Forwarded-For: set CRM_TRUST_PROXY=1.
 * - Otherwise (office network, `next start` with no proxy): the client could type any of these
 *   headers, so we don't believe them and every visitor shares one bucket ("direct"). That keeps
 *   rate limits safe (they can't be dodged by inventing addresses) at the cost of being shared.
 */
export function clientIpFrom(h: Headers): string {
  const first = (v: string | null) => (v ?? "").split(",")[0].trim();
  let ip = "";
  if (process.env.VERCEL === "1") ip = first(h.get("x-vercel-forwarded-for")) || first(h.get("x-real-ip")) || first(h.get("x-forwarded-for"));
  else if (process.env.CRM_TRUST_PROXY === "1") ip = first(h.get("x-forwarded-for")) || first(h.get("x-real-ip"));
  ip = ip.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 45);
  return ip || "direct";
}
