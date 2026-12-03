/**
 * Creates the first admin in a real (Neon) database. The demo seed never runs there.
 *
 *   npm run db:admin -- --email you@digiinn360.com --name "Your Name"
 *
 * Prints a one-time temporary password. At first sign-in the admin must set their own
 * password and enrol an authenticator app. Refuses if any admin already exists.
 */
import { randomBytes } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { eq } from "drizzle-orm";
import { hash } from "@node-rs/argon2";
import ws from "ws";
import * as schema from "../src/db/schema";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const url =
  process.env.DATABASE_URL_MIGRATE || process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL;
const email = arg("email")?.trim().toLowerCase();
const name = arg("name")?.trim();
if (!url) {
  console.error("Set DATABASE_URL in .env.local first. See docs/NEON.md.");
  process.exit(1);
}
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
  console.error('Usage: npm run db:admin -- --email you@digiinn360.com --name "Your Name"');
  process.exit(1);
}

neonConfig.webSocketConstructor = ws;

async function main() {
  const pool = new Pool({ connectionString: url });
  const db = drizzle({ client: pool, schema });
  const admins = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "admin")).limit(1);
  if (admins.length) {
    console.error("An admin already exists. Add more people from People & access inside the CRM.");
    process.exit(1);
  }
  const temp = randomBytes(12).toString("base64url");
  await db.insert(schema.users).values({
    email: email!,
    name: name!,
    title: "Administrator",
    role: "admin",
    passwordHash: await hash(temp, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
    mustChangePassword: true,
  });
  console.log(`\nAdmin created: ${email}`);
  console.log(`Temporary password (shown once): ${temp}`);
  console.log("Sign in, enrol your authenticator app, then set your own password.\n");
  await pool.end();
}

main().catch((e) => {
  console.error("Failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
