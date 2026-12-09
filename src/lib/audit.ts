import "server-only";
import { desc, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sha256 } from "./crypto";

export type AuditEntry = {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  fields?: string[];
  detail?: string;
  ip?: string;
  userAgent?: string;
};

/**
 * Appends one hash-chained row. hash = sha256(prev_hash | canonical row).
 * An advisory lock serialises writers so the chain never forks.
 */
export async function audit(e: AuditEntry): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(4242360)`);
    const [last] = await tx
      .select({ hash: schema.auditLog.hash })
      .from(schema.auditLog)
      .orderBy(desc(schema.auditLog.id))
      .limit(1);
    const prevHash = last?.hash ?? "genesis";
    const at = new Date();
    const row = {
      at,
      actorId: e.actorId ?? null,
      actorEmail: e.actorEmail ?? null,
      action: e.action,
      entityType: e.entityType ?? null,
      entityId: e.entityId ?? null,
      fields: e.fields ?? [],
      detail: (e.detail ?? "").slice(0, 500),
      ip: e.ip ?? "",
      userAgent: (e.userAgent ?? "").slice(0, 300),
    };
    const hash = sha256(prevHash + "|" + JSON.stringify({ ...row, at: at.toISOString() }));
    await tx.insert(schema.auditLog).values({ ...row, prevHash, hash });
  });
}

/**
 * Recomputes the chain over the most recent `window` entries (default 5,000) and returns the id
 * of the first broken row, or null if intact. Bounded so the Security log stays fast even if
 * someone floods anonymous endpoints; the first row in the window is anchored to its stored
 * prev_hash, and every row after it must chain exactly.
 */
export async function verifyAuditChain(window = 5000): Promise<number | null> {
  const db = await getDb();
  const rows = (await db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.id)).limit(window)).reverse();
  if (!rows.length) return null;
  let prev = rows[0].prevHash;
  for (const r of rows) {
    const { prevHash, hash, ...withId } = r;
    const rest = Object.fromEntries(Object.entries(withId).filter(([k]) => k !== "id"));
    const expect = sha256(prev + "|" + JSON.stringify({ ...rest, at: r.at.toISOString() }));
    if (prevHash !== prev || hash !== expect) return r.id;
    prev = hash;
  }
  return null;
}
