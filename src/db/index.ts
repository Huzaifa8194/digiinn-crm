import "server-only";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/**
 * One Postgres, two homes:
 * - DATABASE_URL set (Vercel + Neon): the Neon serverless pool.
 * - otherwise (local / office network): embedded PGlite in ./.data/pglite, migrated on first use.
 */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

type Holder = { db?: Promise<DB> };
const g = globalThis as unknown as { __crmDb?: Holder };
const holder: Holder = (g.__crmDb ??= {});

async function open(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const ws = (await import("ws").catch(() => null))?.default;
    if (ws) neonConfig.webSocketConstructor = ws;
    const pool = new Pool({ connectionString: url });
    return drizzle({ client: pool, schema }) as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = path.join(process.cwd(), ".data", "pglite");
  const client = await PGlite.create(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  return (holder.db ??= open().catch((err) => {
    holder.db = undefined;
    throw err;
  }));
}

export { schema };
