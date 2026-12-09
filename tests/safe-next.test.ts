import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext, stepUpReason } from "../src/lib/auth/safe";

const BS = String.fromCharCode(92); // a backslash
const bad = [`/${BS}evil.com`, `/${BS}${BS}evil.com`, `${BS}${BS}evil.com`, "//evil.com", "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com", "/%2e%2e//evil.com", "/./x", "/%5Cevil.com", "/%5cevil.com", "/%09/evil.com", "/%2F%2Fevil.com", "https://evil.com", "javascript:alert(1)", "/\tevil", " /x", "", "evil.com", "/%E0%A4%A", "/" + "a".repeat(400)];
const good: [string, string][] = [["/pipeline", "/pipeline"], ["/users?new=1", "/users?new=1"], ["/account#backup-codes", "/account#backup-codes"], ["/watchtower?a=1&ready=1#audit", "/watchtower?a=1&ready=1#audit"]];

test("rejects open-redirect tricks", () => {
  for (const b of bad) assert.equal(safeNext(b, "/fallback"), "/fallback", JSON.stringify(b));
});
test("keeps same-site paths", () => {
  for (const [i, o] of good) assert.equal(safeNext(i), o);
});
test("step-up reasons come from a fixed list", () => {
  assert.equal(stepUpReason("Session check - re-enter password next"), null);
  assert.equal(stepUpReason("approve-discount"), "Approving a big discount");
  assert.equal(stepUpReason("__proto__"), null);
});
