/**
 * Applies the SQL migrations in ./drizzle to a Neon (or any) Postgres.
 *
 *   npm run db:migrate
 *
 * Uses DATABASE_URL_MIGRATE if set (the owner role, direct/non-pooled host),
 * otherwise DATABASE_URL. Safe to run repeatedly: applied migrations are skipped.
 */
import path from "node:path";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import ws from "ws";

// `vercel env pull` writes "[SENSITIVE]" instead of the value for Sensitive variables; skip those.
const usable = (v?: string) => (v && v.startsWith("postgres") ? v : undefined);
const url =
  usable(process.env.DATABASE_URL_MIGRATE) ||
  usable(process.env.DATABASE_URL_UNPOOLED) ||
  usable(process.env.POSTGRES_URL_NON_POOLING) ||
  usable(process.env.DATABASE_URL);
if (!url) {
  console.error("No usable database URL. Copy the unpooled connection string from Neon (Connect, pooling off) into .env.local as DATABASE_URL_MIGRATE=... See docs/VERCEL.md step 4.");
  process.exit(1);
}

neonConfig.webSocketConstructor = ws;

async function main() {
  const pool = new Pool({ connectionString: url });
  const host = new URL(url!).host;
  console.log(`Migrating ${host} …`);
  await migrate(drizzle({ client: pool }), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const { rows } = await pool.query("select count(*)::int as n from information_schema.tables where table_schema = 'public'");
  console.log(`Done. ${rows[0].n} tables in the public schema.`);
  await pool.end();
}

main().catch((e) => {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
