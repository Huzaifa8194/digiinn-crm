import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { KIND_LABEL, convertPrefill, getLead, sellers } from "@/lib/data/leads";
import { convertLeadAction } from "@/lib/actions/leads";
import { LINES, PIPELINES, PRODUCTS } from "@/lib/stages";
import { karachiDate } from "../../_ui/clock";
import { ActionForm } from "../../_ui/form-kit";
import "../../_ui/kit.css";
import "../../leads.css";

export const metadata = { title: "Convert lead to deal" };

const TYPE_LABEL = { service: "Service", tender: "Tender", product: "Product (with POC)", partner: "Partner-registered" } as const;

export default async function ConvertPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  requireCan(user, "leads");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const lead = await getLead(id);
  if (!lead) notFound();
  if (!["new", "contacted", "qualified"].includes(lead.status)) redirect(`/leads/${id}`);

  const db = await getDb();
  const [pre, people, accounts] = await Promise.all([
    convertPrefill(lead),
    sellers(),
    db.select({ id: schema.accounts.id, name: schema.accounts.name, kind: schema.accounts.kind }).from(schema.accounts).orderBy(asc(schema.accounts.name)),
  ]);
  const who = lead.name || lead.email;
  const defaultOwner = people.some((p) => p.id === lead.ownerId) ? lead.ownerId! : people.some((p) => p.id === user.id) ? user.id : (people[0]?.id ?? "");
  const firstName = lead.name ? lead.name.split(/\s+/)[0] : "";
  const nextStep = lead.kind === "demo" ? `Book the ${pre.product || "product"} demo${firstName ? ` with ${firstName}` : ""}` : lead.kind === "partner" ? `Partner intro call${firstName ? ` with ${firstName}` : ""}` : `Scoping call${firstName ? ` with ${firstName}` : ""}`;

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/leads">Lead inbox</Link>
        <span aria-hidden>/</span>
        <Link href={`/leads/${lead.id}`}>{who}</Link>
        <span aria-hidden>/</span>
        <span>Convert</span>
      </nav>
      <div className="page-head">
        <h1>Convert to deal</h1>
        <p className="sub">
          {KIND_LABEL[lead.kind]} from {who}
          {lead.company ? `, ${lead.company}` : ""}. One step: account, contact and deal, all linked back to this lead.
        </p>
      </div>

      <ActionForm action={convertLeadAction} submit="Convert to deal" pending="Converting…" tone="primary lg" className="convert-form">
        <input type="hidden" name="id" value={lead.id} />

        <section className="panel" aria-labelledby="cv-acc">
          <h2 className="panel-h" id="cv-acc">
            1 · Account
            <span className="aside">{pre.match ? "MATCHED BY COMPANY NAME" : "NO MATCH FOUND"}</span>
          </h2>
          <div className="panel-b">
            <label className="radio-card">
              <input type="radio" name="accountMode" value="existing" defaultChecked={!!pre.match} disabled={accounts.length === 0} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{pre.match ? `Use ${pre.match.name}` : "Use an existing account"}</b>
                <small>
                  {pre.match
                    ? `${pre.match.kind} · ${[pre.match.city, pre.match.country].filter(Boolean).join(", ")}`
                    : "Pick one if the company is already here under another name."}
                </small>
                <select className="select" name="accountId" defaultValue={pre.match?.id ?? ""} style={{ marginTop: 8 }} aria-label="Existing account">
                  <option value="">Choose an account…</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.kind})
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="radio-card">
              <input type="radio" name="accountMode" value="new" defaultChecked={!pre.match} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>Create a new account</b>
                <small>Starts as a prospect owned by the deal owner on the sales side.</small>
              </span>
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Account name</span>
                <input className="input" name="accountName" defaultValue={lead.company || lead.name} maxLength={160} />
              </label>
              <label className="field">
                <span>Kind</span>
                <select className="select" name="accountKind" defaultValue={lead.kind === "partner" ? "partner" : "prospect"}>
                  <option value="prospect">Prospect</option>
                  <option value="partner">Partner</option>
                </select>
              </label>
              <label className="field">
                <span>Country</span>
                <input className="input" name="accountCountry" defaultValue={lead.country} maxLength={80} />
              </label>
              <label className="field">
                <span>City</span>
                <input className="input" name="accountCity" maxLength={80} />
              </label>
              <label className="field">
                <span>Industry</span>
                <input className="input" name="accountIndustry" maxLength={80} placeholder="Banking, Telecom, Healthcare…" />
              </label>
              <label className="field">
                <span>Website</span>
                <input className="input" name="accountWebsite" defaultValue={lead.website} maxLength={200} />
              </label>
            </div>
            <p className="hint-line">The new-account fields are ignored when you use an existing account.</p>
          </div>
        </section>

        <section className="panel" aria-labelledby="cv-con">
          <h2 className="panel-h" id="cv-con">
            2 · Contact
          </h2>
          <div className="panel-b">
            <label className="check">
              <input type="checkbox" name="addContact" defaultChecked />
              Add {lead.name || "the sender"} as a contact on the account
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Name</span>
                <input className="input" name="contactName" defaultValue={lead.name} maxLength={120} />
              </label>
              <label className="field">
                <span>Title</span>
                <input className="input" name="contactTitle" maxLength={120} placeholder="CISO, IT Manager…" />
              </label>
              <label className="field">
                <span>Email</span>
                <input className="input" type="email" name="contactEmail" defaultValue={lead.email} maxLength={254} />
              </label>
              <label className="field">
                <span>Phone</span>
                <input className="input" type="tel" name="contactPhone" defaultValue={lead.phone} maxLength={40} />
              </label>
            </div>
            <p className="hint-line">If the account already has a contact with this email, that contact is kept and no duplicate is made. Roles are set on the account later.</p>
          </div>
        </section>

        <section className="panel" aria-labelledby="cv-deal">
          <h2 className="panel-h" id="cv-deal">
            3 · Deal
          </h2>
          <div className="panel-b">
            <div className="form-grid">
              <label className="field full">
                <span>Deal title</span>
                <input className="input" name="title" defaultValue={pre.title} required minLength={3} maxLength={200} />
              </label>
              <label className="field">
                <span>Type</span>
                <select className="select" name="type" defaultValue={pre.type}>
                  {(Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[]).map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Service line</span>
                <select className="select" name="line" defaultValue={pre.line}>
                  {(Object.keys(LINES) as (keyof typeof LINES)[]).map((l) => (
                    <option key={l} value={l}>
                      {LINES[l].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Product</span>
                <select className="select" name="product" defaultValue={(PRODUCTS as readonly string[]).includes(pre.product) ? pre.product : ""}>
                  <option value="">None</option>
                  {PRODUCTS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Owner</span>
                <select className="select" name="ownerId" defaultValue={defaultOwner} required>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.id === user.id ? " (you)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Value (0 is fine for now)</span>
                <input className="input num" name="value" type="number" min={0} step="any" defaultValue={0} inputMode="decimal" />
              </label>
              <label className="field">
                <span>Currency</span>
                <select className="select" name="currency" defaultValue="PKR">
                  <option value="PKR">PKR</option>
                  <option value="USD">USD</option>
                  <option value="AED">AED</option>
                  <option value="SAR">SAR</option>
                </select>
              </label>
              <label className="field">
                <span>FX rate (PKR per unit)</span>
                <input className="input num" name="fxRate" type="number" min={0} step="any" defaultValue={1} inputMode="decimal" />
              </label>
              <label className="field">
                <span>Next step due</span>
                <input className="input" name="nextStepDue" type="date" defaultValue={karachiDate(new Date(), 2)} />
              </label>
              <label className="field full">
                <span>Next step</span>
                <input className="input" name="nextStep" defaultValue={nextStep} required minLength={3} maxLength={300} />
              </label>
            </div>
            <p className="stage-note">
              Opens at the first stage of its pipeline:{" "}
              {(Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[]).map((t, i) => (
                <span key={t}>
                  {i ? " · " : ""}
                  {TYPE_LABEL[t].split(" ")[0]} → <b>{PIPELINES[t][0].stage}</b>
                </span>
              ))}
              . FX is frozen on the deal and ignored for PKR. Forecast call starts as Pipeline.
            </p>
          </div>
        </section>
      </ActionForm>
    </>
  );
}
