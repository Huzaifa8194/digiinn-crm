import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { sha256 } from "./crypto";

/** Long or attacker-chosen keys (emails, signatures) are stored as a fixed-length hash. */
const k = (key: string) => (key.length > 100 ? `h:${sha256(key)}` : key);

/**
 * Fixed-window counter in Postgres (no extra vendor). Returns true while under the limit.
 * One atomic upsert per hit, so it holds across Vercel instances.
 */
export async function hit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const db = await getDb();
  key = k(key);
  // Housekeeping: now and then, drop counters nobody has touched for a day, so the table can't grow forever.
  if (Math.random() < 0.02) await db.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
  const res = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, count, window_start) values (${key}, 1, now())
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                   then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                   then now() else rate_limits.window_start end
    returning count`);
  const rows = (res as unknown as { rows: { count: number }[] }).rows;
  return Number(rows[0]?.count ?? 0) <= limit;
}

export async function clear(key: string): Promise<void> {
  const db = await getDb();
  await db.execute(sql`delete from rate_limits where key = ${k(key)}`);
}
