import Link from "next/link";
import { redirect } from "next/navigation";
import { BuildingsIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { activePeople } from "@/lib/data/accounts";
import { createAccountAction } from "@/lib/actions/accounts";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { ActionForm } from "../../leads/_ui/form-kit";
import "../../leads/_ui/kit.css";
import "../accounts.css";

export const metadata = { title: "Add a client" };

const ROLE_WORD = { admin: "admin", sales: "sales", delivery: "delivery" } as const;

export default async function NewAccountPage() {
  const user = await requireUser();
  requireCan(user, "accounts");
  if (user.role !== "admin" && user.role !== "sales") redirect("/accounts?denied=accountCreate");
  const people = await activePeople();
  const sellers = people.filter((p) => p.role !== "delivery");

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/accounts">Clients</Link>
        <span aria-hidden>/</span>
        <span>Add a client</span>
      </nav>
      <div className="page-head">
        <h1>Add a client</h1>
        <p className="sub">A company we work with, or would like to. Only the name is required; you can fill in the rest later.</p>
      </div>

      <PageGuide
        id="accounts-new"
        title="Adding a company"
        art={<Illo name="people" size={140} />}
        lead={
          <>
            This creates the company&apos;s page (its <Term k="account">client</Term> record). Deals, projects and people are added on that page
            afterwards.
          </>
        }
        points={[
          "Website enquiries add the company for you when you turn them into a deal, so check New enquiries first.",
          "We check the name isn't already used, so you won't create a duplicate.",
        ]}
      />

      <section className="panel acc-new" aria-labelledby="na-h">
        <h2 className="panel-h" id="na-h">
          <BuildingsIcon size={18} weight="duotone" aria-hidden />
          About the company
        </h2>
        <div className="panel-b">
          <ActionForm
            action={createAccountAction}
            submit={
              <>
                <PlusIcon aria-hidden weight="bold" />
                Add this client
              </>
            }
            pending="Adding…"
            tone="primary"
            className="sheet-form"
            hint="You'll go straight to the new client's page, where you can add people and a next step."
          >
            <div className="form-grid">
              <label className="field full">
                <span>Company name (required)</span>
                <input className="input" name="name" required minLength={2} maxLength={160} autoFocus placeholder="Margalla Capital Bank" />
                <small className="next-hint">The name everyone uses for them. At least 2 characters.</small>
              </label>
              <fieldset className="field full kind-pick">
                <legend className="label">What are they to us?</legend>
                <label className="radio-card">
                  <input type="radio" name="kind" value="prospect" defaultChecked />
                  <span>
                    <b>Prospect</b>
                    <small>Might buy from us. No signed work yet. (Most new companies.)</small>
                  </span>
                </label>
                <label className="radio-card">
                  <input type="radio" name="kind" value="client" />
                  <span>
                    <b>Client</b>
                    <small>Already paying us for work.</small>
                  </span>
                </label>
                <label className="radio-card">
                  <input type="radio" name="kind" value="partner" />
                  <span>
                    <b>Partner</b>
                    <small>Sells or recommends our work to their own customers.</small>
                  </span>
                </label>
              </fieldset>
              <label className="field">
                <span>Industry</span>
                <input className="input" name="industry" maxLength={80} placeholder="Banking, Telecom, Healthcare…" />
              </label>
              <label className="field">
                <span>Website</span>
                <input className="input" name="website" maxLength={200} placeholder="example.com.pk" />
              </label>
              <label className="field">
                <span>City</span>
                <input className="input" name="city" maxLength={80} placeholder="Islamabad" />
              </label>
              <label className="field">
                <span>Country</span>
                <input className="input" name="country" maxLength={80} defaultValue="Pakistan" />
              </label>
              <label className="field">
                <span>Account manager</span>
                <select className="select" name="ownerId" defaultValue="">
                  <option value="">Nobody yet (usually set once they become a client)</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({ROLE_WORD[p.role]})
                    </option>
                  ))}
                </select>
                <small className="next-hint">Looks after the relationship once work is signed.</small>
              </label>
              <label className="field">
                <span>Sales person</span>
                <select className="select" name="salesOwnerId" defaultValue={sellers.some((p) => p.id === user.id) ? user.id : ""}>
                  <option value="">Nobody yet</option>
                  {sellers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.id === user.id ? " (you)" : ""}
                    </option>
                  ))}
                </select>
                <small className="next-hint">Finds and wins new work with them.</small>
              </label>
            </div>
          </ActionForm>
        </div>
      </section>
    </>
  );
}
