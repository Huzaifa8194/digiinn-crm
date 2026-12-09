/**
 * RFC 9116 security.txt: tells security researchers how to report a problem.
 * Contact points at the company's public contact page; Expires is always ~1 year ahead.
 */
export const dynamic = "force-dynamic";

export function GET() {
  // Fixed canonical address (never built from the request's Host header).
  const origin = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://digiinn-crm.vercel.app";
  const expires = new Date(Date.now() + 365 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, ".000Z");
  const body = [
    "Contact: https://www.digiinn360.com/contact/",
    `Expires: ${expires}`,
    "Preferred-Languages: en",
    `Canonical: ${origin}/.well-known/security.txt`,
    "Policy: Please report vulnerabilities privately through the contact page. Do not access, change or delete data that isn't yours.",
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
}
