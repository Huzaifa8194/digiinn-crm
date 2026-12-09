# Security model

The CRM holds client scopes, contacts and findings summaries for a security company. It must not become the breach.

## Accounts and sign-in
- Per-user accounts; roles `admin`, `sales`, `delivery`. Checked on the server in every page **and** every action (`src/lib/auth/rbac.ts`); the navigation only mirrors it.
- Passwords: Argon2id (m=19 MiB, t=2, p=1), 12–128 characters, common-password list, no email in the password. No email resets: an admin resets access, which clears 2FA and ends all sessions.
- 2FA (TOTP) is mandatory and enrolled at first sign-in. The secret is encrypted with AES-256-GCM under `CRM_ENC_KEY`; each time-step is accepted once (no replay). Ten single-use recovery codes, stored as SHA-256 hashes.
- Step-up (a fresh TOTP code, valid 10 minutes) for exports, gate overrides and user/role management.
- Lockout: after 5 failures per account, exponential lock (1, 2, 4 … 60 min). Rate limits per IP and per account, stored in Postgres so they hold across Vercel instances. Unknown emails cost the same time as known ones.

## Sessions
- Opaque 256-bit token in the cookie; only its SHA-256 is stored. 30-minute idle and 12-hour absolute timeout; rotated when 2FA passes; revocable per session or per user.
- Cookie: `HttpOnly`, `SameSite=Strict`, and on HTTPS `__Host-` + `Secure`.

## Audit
- `audit_log` is append-only (a trigger blocks UPDATE, DELETE and TRUNCATE) and hash-chained; Watchtower verifies the chain.
- Logged: sign-ins and failures, 2FA events, step-ups, exports, findings views, gate overrides, role and user changes, and every record change (field names only, never sensitive values).
- On Neon also run: `REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM <app_role>;` and use a separate role for migrations.

## What is never stored
Client credentials or VPN details (only "held in vault X"), exploit evidence, raw findings, report files, screenshots, CNIC or card numbers. Findings are one-line summaries with severity and status; the report stays in the reporting tool and the CRM keeps a reference.

## Browser hardening
Nonce-based CSP with `strict-dynamic`, no third-party scripts, fonts or images; `frame-ancestors 'none'`; `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, COOP/CORP, a locked-down `Permissions-Policy`, HSTS in production; `Cache-Control: no-store` on pages.

## Website lead intake
`POST /api/intake` accepts leads only with an HMAC-SHA256 signature over timestamp + body (`CRM_INTAKE_SECRET`), a ±5-minute timestamp window, a 20 KB body cap and per-IP rate limits. See docs/INTAKE.md.

## Backups (production)
Neon point-in-time restore, plus a nightly encrypted `pg_dump` stored offsite; test a restore every quarter. Rotate `CRM_ENC_KEY`-protected secrets and the intake secret when staff leave.

## Known trade-offs
- `style-src 'unsafe-inline'`: React writes style attributes; inline styles can't execute script.
- Plain-HTTP LAN mode (non-`Secure` cookie) is for the trusted office network during the pilot only.

## Hardening pass (2026-12-09)

Sources used: OWASP ASVS 5.0 (Level 2, Level 3 for admin step-up and logging), OWASP Top 10:2025, OWASP cheat sheets (authentication, session, MFA, password storage, CSRF, HTTP headers), NIST SP 800-63B Rev 4, Next.js data-security and CSP guidance and its 2026 advisories, Vercel request-header and firewall docs, RFC 9116; review methods from Trail of Bits' security skills and Anthropic's claude-code-security-review.

- **Sign-in:** locked and deactivated accounts get the same message and the same hashing work as a wrong password (no account enumeration). Wrong passwords are limited per device, per account-from-device and per account overall, and never lock the account, so nobody can lock a colleague out on purpose.
- **Phone codes:** a code or backup code is spent in one atomic database step (no double use by racing). Five wrong codes lock the account for 5–60 minutes and end the half-signed-in session. Each new sign-in before enrolment gets a fresh setup secret.
- **Step-up:** only a fresh TOTP code counts; rotating a session (e.g. after a password change) never grants it. The `next` address is checked as a same-site path before and after URL parsing (blocks `//`, `/\`, encoded and dot-segment tricks), and the reason shown comes from a fixed list.
- **Passwords:** NFC-normalised; new passwords are checked against Have I Been Pwned with k-anonymity (only 5 hex characters of a SHA-1 leave the server, with response padding). Password changes are rate-limited and rotate the session.
- **Forced password change** is enforced by `requireUser()` on the server for every page, action and the export route (no longer by a request header).
- **Proxy:** runs on every request including prefetches; only GET/HEAD/POST/OPTIONS are accepted; internal headers are always overwritten; CSP adds `report-uri`/`report-to` (violations land in the activity record), `frame-src`, `worker-src`, `manifest-src`, `media-src`; `upgrade-insecure-requests` only over HTTPS; `Clear-Site-Data: "cache"` after sign-out.
- **Headers:** add `Origin-Agent-Cluster`, `X-Permitted-Cross-Domain-Policies: none`, `X-DNS-Prefetch-Control: off`, `X-Robots-Tag: noindex`, a wider `Permissions-Policy` (adds `browsing-topics=()` and disables unused device APIs); `robots.txt` disallows everything; `/.well-known/security.txt` (RFC 9116).
- **Client IP:** taken from Vercel's own headers on Vercel, or from `X-Forwarded-For` only with `CRM_TRUST_PROXY=1`; otherwise not trusted.
- **Intake API:** each signature is accepted once (replay protection, 409 on a repeat); `CRM_INTAKE_SECRET_PREVIOUS` allows key rotation without downtime.
- **Visibility:** Renewals shows security-problem items only to admins and that client's project team (never to Sales); accepted handover forms only to admins and the project team; Team schedule hides other projects' client names; handover accept/reject and discount approval are race-safe; approving a big discount needs step-up; audit export also requires same-origin (Fetch Metadata).
- **Platform:** Next.js 16.5.1 (latest security fixes); `npm audit` 0 vulnerabilities (a dev-only esbuild advisory fixed by override); proxy body buffering capped at 300 KB and server-action bodies at 256 KB; browser source maps off; AES-GCM decrypt checks IV/tag length; audit chain verification bounded to the latest 5,000 entries; rate-limit table self-cleans; secret scan of git history clean.

### Settings only you can change (Vercel / Neon)
- Vercel → Firewall: turn on Bot Protection (managed ruleset) and add a rate-limit rule for `/login` and `/api/intake`.
- Vercel → Deployment Protection: Standard Protection (Vercel Authentication) for preview deployments.
- Vercel env: mark every secret Sensitive; use a separate Neon branch for previews.
- Neon: run `scripts/neon-roles.sql` so the app uses the least-privilege `crm_app` role; keep point-in-time restore on.
