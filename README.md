# Digiinn360 CRM

Internal CRM for Digiinn360: every client is one thread from website lead → deal → handover → engagement → report → retest → renewal. Visual world: **The Scorecard**.

- Concept: [CONCEPT.md](CONCEPT.md) · Product facts: [PRODUCT.md](PRODUCT.md)
- Features agreed by the three-voice debate: [docs/FEATURES.md](docs/FEATURES.md)
- How screens are built: [docs/BUILD-CONVENTIONS.md](docs/BUILD-CONVENTIONS.md) and the newcomer rules in [docs/NEWCOMER-UX.md](docs/NEWCOMER-UX.md) · Security: [SECURITY.md](SECURITY.md) · Website lead intake: [docs/INTAKE.md](docs/INTAKE.md)

## Run it on the office network

```sh
npm install
npm run setup     # creates .env.local with fresh secrets (never overwrites)
npm run seed      # synthetic demo data in ./.data/pglite (server must be stopped)
npm run lan       # production build on http://<this-PC's-LAN-IP>:3360
```

For the office network use `npm run lan` (production mode). `npm run dev` is for development on this PC only: the dev server exposes debugging tools and loosens the security policy.

Plain `http://` on the LAN needs `CRM_ALLOW_HTTP=1` in `.env.local` (the session cookie then can't carry the `Secure` flag; browsers refuse it on http). Only do this on a trusted office network. Behind your own HTTPS reverse proxy that overwrites `X-Forwarded-For`, set `CRM_TRUST_PROXY=1` instead so per-device rate limits see real addresses; without it, all office visitors share one limit bucket (safe, but shared).

Demo sign-ins are written to `.data/FIRST-LOGIN.txt` (gitignored). Every account enrols an authenticator app at first sign-in. Re-seeding wipes the local database and issues new passwords.

If other devices can't reach port 3360, allow Node.js through Windows Defender Firewall for **Private** networks only.

## Deploy on Vercel (later)

Step by step in [docs/VERCEL.md](docs/VERCEL.md) (Neon details in [docs/NEON.md](docs/NEON.md)): `npm run db:migrate`, the least-privilege `crm_app` role (`scripts/neon-roles.sql`), `npm run db:admin` for the first admin (no demo seed in production), then the Vercel environment variables. See also [SECURITY.md](SECURITY.md).

## Stack

Next.js 16 (App Router, server actions, `src/proxy.ts` for CSP) · Drizzle ORM · PGlite locally / Neon on Vercel · Argon2id · TOTP (otpauth) · lucide icons · Barlow (self-hosted by next/font).
