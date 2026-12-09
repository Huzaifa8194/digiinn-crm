import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { BuildingsIcon, FlagIcon, HandshakeIcon, UserCircleIcon } from "@phosphor-icons/react/ssr";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { KIND_LABEL, convertPrefill, getLead, sellers } from "@/lib/data/leads";
import { convertLeadAction } from "@/lib/actions/leads";
import { LINES, PIPELINES, PRODUCTS } from "@/lib/stages";
import { PageGuide, Term, Visibility } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { karachiDate } from "../../_ui/clock";
import { ActionForm } from "../../_ui/form-kit";
import { ConvertSummary } from "./summary";
import "../../_ui/kit.css";
import "../../leads.css";

export const metadata = { title: "Turn an enquiry into a deal" };

const TYPE_LABEL = {
  service: "A service (e.g. a pentest or an audit)",
  tender: "A tender (formal bid, often a bank or government)",
  product: "One of our products (with a trial first)",
  partner: "Through a partner (they sell, we deliver)",
} as const;

function Step({ n, icon, title, sub, children, id }: { n: number; icon: React.ReactNode; title: React.ReactNode; sub: string; children: React.ReactNode; id: string }) {
  return (
    <section className="cv-step" aria-labelledby={id}>
      <header className="cv-step-h">
        <span className="cv-n" aria-hidden>
          {n}
        </span>
        <span className="cv-ico" aria-hidden>
          {icon}
        </span>
        <div>
          <h2 id={id}>{title}</h2>
          <p>{sub}</p>
        </div>
      </header>
      <div className="cv-step-b">{children}</div>
    </section>
  );
}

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
  const nextStep =
    lead.kind === "demo"
      ? `Book the ${pre.product || "product"} demo${firstName ? ` with ${firstName}` : ""}`
      : lead.kind === "partner"
        ? `Partner intro call${firstName ? ` with ${firstName}` : ""}`
        : `Scoping call${firstName ? ` with ${firstName}` : ""}`;

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/leads">New enquiries</Link>
        <span aria-hidden>/</span>
        <Link href={`/leads/${lead.id}`}>{lead.company || who}</Link>
        <span aria-hidden>/</span>
        <span>Turn into a deal</span>
      </nav>
      <div className="page-head">
        <h1>Turn this enquiry into a deal</h1>
        <p className="sub">
          {KIND_LABEL[lead.kind]} from {who}
          {lead.company ? `, ${lead.company}` : ""}. Four short steps; we&apos;ve filled in what we could.
        </p>
      </div>

      <PageGuide
        id="lead-convert"
        title="What does “turning into a deal” do?"
        art={<Illo name="handshake" size={140} />}
        lead={
          <>
            A <Term k="deal">deal</Term> is work we&apos;re trying to sell, with a price. This form creates everything the deal needs in one go:
            the client company, the person we spoke to, and the deal itself, all linked back to this enquiry.
          </>
        }
        points={[
          "Check each step. Most answers are already filled in from the enquiry.",
          "Nothing is created until you press “Create the deal” and confirm.",
          "Not sure about the value? Leave it at 0 and update it later on the deal.",
        ]}
      />

      <ActionForm
        action={convertLeadAction}
        submit={
          <>
            <HandshakeIcon aria-hidden />
            Create the deal
          </>
        }
        pending="Creating…"
        tone="primary lg"
        className="convert-form"
        confirm={{
          title: "Create these now?",
          body: <ConvertSummary />,
          confirmLabel: "Yes, create them",
          tone: "normal",
        }}
        hint="You'll go straight to the new deal's page."
      >
        <input type="hidden" name="id" value={lead.id} />

        <Step n={1} id="cv-acc" icon={<BuildingsIcon size={22} weight="duotone" />} title={<>The client</>} sub="Which company is this deal with?">
          {pre.match && <p className="msg ok">We already have a client called “{pre.match.name}”, so it&apos;s chosen for you.</p>}
          <label className="radio-card">
            <input type="radio" name="accountMode" value="existing" defaultChecked={!!pre.match} disabled={accounts.length === 0} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>{pre.match ? `Use ${pre.match.name}` : "Use a client we already have"}</b>
              <small>
                {pre.match
                  ? `${pre.match.kind} · ${[pre.match.city, pre.match.country].filter(Boolean).join(", ")}`
                  : accounts.length === 0
                    ? "There are no clients in the CRM yet, so add a new one below."
                    : "Pick it here if the company is already in the CRM, maybe under a slightly different name."}
              </small>
              <select className="select" name="accountId" defaultValue={pre.match?.id ?? ""} style={{ marginTop: 8 }} aria-label="Client we already have" disabled={accounts.length === 0}>
                <option value="">Choose a client…</option>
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
              <b>Add a new client</b>
              <small>Fill in the details below. It starts as a prospect (a company that might buy).</small>
            </span>
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Company name (required for a new client)</span>
              <input className="input" name="accountName" defaultValue={lead.company || lead.name} maxLength={160} />
            </label>
            <label className="field">
              <span>What are they to us?</span>
              <select className="select" name="accountKind" defaultValue={lead.kind === "partner" ? "partner" : "prospect"}>
                <option value="prospect">Prospect: might buy from us</option>
                <option value="partner">Partner: sells our work to others</option>
              </select>
            </label>
            <label className="field">
              <span>Country</span>
              <input className="input" name="accountCountry" defaultValue={lead.country} maxLength={80} />
            </label>
            <label className="field">
              <span>City</span>
              <input className="input" name="accountCity" maxLength={80} placeholder="Karachi" />
            </label>
            <label className="field">
              <span>Industry</span>
              <input className="input" name="accountIndustry" maxLength={80} placeholder="Banking, Telecom, Healthcare…" />
            </label>
            <label className="field">
              <span>Website</span>
              <input className="input" name="accountWebsite" defaultValue={lead.website} maxLength={200} placeholder="example.com.pk" />
            </label>
          </div>
          <p className="next-hint">If you chose a client we already have, these new-client boxes are ignored.</p>
        </Step>

        <Step
          n={2}
          id="cv-con"
          icon={<UserCircleIcon size={22} weight="duotone" />}
          title={<>The person</>}
          sub={`Who did we talk to${lead.company ? ` at ${lead.company}` : ""}?`}
        >
          <div className="row">
            <label className="check">
              <input type="checkbox" name="addContact" defaultChecked />
              Save {lead.name || "the sender"} as a person at this client
            </label>
            <Visibility>Only sales and admins see contact details</Visibility>
          </div>
          <div className="form-grid">
            <label className="field">
              <span>Name</span>
              <input className="input" name="contactName" defaultValue={lead.name} maxLength={120} />
            </label>
            <label className="field">
              <span>Job title</span>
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
          <p className="next-hint">If this client already has someone with the same email, we keep that person and don&apos;t make a copy. You can add their roles later on the client page.</p>
        </Step>

        <Step n={3} id="cv-deal" icon={<HandshakeIcon size={22} weight="duotone" />} title={<>The deal</>} sub="What are we selling, roughly for how much, and who looks after it?">
          <div className="form-grid">
            <label className="field full">
              <span>Deal name (required)</span>
              <input className="input" name="title" defaultValue={pre.title} maxLength={200} />
              <small className="next-hint">A short name everyone will recognise, e.g. “Web app pentest”.</small>
            </label>
            <label className="field full">
              <span>What kind of deal is it?</span>
              <select className="select" name="type" defaultValue={pre.type}>
                {(Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              <small className="next-hint">This decides the steps the deal goes through.</small>
            </label>
            <label className="field">
              <span>Which service is it for?</span>
              <select className="select" name="line" defaultValue={pre.line}>
                {(Object.keys(LINES) as (keyof typeof LINES)[]).map((l) => (
                  <option key={l} value={l}>
                    {LINES[l].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Product (if any)</span>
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
              <span>Who looks after the deal?</span>
              <select className="select" name="ownerId" defaultValue={defaultOwner}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === user.id ? " (you)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Rough value (0 is fine for now)</span>
              <input className="input num" name="value" type="number" min={0} step="any" defaultValue={0} inputMode="decimal" />
            </label>
            <label className="field">
              <span>Currency</span>
              <select className="select" name="currency" defaultValue="PKR">
                <option value="PKR">PKR (rupees)</option>
                <option value="USD">USD (US dollars)</option>
                <option value="AED">AED (UAE dirhams)</option>
                <option value="SAR">SAR (Saudi riyals)</option>
              </select>
            </label>
            <label className="field">
              <span>Exchange rate (only if not PKR)</span>
              <input className="input num" name="fxRate" type="number" min={0} step="any" defaultValue={1} inputMode="decimal" />
              <small className="next-hint">How many rupees one dollar, dirham or riyal is worth today. Ignored for PKR.</small>
            </label>
          </div>
          <p className="next-hint">
            The deal starts at its first step:{" "}
            {(Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[]).map((t, i) => (
              <span key={t}>
                {i ? " · " : ""}
                {t === "service" ? "Service" : t === "tender" ? "Tender" : t === "product" ? "Product" : "Partner"} → <b>{PIPELINES[t][0].stage}</b>
              </span>
            ))}
            . Confidence starts as “Early”.
          </p>
        </Step>

        <Step n={4} id="cv-next" icon={<FlagIcon size={22} weight="duotone" />} title={<Term k="nextStep">Next step</Term>} sub="Every deal always has one thing to do next, and a date.">
          <div className="form-grid">
            <label className="field full">
              <span>What happens next? (required)</span>
              <input className="input" name="nextStep" defaultValue={nextStep} maxLength={300} />
            </label>
            <label className="field">
              <span>By when?</span>
              <input className="input" name="nextStepDue" type="date" defaultValue={karachiDate(new Date(), 2)} />
              <small className="next-hint">On that day it shows on the owner&apos;s Today page.</small>
            </label>
          </div>
        </Step>
      </ActionForm>
    </>
  );
}
