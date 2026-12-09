import { NextResponse, type NextRequest } from "next/server";

/** Paths anyone may reach without a session. Everything else needs one (checked again on the server). */
const PUBLIC = ["/login", "/api/intake", "/api/csp-report", "/robots.txt", "/.well-known/security.txt"];

/** The only HTTP methods this app answers. TRACE/PUT/DELETE/PATCH etc. get 405. */
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "OPTIONS"]);

/**
 * Runs on EVERY request (prefetches included, so no request can skip it):
 * 1. Rejects unexpected HTTP methods.
 * 2. Optimistic redirect to /login when there is no session cookie. The real check
 *    (session row, MFA, role) happens on the server in every page and action.
 * 3. Strict, nonce-based CSP with violation reporting, plus no-store caching and no-index.
 * 4. Overwrites the internal x-crm-path / x-nonce headers so a client can never supply them.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!ALLOWED_METHODS.has(request.method)) {
    return new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD, POST, OPTIONS" } });
  }

  const hasSession = request.cookies.has("__Host-dg_session") || request.cookies.has("dg_session");
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (!hasSession && !isPublic && !pathname.startsWith("/enroll")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const isDev = process.env.NODE_ENV === "development";
  const isHttps = request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // React writes style attributes; inline styles can't run script, so this is the accepted trade.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "media-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Violations are sent to our own endpoint and recorded in the activity record.
    "report-uri /api/csp-report",
    "report-to csp",
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-crm-path", pathname);
  requestHeaders.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Reporting-Endpoints", 'csp="/api/csp-report"');
  res.headers.set("Cache-Control", "no-store, max-age=0");
  // Right after sign-out, tell the browser to drop anything it cached from this site.
  if (pathname === "/login" && request.nextUrl.searchParams.get("bye") === "1") res.headers.set("Clear-Site-Data", '"cache"');
  return res;
}

export const config = {
  // No `missing` conditions: prefetch requests go through the proxy too.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
