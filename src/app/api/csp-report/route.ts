import { audit } from "@/lib/audit";
import { hit } from "@/lib/ratelimit";
import { requestMeta } from "@/lib/auth/session";

/**
 * POST /api/csp-report — browsers send Content-Security-Policy violations here
 * (both the old `report-uri` format and the Reporting API `report-to` format).
 * A violation means something tried to run code the page didn't allow, so it is written to the
 * activity record for admins. Anonymous by design, therefore tightly bounded: body streamed with a
 * hard 8 KB cap, one entry per request, 10 per IP and 300 site-wide per hour, and only fixed-shape
 * values (directive name, blocked host, page path) are kept.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024;
const NO_CONTENT = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

async function readCapped(req: Request): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const directiveOf = (v: unknown) => {
  const s = String(v ?? "").split(" ")[0].toLowerCase();
  return /^[a-z-]{3,40}$/.test(s) ? s : "unknown";
};
const hostOf = (v: unknown) => {
  const s = String(v ?? "");
  if (["inline", "eval", "self", "data", "blob", "wasm-eval", "trusted-types-sink"].includes(s)) return s;
  try {
    const h = new URL(s).host.toLowerCase();
    return /^[a-z0-9.-]{1,100}(:\d{1,5})?$/.test(h) ? h : "invalid";
  } catch {
    return "unknown";
  }
};
const pathOf = (v: unknown) => {
  try {
    const p = new URL(String(v ?? "")).pathname;
    return /^\/[A-Za-z0-9/_.-]{0,80}$/.test(p) ? p : "/?";
  } catch {
    return "/?";
  }
};

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES) return new Response(null, { status: 413 });
  const meta = await requestMeta();
  if (!(await hit(`csp:${meta.ip}`, 10, 3600)) || !(await hit("csp:all", 300, 3600))) return NO_CONTENT();
  const raw = await readCapped(req);
  if (raw === null) return new Response(null, { status: 413 });

  let r: Record<string, unknown> | undefined;
  try {
    const body = JSON.parse(raw);
    r = Array.isArray(body) ? body[0]?.body : body?.["csp-report"];
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!r || typeof r !== "object") return NO_CONTENT();

  const directive = directiveOf(r["effectiveDirective"] ?? r["effective-directive"] ?? r["violated-directive"]);
  const blocked = hostOf(r["blockedURL"] ?? r["blocked-uri"]);
  const page = pathOf(r["documentURL"] ?? r["document-uri"]);
  await audit({ action: "csp.violation", detail: `${directive} blocked ${blocked} on ${page}`, ...meta });
  return NO_CONTENT();
}
