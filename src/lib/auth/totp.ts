import "server-only";
import { Secret, TOTP } from "otpauth";
import { decrypt, encrypt, randomToken, sha256 } from "../crypto";

const ISSUER = "Digiinn360 CRM";

function totpFor(secretB32: string, label: string) {
  return new TOTP({ issuer: ISSUER, label, algorithm: "SHA1", digits: 6, period: 30, secret: Secret.fromBase32(secretB32) });
}

export function newTotpSecret(label: string) {
  const secret = new Secret({ size: 20 });
  const totp = totpFor(secret.base32, label);
  return { secretB32: secret.base32, enc: encrypt(secret.base32), uri: totp.toString() };
}

export const uriFromEnc = (secretEnc: string, label: string) => totpFor(decrypt(secretEnc), label).toString();

/**
 * Accepts the current code and one step either side (clock drift).
 * Returns the matched time-step, or null. Callers reject steps <= the last one used (no replay).
 */
export function checkTotp(secretEnc: string, code: string, label = "user"): number | null {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const delta = totpFor(decrypt(secretEnc), label).validate({ token: clean, window: 1 });
  if (delta === null) return null;
  return Math.floor(Date.now() / 1000 / 30) + delta;
}

export function newRecoveryCodes(n = 10) {
  const plain = Array.from({ length: n }, () => {
    const t = randomToken(8).replace(/[-_]/g, "x").slice(0, 10).toUpperCase();
    return `${t.slice(0, 5)}-${t.slice(5)}`;
  });
  return { plain, hashed: plain.map((c) => sha256(c)) };
}

/** Returns the remaining hashed codes if `code` matched one, else null. */
/** How a backup code is stored (codes carry ~50 random bits, so a fast hash is enough). */
export const recoveryHash = (code: string) => sha256(code.trim().toUpperCase());

export function consumeRecoveryCode(hashed: string[], code: string): string[] | null {
  const h = recoveryHash(code);
  if (!hashed.includes(h)) return null;
  return hashed.filter((x) => x !== h);
}
