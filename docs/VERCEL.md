# Deploying on Vercel (with Neon)

The production build is checked: `next build` compiles every route. On Vercel the app uses Neon through `DATABASE_URL`; PGlite is never used there.

## 1. Import the repo

Vercel → **Add New… → Project** → import `Huzaifa8194/digiinn-crm`. Framework preset: **Next.js**. Leave build and install commands as they are. Don't deploy yet if it asks; a first deploy without variables will build fine but sign-in will fail.

## 2. Connect Neon

- **Neon created from Vercel (Storage tab):** project → **Storage** → your Neon database → **Connect Project** → tick Production (and Preview if you want). Vercel adds `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` and a few `PG*` variables itself.
- **Neon created on neon.tech:** project → **Settings → Environment Variables** → add `DATABASE_URL` = the **pooled** connection string (host has `-pooler`).

## 3. Add the two secrets

Settings → **Environment Variables**, environment **Production** (and Preview if previews should work), mark both **Sensitive**:

| Name | Value |
|---|---|
| `CRM_ENC_KEY` | output of `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `CRM_INTAKE_SECRET` | output of `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |

Save both in your password manager. **Never change `CRM_ENC_KEY` afterwards**: every 2FA secret is encrypted with it, so a new key locks everyone out.

## 4. Create the tables and your admin (from your PC, once)

Vercel hides Sensitive variables from `vercel env pull` (you get `[SENSITIVE]`), so take the connection string from Neon directly:

1. Neon console (or Vercel → Storage → your database → **Open in Neon**) → **Connect** → turn **Connection pooling off** → copy the string (host without `-pooler`).
2. Add it to `digin-crm/.env.local` on its own line (don't paste it into chat):
   ```
   DATABASE_URL_MIGRATE=postgresql://neondb_owner:...@ep-xxx.region.aws.neon.tech/neondb?sslmode=require
   ```
3. In the **digin-crm** folder (not digin-3):
   ```
   npm run db:migrate
   npm run db:admin -- --email you@digiinn360.com --name "Your Name"
   ```

`db:admin` prints a temporary password once. Your local dev server keeps using the local demo database; only these two scripts read `DATABASE_URL_MIGRATE`.

## 5. Deploy

Deployments → **Redeploy** (or push to `main`). Open `https://<project>.vercel.app/login`, sign in with the temporary password, enrol your authenticator app, set your own password, then add everyone from **People & access**.

## 6. Lock it down (recommended)

- **Least-privilege database user:** run `scripts/neon-roles.sql` in Neon's SQL Editor (replace `CHANGE_ME`), then set Vercel's `DATABASE_URL` to the pooled string with `crm_app` and that password, and redeploy. The app can then read/write records but can't alter tables or edit the audit log. Keep the owner string out of Vercel if you added it by hand (with the Vercel–Neon integration the owner strings are already there; the app only reads `DATABASE_URL`).
- **Deployment Protection:** Settings → Deployment Protection → protect **Preview** deployments (Vercel Authentication).
- **Custom domain:** e.g. `crm.digiinn360.com` under Settings → Domains. HTTPS and HSTS come with it.
- **Backups:** in Neon, set the point-in-time restore window as long as your plan allows.

## 7. Website leads (when ready)

Give the website backend `CRM_INTAKE_SECRET` and the URL `https://<your-domain>/api/intake`. Details in [INTAKE.md](INTAKE.md).

## Later changes to the database

When a schema change ships: `npm run db:generate`, commit the new file in `drizzle/`, run `npm run db:migrate` (step 4) **before** the deploy that needs it.

## If something breaks

- **Sign-in fails with a server error:** `CRM_ENC_KEY` missing or not 32 bytes of base64. Check the variable and redeploy.
- **"relation … does not exist":** step 4 wasn't run against this database.
- **Logs:** Vercel → project → Logs; filter by `/login` or the failing route.
