// Creates .env.local with fresh secrets if it doesn't exist yet. Never overwrites.
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const file = new URL("../.env.local", import.meta.url);
if (existsSync(file)) {
  console.log(".env.local already exists; leaving it alone.");
} else {
  const env = [
    "# Local secrets. Never commit. On Vercel set the same names in Project → Settings → Environment Variables.",
    `CRM_ENC_KEY=${randomBytes(32).toString("base64")}`,
    `CRM_INTAKE_SECRET=${randomBytes(32).toString("base64url")}`,
    "# DATABASE_URL=postgres://...   (unset = embedded PGlite in ./.data/pglite)",
    "",
  ].join("\n");
  writeFileSync(file, env, { mode: 0o600 });
  console.log("Wrote .env.local with a new CRM_ENC_KEY and CRM_INTAKE_SECRET.");
}
