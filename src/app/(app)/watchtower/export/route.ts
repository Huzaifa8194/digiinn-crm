import { NextResponse, type NextRequest } from "next/server";
import { getSession, hasFreshStepUp, requestMeta } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { audit } from "@/lib/audit";
import { hit } from "@/lib/ratelimit";
import { auditForExport, auditQuery, EXPORT_CAP, parseAuditFilters } from "@/lib/data/watchtower";

export const dynamic = "force-dynamic";

/** Neutralise spreadsheet formulas, then quote for CSV. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * GET /watchtower/export?action=&actor=&from=&to=
 * Re-checks the session, the role (admin: watchtower + export) and a fresh step-up on every call.
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const f = parseAuditFilters(url.searchParams);
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/login", url));
  if (!s.user.totpEnabled) return NextResponse.redirect(new URL("/enroll", url));
  if (!s.mfaPassed) return NextResponse.redirect(new URL("/login/verify", url));
  if (s.user.mustChangePassword) return NextResponse.redirect(new URL("/account?change=1", url));
  // Downloads only from our own pages (Fetch Metadata): a link on another site can't trigger one.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return new NextResponse("Start the download from the Security log page.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (!can(s.user.role, "watchtower") || !can(s.user.role, "export")) {
    return new NextResponse("Exports are for admins only.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (!hasFreshStepUp(s)) {
    // Come back to Watchtower with the filters kept and a download button ready.
    const next = `/watchtower?${auditQuery(f, { ready: 1 })}#audit`;
    const to = new URL("/step-up", url);
    to.searchParams.set("next", next);
    to.searchParams.set("why", "Exporting the audit log");
    return NextResponse.redirect(to);
  }
  if (!(await hit(`export:${s.userId}`, 10, 60 * 60))) {
    return new NextResponse("Too many exports this hour. Try again later.", { status: 429, headers: { "Cache-Control": "no-store" } });
  }

  const rows = await auditForExport(f);
  const now = new Date();
  const lines = [
    cell(`Exported by ${s.user.email} at ${now.toISOString()}`),
    ["id", "at", "actor_email", "action", "entity_type", "entity_id", "fields", "detail", "ip", "user_agent", "prev_hash", "hash"].map(cell).join(","),
    ...rows.map((r) =>
      [r.id, r.at.toISOString(), r.actorEmail, r.action, r.entityType, r.entityId, r.fields.join(";"), r.detail, r.ip, r.userAgent, r.prevHash, r.hash]
        .map(cell)
        .join(","),
    ),
  ];

  const filters = [f.action && `action=${f.action}*`, f.actor && `actor~${f.actor}`, f.from && `from=${f.from}`, f.to && `to=${f.to}`].filter(Boolean).join(" ");
  await audit({
    actorId: s.userId,
    actorEmail: s.user.email,
    action: "export.audit_log",
    entityType: "audit_log",
    fields: ["audit_log"],
    detail: `${rows.length} rows${rows.length >= EXPORT_CAP ? " (capped)" : ""}${filters ? `; ${filters}` : ""}`,
    ...(await requestMeta()),
  });

  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new NextResponse("﻿" + lines.join("\r\n") + "\r\n", {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="digiinn360-audit-log-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
