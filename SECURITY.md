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
