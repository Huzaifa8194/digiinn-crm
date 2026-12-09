import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

// OWASP Argon2id baseline: m=19 MiB, t=2, p=1.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 /* Argon2id */ } as const;

/** NIST 800-63B: accept any Unicode, compare in a single normal form. */
const norm = (pw: string) => pw.normalize("NFC");

export const hashPassword = (pw: string) => hash(norm(pw), OPTS);

export async function verifyPassword(stored: string, pw: string): Promise<boolean> {
  try {
    return await verify(stored, norm(pw));
  } catch {
    return false;
  }
}

/** A real hash to compare against when the email is unknown, so timing doesn't reveal accounts. */
let dummy: Promise<string> | undefined;
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(24).toString("base64")));

const COMMON = new Set(
  [
    "password", "password1", "password123", "123456789012", "qwertyuiop", "iloveyou", "pakistan123",
    "pakistan1947", "islamabad123", "lahore123", "karachi123", "welcome123", "admin123", "letmein123",
    "digiinn360", "digiinn3601", "changeme123", "p@ssw0rd123", "qwerty123456", "abc123456789",
    "digiinn360crm", "cybersecurity", "123456789abc", "passwordpassword",
  ].map((s) => s.toLowerCase()),
);

/** Returns an error message, or null when acceptable. NIST: length and blocklists, no composition rules. */
export function passwordProblem(pw: string, email: string): string | null {
  const p = norm(pw);
  if ([...p].length < 12) return "Use at least 12 characters.";
  if ([...p].length > 128) return "Use at most 128 characters.";
  const lower = p.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(lower.replace(/\s+/g, ""))) return "That password is on the common-password list.";
  const local = email.split("@")[0]?.toLowerCase();
  if (local && local.length > 3 && lower.includes(local)) return "Don't include your email name in the password.";
  if (/^(.)\1+$/.test(p)) return "That password is one repeated character.";
  return null;
}

/**
 * Has this password appeared in a known data breach? Uses Have I Been Pwned's k-anonymity
 * range API (NIST 800-63B §3.1.1.2): only the first 5 characters of the SHA-1 hash leave the
 * server, with response padding, so HIBP never learns the password. Returns the breach count,
 * or null if the check couldn't run (then we don't block the user, but we say so).
 */
export async function breachCount(pw: string): Promise<number | null> {
  const sha1 = createHash("sha1").update(norm(pw), "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "internal-crm-password-check" },
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
      redirect: "error",
    });
    if (!res.ok) return null;
    const text = await res.text();
    for (const line of text.split("\n")) {
      const [s, n] = line.trim().split(":");
      if (s === suffix) return Number(n) || 0;
    }
    return 0;
  } catch {
    return null;
  }
}
