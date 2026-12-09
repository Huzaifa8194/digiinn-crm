"use server";

import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { BarPrefsSchema, readPrefs, type BarPrefs } from "@/lib/bar";

/** Save how someone's top bar looks. Only ever their own. */
export async function saveBarPrefs(input: unknown): Promise<{ prefs: BarPrefs; error?: string }> {
  const user = await requireUser({ allowMustChange: true });
  const p = BarPrefsSchema.safeParse(input);
  if (!p.success) return { prefs: readPrefs(undefined, user.role), error: "Those settings didn't look right, so nothing was saved." };
  const prefs = readPrefs(p.data, user.role);
  try {
    const db = await getDb();
    await db
      .insert(schema.userPrefs)
      .values({ userId: user.id, bar: prefs, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.userPrefs.userId, set: { bar: prefs, updatedAt: new Date() } });
  } catch {
    return { prefs, error: "Your bar couldn't be saved just now. It'll look like this until you reload." };
  }
  return { prefs };
}
