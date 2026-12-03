import "server-only";
import { hash, verify } from "@node-rs/argon2";

// OWASP Argon2id baseline: m=19 MiB, t=2, p=1.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 /* Argon2id */ } as const;

export const hashPassword = (pw: string) => hash(pw, OPTS);

export async function verifyPassword(stored: string, pw: string): Promise<boolean> {
  try {
    return await verify(stored, pw);
  } catch {
    return false;
  }
}

/** A real hash to compare against when the email is unknown, so timing doesn't reveal accounts. */
let dummy: Promise<string> | undefined;
export const dummyHash = () => (dummy ??= hashPassword("not-a-real-password-" + Math.random()));

const COMMON = new Set(
  [
    "password", "password1", "password123", "123456789012", "qwertyuiop", "iloveyou", "pakistan123",
    "pakistan1947", "islamabad123", "lahore123", "karachi123", "welcome123", "admin123", "letmein123",
    "digiinn360", "digiinn3601", "changeme123", "p@ssw0rd123", "qwerty123456", "abc123456789",
  ].map((s) => s.toLowerCase()),
);

/** Returns an error message, or null when acceptable. */
export function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < 12) return "Use at least 12 characters.";
  if (pw.length > 128) return "Use at most 128 characters.";
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return "That password is on the common-password list.";
  const local = email.split("@")[0]?.toLowerCase();
  if (local && local.length > 3 && lower.includes(local)) return "Don't include your email name in the password.";
  if (/^(.)\1+$/.test(pw)) return "That password is one repeated character.";
  return null;
}
