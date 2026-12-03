# Digiinn360 CRM

Internal CRM for Digiinn360: every client is one thread from website lead → deal → handover → engagement → report → retest → renewal. Visual world: **The Scorecard**.

- Concept: [CONCEPT.md](CONCEPT.md) · Product facts: [PRODUCT.md](PRODUCT.md)
- Features agreed by the three-voice debate: [docs/FEATURES.md](docs/FEATURES.md)
- How screens are built: [docs/BUILD-CONVENTIONS.md](docs/BUILD-CONVENTIONS.md) · Security: [SECURITY.md](SECURITY.md) · Website lead intake: [docs/INTAKE.md](docs/INTAKE.md)

## Run it on the office network

```sh
npm install
npm run setup     # creates .env.local with fresh secrets (never overwrites)
npm run seed      # synthetic demo data in ./.data/pglite (dev server must be stopped)
npm run dev       # http://localhost:3360 and http://<this-PC's-LAN-IP>:3360
```

Demo sign-ins are written to `.data/FIRST-LOGIN.txt` (gitignored). Every account enrols an authenticator app at first sign-in. Re-seeding wipes the local database and issues new passwords.

If other devices can't reach port 3360, allow Node.js through Windows Defender Firewall for **Private** networks only.

Over plain `http://` on the LAN the session cookie can't carry the `Secure` flag (browsers refuse it), so it uses the name `dg_session`; on HTTPS (Vercel) it is `__Host-dg_session` + `Secure`. Use the LAN setup only on a trusted office network.

## Deploy on Vercel (later)

1. Create a Neon Postgres database; set `DATABASE_URL` (app role, least privilege), `CRM_ENC_KEY` and `CRM_INTAKE_SECRET` (generate new ones; never reuse the local ones) in Vercel → Settings → Environment Variables.
2. Run migrations once from a PC with a migration role: `DATABASE_URL=… npx drizzle-kit migrate`.
3. Create the first admin with a one-off script (no demo seed in production).
4. Turn on Vercel Deployment Protection for previews. See [SECURITY.md](SECURITY.md).

## Stack

Next.js 16 (App Router, server actions, `src/proxy.ts` for CSP) · Drizzle ORM · PGlite locally / Neon on Vercel · Argon2id · TOTP (otpauth) · lucide icons · Barlow (self-hosted by next/font).
