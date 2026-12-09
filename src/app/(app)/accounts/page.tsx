import Link from "next/link";
import { ListBulletsIcon, MagnifyingGlassIcon, MapPinIcon, PlusIcon, SquaresFourIcon } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { accountKindCounts, listAccounts, KIND_NAME, KIND_TITLE, type AccountKind } from "@/lib/data/accounts";
import { short } from "@/lib/format";
import { BallLegend, Due, Over } from "@/components/marks";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { FlashFromUrl } from "@/components/feedback";

const FLASH = { "client-deleted": { ok: "Client deleted.", next: "Its people and notes were removed with it. The activity record keeps a note that it was deleted." } };
import { Avatar, HealthBadge, Monogram, plural, renewsIn } from "../leads/_ui/visual";
import "../leads/_ui/kit.css";
import "./accounts.css";

export const metadata = { title: "Clients" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

const TABS: { key: AccountKind | "all"; label: string }[] = [
  { key: "client", label: "Clients" },
  { key: "prospect", label: "Prospects" },
  { key: "partner", label: "Partners" },
  { key: "all", label: "All" },
];

export default async function AccountsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  requireCan(user, "accounts");
  const sp = await searchParams;
  const kind = (TABS.map((t) => t.key) as string[]).includes(one(sp.kind)) ? (one(sp.kind) as AccountKind | "all") : "client";
  const q = one(sp.q).trim().slice(0, 100);
  const view = one(sp.view) === "list" ? "list" : "cards";
  const viewer = { id: user.id, role: user.role };
  const salesSide = user.role === "admin" || user.role === "sales";
  const now = new Date();

  const [rows, counts] = await Promise.all([listAccounts(viewer, { kind, q }), accountKindCounts(viewer, q)]);
  const href = (p: { kind?: string; q?: string; view?: string }) => {
    const u = new URLSearchParams();
    const k = p.kind ?? kind;
    if (k !== "client") u.set("kind", k);
    const qq = p.q ?? q;
    if (qq) u.set("q", qq);
    const v = p.view ?? view;
    if (v === "list") u.set("view", "list");
    const s = u.toString();
    return s ? `/accounts?${s}` : "/accounts";
  };
  const openValue = rows.reduce((s, r) => s + r.openPkr, 0);
  const atRisk = rows.filter((r) => r.health !== "green").length;
  const tabLabel = TABS.find((t) => t.key === kind)!.label.toLowerCase();

  return (
    <>
      <FlashFromUrl messages={FLASH} />
      <div className="page-head">
        <h1>Clients</h1>
        <p className="sub">
          {user.role === "delivery" ? "Companies you look after or work on" : `${plural(counts.all, "company", "companies")} · ${plural(counts.client, "client")}`}
          {atRisk ? ` · ${atRisk} here need${atRisk === 1 ? "s" : ""} attention` : ""}
        </p>
        <div className="actions">
          <form role="search" action="/accounts" className="row">
            {kind !== "client" && <input type="hidden" name="kind" value={kind} />}
            {view === "list" && <input type="hidden" name="view" value="list" />}
            <label className="search">
              <MagnifyingGlassIcon aria-hidden />
              <span className="sr-only">Search clients</span>
              <input className="input" type="search" name="q" defaultValue={q} placeholder="Search name, city, country, industry" maxLength={100} />
            </label>
          </form>
          {salesSide && (
            <Link className="btn primary" href="/accounts/new">
              <PlusIcon aria-hidden weight="bold" />
              Add a client
            </Link>
          )}
        </div>
      </div>

      {one(sp.denied) === "accountCreate" && (
        <p className="msg warn" role="status" style={{ marginBottom: 12 }}>
          Only sales people and admins can add clients. Ask a sales colleague, and they&apos;ll appear here.
        </p>
      )}

      <PageGuide
        id="accounts"
        title="Every company we work with"
        art={<Illo name="people" size={150} />}
        lead={
          <>
            Each card is one company (a <Term k="account">client</Term>). Its page holds everything about it: who looks after it, its deals and
            projects, the people we talk to there, and the full history.
          </>
        }
        points={[
          "The face badge shows how the client feels: Happy, Needs attention or Unhappy.",
          "“Renews in 48 days” tells you when their contract ends, so we can offer to continue.",
          "The row of balls is recent contact: our last six calls, emails and meetings.",
          "Prospects might buy; Clients have bought; Partners sell our work for us.",
        ]}
      />

      <div className="acc-bar">
        <nav className="tabs" aria-label="Kind of company">
          {TABS.map((t) => (
            <Link key={t.key} href={href({ kind: t.key })} aria-current={t.key === kind ? "page" : undefined} title={t.key === "all" ? "Everyone" : KIND_TITLE[t.key]}>
              {t.label}
              <i>{t.key === "all" ? counts.all : counts[t.key]}</i>
            </Link>
          ))}
        </nav>
        <span className="seg" role="group" aria-label="Show as">
          <Link href={href({ view: "cards" })} aria-current={view === "cards" ? "true" : undefined}>
            <SquaresFourIcon size={15} weight="duotone" aria-hidden />
            Cards
          </Link>
          <Link href={href({ view: "list" })} aria-current={view === "list" ? "true" : undefined}>
            <ListBulletsIcon size={15} weight="duotone" aria-hidden />
            List
          </Link>
        </span>
      </div>

      {q && (
        <div className="filters small mute">
          Showing matches for “{q}” ·{" "}
          <Link className="link" href={href({ q: "" })}>
            Clear search
          </Link>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="panel">
          {q ? (
            <div className="empty-state">
              <Illo name="empty" size={120} />
              <b>No {kind === "all" ? "companies" : tabLabel} match “{q}”</b>
              <p>Search looks at the name, city, country and industry. Try the All tab, or clear the search.</p>
              <Link className="btn" href={href({ q: "" })}>
                Clear the search
              </Link>
            </div>
          ) : user.role === "delivery" ? (
            <div className="empty-state">
              <Illo name="people" size={120} />
              <b>No {kind === "all" ? "companies" : tabLabel} on your desk</b>
              <p>Companies appear here when you become their account manager, or when you&apos;re booked on one of their projects.</p>
              <Link className="btn" href="/engagements">
                See projects
              </Link>
            </div>
          ) : (
            <div className="empty-state">
              <Illo name="people" size={120} />
              <b>No {kind === "all" ? "companies" : tabLabel} yet</b>
              <p>
                {kind === "client"
                  ? "A prospect becomes a client when its first deal is won. Add a company, or turn a website enquiry into a deal."
                  : "Add one here, or turn a website enquiry into a deal: the company is added for you."}
              </p>
              <div className="row" style={{ justifyContent: "center" }}>
                <Link className="btn primary" href="/accounts/new">
                  Add a client
                </Link>
                <Link className="btn" href="/leads">
                  Open New enquiries
                </Link>
              </div>
            </div>
          )}
        </div>
      ) : view === "cards" ? (
        <ul className="client-grid" aria-label={`${TABS.find((t) => t.key === kind)!.label}`}>
          {rows.map((r) => {
            const rn = renewsIn(r.renewalDate, now);
            const where = [r.city, r.country].filter(Boolean).join(", ");
            const owner = r.ownerName ?? r.salesOwnerName;
            return (
              <li key={r.id}>
                <Link className={`client-card${r.health === "red" ? " is-red" : ""}`} href={`/accounts/${r.id}`}>
                  <span className="cc-top">
                    <Monogram name={r.name} size={48} />
                    <span className="cc-name">
                      <b>{r.name}</b>
                      <small>
                        <MapPinIcon size={13} weight="duotone" aria-hidden />
                        {where || "Location not set"}
                        {r.industry ? ` · ${r.industry}` : ""}
                      </small>
                    </span>
                  </span>
                  <span className="cc-badges">
                    <span className={`type-badge ${r.kind}`} title={KIND_TITLE[r.kind]}>
                      {KIND_NAME[r.kind]}
                    </span>
                    <HealthBadge health={r.health} note={r.healthNote} />
                  </span>
                  <span className="cc-facts">
                    <span className="cc-fact">
                      <span className="label">Looked after by</span>
                      <span className="cc-owner">
                        <Avatar name={owner} size={22} decorative />
                        {owner ?? "Nobody yet"}
                      </span>
                    </span>
                    <span className="cc-fact">
                      <span className="label">Renewal</span>
                      <span className={`renew ${rn.tone}`}>{rn.text}</span>
                    </span>
                    <span className="cc-fact">
                      <span className="label">Open deals</span>
                      <span>{r.openDeals ? <><b className="num">PKR {short(r.openPkr)}</b> in {plural(r.openDeals, "deal")}</> : <span className="mute">None right now</span>}</span>
                    </span>
                    <span className="cc-fact">
                      <span className="label">Recent contact</span>
                      <Over balls={r.balls} />
                    </span>
                  </span>
                  <span className="btn sm dark cc-open">Open client</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="tbl acc-tbl">
            <thead>
              <tr>
                <th>Company</th>
                <th>Type</th>
                <th>How they feel</th>
                <th>Looked after by</th>
                <th>Renewal</th>
                <th>Next audit</th>
                <th className="r">Open deals</th>
                <th>Recent contact</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const rn = renewsIn(r.renewalDate, now);
                return (
                  <tr key={r.id} className={`row-link${r.health === "red" ? " is-stalled" : ""}`}>
                    <td>
                      <span className="tbl-co">
                        <Monogram name={r.name} size={32} />
                        <span className="who">
                          <Link className="cover" href={`/accounts/${r.id}`}>
                            <b>{r.name}</b>
                          </Link>
                          <small>{[[r.city, r.country].filter(Boolean).join(", "), r.industry].filter(Boolean).join(" · ") || "—"}</small>
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className={`type-badge ${r.kind}`} title={KIND_TITLE[r.kind]}>
                        {KIND_NAME[r.kind]}
                      </span>
                    </td>
                    <td className="nowrap">
                      <HealthBadge health={r.health} note={r.healthNote} />
                    </td>
                    <td className="who nowrap">
                      <b>{r.ownerName ?? <span className="mute">No account manager</span>}</b>
                      <small>{r.salesOwnerName ? `Sales: ${r.salesOwnerName}` : "No sales person"}</small>
                    </td>
                    <td className="nowrap">
                      <span className={`renew ${rn.tone}`}>{rn.text}</span>
                    </td>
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
                          <small>{plural(r.openDeals, "open deal")}</small>
                        </>
                      ) : (
                        <span className="mute">None</span>
                      )}
                    </td>
                    <td>
                      <Over balls={r.balls} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <div className="tbl-foot">
          <span>
            <b>{rows.length}</b> shown
          </span>
          <span>
            Open deals worth <b>PKR {short(openValue)}</b>
          </span>
          <BallLegend />
        </div>
      )}
    </>
  );
}
