import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { accountKindCounts, listAccounts, type AccountKind } from "@/lib/data/accounts";
import { short } from "@/lib/format";
import { Due, Over } from "@/components/marks";
import "../leads/_ui/kit.css";
import "./accounts.css";

export const metadata = { title: "Accounts" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

const TABS: { key: AccountKind | "all"; label: string }[] = [
  { key: "client", label: "Clients" },
  { key: "prospect", label: "Prospects" },
  { key: "partner", label: "Partners" },
  { key: "all", label: "All" },
];

const HEALTH_LABEL = { green: "Green", amber: "Amber", red: "Red" } as const;

export default async function AccountsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  requireCan(user, "accounts");
  const sp = await searchParams;
  const kind = (TABS.map((t) => t.key) as string[]).includes(one(sp.kind)) ? (one(sp.kind) as AccountKind | "all") : "client";
  const q = one(sp.q).trim().slice(0, 100);
  const viewer = { id: user.id, role: user.role };
  const salesSide = user.role === "admin" || user.role === "sales";

  const [rows, counts] = await Promise.all([listAccounts(viewer, { kind, q }), accountKindCounts(viewer, q)]);
  const href = (k: string, qq = q) => {
    const u = new URLSearchParams();
    if (k !== "client") u.set("kind", k);
    if (qq) u.set("q", qq);
    const s = u.toString();
    return s ? `/accounts?${s}` : "/accounts";
  };
  const openValue = rows.reduce((s, r) => s + r.openPkr, 0);
  const atRisk = rows.filter((r) => r.health !== "green").length;

  return (
    <>
      <div className="page-head">
        <h1>Accounts</h1>
        <p className="sub">
          {user.role === "delivery" ? "Accounts you manage or have engagements on" : `${counts.all} accounts · ${counts.client} clients`}
          {atRisk ? ` · ${atRisk} amber or red here` : ""}
        </p>
        <div className="actions">
          <form role="search" action="/accounts" className="row">
            {kind !== "client" && <input type="hidden" name="kind" value={kind} />}
            <label className="search">
              <Search aria-hidden strokeWidth={1.75} />
              <span className="sr-only">Search accounts</span>
              <input className="input" type="search" name="q" defaultValue={q} placeholder="Name, city, country, industry" maxLength={100} />
            </label>
          </form>
          {salesSide && (
            <Link className="btn primary" href="/accounts/new">
              <Plus aria-hidden strokeWidth={1.75} />
              New account
            </Link>
          )}
        </div>
      </div>

      <nav className="tabs" aria-label="Account kind">
        {TABS.map((t) => (
          <Link key={t.key} href={href(t.key)} aria-current={t.key === kind ? "page" : undefined}>
            {t.label}
            <i>{t.key === "all" ? counts.all : counts[t.key]}</i>
          </Link>
        ))}
      </nav>

      {q && (
        <div className="filters small mute">
          Matching “{q}” ·{" "}
          <Link className="link" href={href(kind, "")}>
            Clear search
          </Link>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="table-wrap">
          <div className="empty">
            {q ? (
              <>
                <b>No accounts match “{q}”</b>
                Search covers name, city, country and industry. Try the All tab, or{" "}
                <Link className="link" href={href(kind, "")}>
                  clear the search
                </Link>
                .
              </>
            ) : user.role === "delivery" ? (
              <>
                <b>No {kind === "all" ? "" : TABS.find((t) => t.key === kind)!.label.toLowerCase()} accounts on your desk</b>
                Accounts appear here when you become their account manager or get assigned to one of their engagements.
              </>
            ) : (
              <>
                <b>No {kind === "all" ? "accounts" : TABS.find((t) => t.key === kind)!.label.toLowerCase()} yet</b>
                {kind === "client"
                  ? "A prospect becomes a client when its first deal is won. Add prospects with New account, or convert a website lead."
                  : "Add one with New account, or convert a website lead into an account and deal in one step."}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="tbl acc-tbl">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Kind</th>
                  <th>Health</th>
                  <th>Owner · Sales</th>
                  <th>Renewal</th>
                  <th>Next audit</th>
                  <th className="r">Open deals</th>
                  <th>This over</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`row-link${r.health === "red" ? " is-stalled" : ""}`}>
                    <td className="who">
                      <Link className="cover" href={`/accounts/${r.id}`}>
                        <b>{r.name}</b>
                      </Link>
                      <small>{[[r.city, r.country].filter(Boolean).join(", "), r.industry].filter(Boolean).join(" · ") || "—"}</small>
                    </td>
                    <td>
                      <span className={`acc-kind ${r.kind}`}>{r.kind === "client" ? "Client" : r.kind === "partner" ? "Partner" : "Prospect"}</span>
                    </td>
                    <td className="nowrap">
                      <span className={`health ${r.health}`} title={r.healthNote || undefined}>
                        {HEALTH_LABEL[r.health]}
                      </span>
                    </td>
                    <td className="who nowrap">
                      <b>{r.ownerName ?? <span className="mute">No AM</span>}</b>
                      <small>{r.salesOwnerName ? `Sales: ${r.salesOwnerName}` : "No sales owner"}</small>
                    </td>
                    <td>{r.renewalDate ? <Due date={r.renewalDate} /> : <span className="mute">—</span>}</td>
                    <td className="who">
                      {r.nextAuditFramework || r.nextAuditDate ? (
                        <>
                          <b className="small">{r.nextAuditFramework ?? "Audit"}</b>
                          {r.nextAuditDate && <Due date={r.nextAuditDate} />}
                        </>
                      ) : (
                        <span className="mute">—</span>
                      )}
                    </td>
                    <td className="r nowrap">
                      {r.openDeals ? (
                        <>
                          <span className="money">PKR {short(r.openPkr)}</span>
                          <small>
                            {r.openDeals} open deal{r.openDeals === 1 ? "" : "s"}
                          </small>
                        </>
                      ) : (
                        <span className="mute">None</span>
                      )}
                    </td>
                    <td>
                      <Over balls={r.balls} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tbl-foot">
            <span>
              <b>{rows.length}</b> account{rows.length === 1 ? "" : "s"}
            </span>
            <span>
              Open value <b>PKR {short(openValue)}</b>
            </span>
            <span>Red health rows are highlighted; hover a health mark for the note.</span>
          </div>
        </>
      )}
    </>
  );
}
