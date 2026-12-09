import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

export type MyNote = {
  id: string;
  kind: "note" | "reminder";
  body: string;
  /** The note's look, "paper~font~sticker" (see lib/notes-style). */
  color: string;
  pinned: boolean;
  remindAt: string | null;
  doneAt: string | null;
  href: string | null;
  hrefLabel: string | null;
  updatedAt: string;
};

/** One person's notes and reminders, pinned first, then soonest reminder, then most recently edited. */
export async function notesFor(userId: string): Promise<MyNote[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.notes)
    .where(eq(schema.notes.userId, userId))
    .orderBy(desc(schema.notes.pinned), asc(schema.notes.remindAt), desc(schema.notes.updatedAt))
    .limit(400);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    body: r.body,
    color: r.color,
    pinned: r.pinned,
    remindAt: r.remindAt?.toISOString() ?? null,
    doneAt: r.doneAt?.toISOString() ?? null,
    href: r.href,
    hrefLabel: r.hrefLabel,
    updatedAt: r.updatedAt.toISOString(),
  }));
}
