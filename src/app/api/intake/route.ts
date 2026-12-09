import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/ratelimit";
import { clientIpFrom } from "@/lib/ip";

/**
 * POST /api/intake — server-to-server lead intake from digiinn360.com's Django backend.
 *
 * Auth: X-Digiinn-Timestamp (unix seconds, ±300 s) and X-Digiinn-Signature =
 * hex HMAC-SHA256(CRM_INTAKE_SECRET, `${timestamp}.${rawBody}`), compared in constant time.
 * Limits: 20 KB body, 60 requests per IP per 10 minutes. No cookies, no caching.
 * Idempotent for retries: the same email + message within 10 minutes returns the first lead's id.
 * See docs/INTAKE.md.
 */

export const dynamic = "force-dynamic";

const MAX_BYTES = 20 * 1024;
const SKEW_S = 300;

const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
};

const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: HEADERS });

/** Strips control characters (keeps tab and newline), normalises newlines, trims. */
const clean = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) =>
      s
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "")
        .trim(),
    )
    .pipe(z.string().max(max));
const opt = (max: number) => clean(max).optional().default("");

// Mirrors the website's Lead model (../digin-3/backend/leads/models.py) field for field.
const IntakeLead = z.object({
  kind: z.enum(["inquiry", "demo", "partner"]),
  name: opt(120),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  company: opt(160),
  phone: opt(40),
  interest: opt(160),
  product: opt(200),
  partner_type: z.union([z.literal(""), z.enum(["reseller", "msp", "technology", "referral"])]).optional().default(""),
  company_website: opt(200),
  country: opt(80),
  message: opt(5000),
  source_page: opt(200),
});

const clientIp = (req: Request) => clientIpFrom(req.headers);

/** Reads at most `max` bytes; returns null when the body is larger. */
async function readCapped(req: Request, max: number): Promise<Buffer | null> {
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function signatureOk(secret: string, timestamp: string, raw: Buffer, given: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const mac = createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest();
  const got = Buffer.from(given, "hex");
  return got.length === mac.length && timingSafeEqual(got, mac);
}

export async function POST(req: Request): Promise<Response> {
  const ip = clientIp(req);

  // 1. Cheap rejections first: size and rate.
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES) return reply(413, { ok: false, error: "Body too large." });
  if (!(await hit(`intake:ip:${ip}`, 60, 600))) return reply(429, { ok: false, error: "Too many requests." });

  const secret = process.env.CRM_INTAKE_SECRET ?? "";
  if (secret.length < 32) {
    // Misconfiguration: fail closed, never accept unsigned leads.
    return reply(503, { ok: false, error: "Intake is not configured." });
  }

  // 2. Authenticate before parsing anything.
  const timestamp = req.headers.get("x-digiinn-timestamp") ?? "";
  const signature = req.headers.get("x-digiinn-signature") ?? "";
  if (!/^\d{9,11}$/.test(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > SKEW_S) {
    return reply(401, { ok: false, error: "Stale or missing timestamp." });
  }
  const raw = await readCapped(req, MAX_BYTES);
  if (raw === null) return reply(413, { ok: false, error: "Body too large." });
  // Key rotation: the previous secret keeps working until it's removed from the environment.
  const previous = process.env.CRM_INTAKE_SECRET_PREVIOUS ?? "";
  const signed = signatureOk(secret, timestamp, raw, signature) || (previous.length >= 32 && signatureOk(previous, timestamp, raw, signature));
  if (!signed) {
    await audit({ action: "lead.intake_rejected", entityType: "lead", detail: "bad signature", ip, userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300) });
    return reply(401, { ok: false, error: "Bad signature." });
  }

  // Replay protection: a signature is accepted once. Anyone who captures a signed request
  // can't resend it inside the 5-minute window (the window covers ±300 s, so 600 s here).
  if (!(await hit(`intake:sig:${signature.toLowerCase()}`, 1, 2 * SKEW_S))) {
    await audit({ action: "lead.intake_rejected", entityType: "lead", detail: "replayed signature", ip });
    return reply(409, { ok: false, error: "This request was already received." });
  }

  // 3. Validate.
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json")) return reply(400, { ok: false, error: "Send application/json." });
  let json: unknown;
  try {
    json = JSON.parse(raw.toString("utf8"));
  } catch {
    return reply(400, { ok: false, error: "Body is not valid JSON." });
  }
  const parsed = IntakeLead.safeParse(json);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "body");
    return reply(400, { ok: false, error: `Invalid field: ${field}.` });
  }
  const v = parsed.data;

  // 4. Store, deduplicating retries and double submits (same email + message within 10 minutes).
  const db = await getDb();
  const since = new Date(Date.now() - 10 * 60_000);
  const [dupe] = await db
    .select({ id: schema.leads.id })
    .from(schema.leads)
    .where(and(eq(schema.leads.email, v.email), eq(schema.leads.message, v.message), gte(schema.leads.receivedAt, since)))
    .limit(1);
  if (dupe) return reply(200, { ok: true, id: dupe.id, duplicate: true });

  const [row] = await db
    .insert(schema.leads)
    .values({
      kind: v.kind,
      status: "new",
      name: v.name,
      email: v.email,
      company: v.company,
      phone: v.phone,
      interest: v.interest,
      product: v.product,
      partnerType: v.partner_type,
      website: v.company_website,
      country: v.country,
      message: v.message,
      sourcePage: v.source_page,
    })
    .returning({ id: schema.leads.id });

  // No PII in the audit trail: kind only.
  await audit({
    action: "lead.intake",
    entityType: "lead",
    entityId: row.id,
    fields: Object.entries(v)
      .filter(([, x]) => x)
      .map(([k]) => k),
    detail: `kind=${v.kind}`,
    ip,
    userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300),
  });

  return reply(201, { ok: true, id: row.id });
}
