"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { notesFor, type MyNote } from "@/lib/data/notes";
import { isNoteStyle } from "@/lib/notes-style";

/**
 * Personal sticky notes and reminders. Private to whoever wrote them: every query is scoped to the
 * signed-in person, so nobody (admins included) reads another person's notes here.
 * Each call returns the person's full, fresh list so the dock never drifts from the database.
 */

export type { MyNote };
export type NotesResult = { notes: MyNote[]; error?: string };

const id = z.uuid();
// Only links inside the CRM: a path, never another site.
const href = z
  .string()
  .max(300)
  .regex(/^\/(?!\/)[^\s<>"']*$/)
  .nullable()
  .optional();

const list = notesFor;

const NoteIn = z.object({
  id: id.optional(),
  body: z.string().max(4000, "A note holds up to 4,000 characters."),
  color: z.string().refine(isNoteStyle, "That note style isn't one we know.").default("yellow"),
  pinned: z.boolean().default(false),
});

export async function saveNote(input: z.input<typeof NoteIn>): Promise<NotesResult> {
  const user = await requireUser();
  const p = NoteIn.safeParse(input);
  if (!p.success) return { notes: await list(user.id), error: p.error.issues[0]?.message ?? "That note couldn't be saved." };
  const db = await getDb();
  const { id: noteId, ...v } = p.data;
  if (noteId) {
    await db
      .update(schema.notes)
      .set({ ...v, updatedAt: new Date() })
      .where(and(eq(schema.notes.id, noteId), eq(schema.notes.userId, user.id), eq(schema.notes.kind, "note")));
  } else {
    await db.insert(schema.notes).values({ ...v, userId: user.id, kind: "note" });
  }
  return { notes: await list(user.id) };
}

const ReminderIn = z.object({
  id: id.optional(),
  body: z.string().trim().min(1, "Write what to remind you about.").max(500, "Keep a reminder under 500 characters."),
  remindAt: z.iso.datetime({ offset: true, message: "Pick when to remind you." }),
  href,
  hrefLabel: z.string().trim().max(160).nullable().optional(),
});

export async function saveReminder(input: z.input<typeof ReminderIn>): Promise<NotesResult> {
  const user = await requireUser();
  const p = ReminderIn.safeParse(input);
  if (!p.success) return { notes: await list(user.id), error: p.error.issues[0]?.message ?? "That reminder couldn't be saved." };
  const db = await getDb();
  const { id: rid, remindAt, ...v } = p.data;
  const when = new Date(remindAt);
  if (rid) {
    await db
      .update(schema.notes)
      .set({ ...v, href: v.href ?? null, hrefLabel: v.hrefLabel ?? null, remindAt: when, doneAt: null, updatedAt: new Date() })
      .where(and(eq(schema.notes.id, rid), eq(schema.notes.userId, user.id), eq(schema.notes.kind, "reminder")));
  } else {
    await db.insert(schema.notes).values({ ...v, href: v.href ?? null, hrefLabel: v.hrefLabel ?? null, remindAt: when, userId: user.id, kind: "reminder" });
  }
  return { notes: await list(user.id) };
}

/** Tick a reminder off (or back on). */
export async function setReminderDone(reminderId: string, done: boolean): Promise<NotesResult> {
  const user = await requireUser();
  const r = id.safeParse(reminderId);
  if (r.success) {
    const db = await getDb();
    await db
      .update(schema.notes)
      .set({ doneAt: done ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(schema.notes.id, r.data), eq(schema.notes.userId, user.id)));
  }
  return { notes: await list(user.id) };
}

/** Push a reminder later by a number of minutes from now. */
export async function snoozeReminder(reminderId: string, minutes: number): Promise<NotesResult> {
  const user = await requireUser();
  const r = id.safeParse(reminderId);
  const m = z.number().int().min(5).max(60 * 24 * 30).safeParse(minutes);
  if (r.success && m.success) {
    const db = await getDb();
    await db
      .update(schema.notes)
      .set({ remindAt: new Date(Date.now() + m.data * 60_000), doneAt: null, updatedAt: new Date() })
      .where(and(eq(schema.notes.id, r.data), eq(schema.notes.userId, user.id), isNull(schema.notes.doneAt)));
  }
  return { notes: await list(user.id) };
}

export async function deleteNote(noteId: string): Promise<NotesResult> {
  const user = await requireUser();
  const r = id.safeParse(noteId);
  if (r.success) {
    const db = await getDb();
    await db.delete(schema.notes).where(and(eq(schema.notes.id, r.data), eq(schema.notes.userId, user.id)));
  }
  return { notes: await list(user.id) };
}

/** Put back a note or reminder that was just deleted (the "Undo" in the toast). */
export async function restoreNote(n: MyNote): Promise<NotesResult> {
  const user = await requireUser();
  const ok = id.safeParse(n.id).success && (n.kind === "note" || n.kind === "reminder") && isNoteStyle(n.color) && n.body.length <= 4000;
  if (ok && href.safeParse(n.href).success) {
    const db = await getDb();
    await db
      .insert(schema.notes)
      .values({
        id: n.id,
        userId: user.id,
        kind: n.kind,
        body: n.body,
        color: n.color,
        pinned: !!n.pinned,
        remindAt: n.remindAt ? new Date(n.remindAt) : null,
        doneAt: n.doneAt ? new Date(n.doneAt) : null,
        href: n.href,
        hrefLabel: n.hrefLabel?.slice(0, 160) ?? null,
      })
      .onConflictDoNothing();
  }
  return { notes: await list(user.id) };
}
