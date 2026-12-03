# Connecting Neon

The app picks its database from one variable: `DATABASE_URL` set → Neon; unset → the local embedded PGlite in `.data/pglite`.

## 1. Copy the connection strings from Neon

Neon console → your project → **Connect**.

- **Owner, direct** (Connection pooling **off**): host looks like `ep-xxx.region.aws.neon.tech`. Used only for migrations and creating the first admin.
- **App, pooled** (Connection pooling **on**): host contains `-pooler`. Used by the running app. After step 4 you'll swap the owner user for `crm_app`.

Both end in `?sslmode=require`. Note the database name in the string (usually `neondb`).

## 2. Put them in `.env.local` (never in chat, never committed)

```
DATABASE_URL_MIGRATE=postgresql://neondb_owner:...@ep-xxx.region.aws.neon.tech/neondb?sslmode=require
DATABASE_URL=postgresql://neondb_owner:...@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require
```

## 3. Create the tables

Stop the dev server, then:

```
npm run db:migrate
```

It applies everything in `drizzle/` (tables, plus the trigger that makes the audit log append-only). Safe to re-run.

## 4. Give the app its own least-privilege role

Open Neon → **SQL Editor**, paste `scripts/neon-roles.sql`, replace `CHANGE_ME` with a long random password (and `neondb` if your database is named differently), run it. Then change `DATABASE_URL` to use that role:

```
DATABASE_URL=postgresql://crm_app:<that password>@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require
```

Now the running app can read and write records but can't change the schema or edit/delete audit entries.

## 5. Create the first admin

```
npm run db:admin -- --email you@digiinn360.com --name "Your Name"
```

It prints a temporary password once. Sign in, enrol your authenticator app, set your own password, then add everyone else from **People & access**. The demo seed refuses to run against Neon, so production starts empty.

## 6. Run against Neon

```
npm run dev
```

The office-network URL now reads and writes Neon. To go back to the local demo data, comment out `DATABASE_URL` in `.env.local` and restart.

## 7. On Vercel (later)

Project → Settings → Environment Variables (Production):

- `DATABASE_URL` = the `crm_app` pooled string
- `CRM_ENC_KEY`, `CRM_INTAKE_SECRET` = **new** values (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`); keep them in your password manager. Changing `CRM_ENC_KEY` later locks everyone out of 2FA, so set it once.

Do **not** add `DATABASE_URL_MIGRATE` to Vercel; migrations run from your PC. Turn on Neon's point-in-time restore window and Vercel Deployment Protection for previews.

Note: if the local `.env.local` keys and the Vercel keys differ, 2FA enrolled while running locally against Neon won't work on Vercel (the secrets are encrypted with `CRM_ENC_KEY`). Use the same `CRM_ENC_KEY` in both places once you start using Neon for real, or enrol on Vercel.
