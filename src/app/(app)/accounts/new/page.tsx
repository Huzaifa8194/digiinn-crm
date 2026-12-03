import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { activePeople } from "@/lib/data/accounts";
import { createAccountAction } from "@/lib/actions/accounts";
import { ActionForm } from "../../leads/_ui/form-kit";
import "../../leads/_ui/kit.css";
import "../accounts.css";

export const metadata = { title: "New account" };

export default async function NewAccountPage() {
  const user = await requireUser();
  requireCan(user, "accounts");
  if (user.role !== "admin" && user.role !== "sales") redirect("/accounts?denied=accountCreate");
  const people = await activePeople();
  const sellers = people.filter((p) => p.role !== "delivery");

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/accounts">Accounts</Link>
        <span aria-hidden>/</span>
        <span>New account</span>
      </nav>
      <div className="page-head">
        <h1>New account</h1>
        <p className="sub">Prospects, clients and partners. Website leads become accounts on their own when you convert them.</p>
      </div>

      <section className="panel acc-new" aria-labelledby="na-h">
        <h2 className="panel-h" id="na-h">
          Account
        </h2>
        <div className="panel-b">
          <ActionForm action={createAccountAction} submit="Create account" pending="Creating…" tone="primary" className="sheet-form">
            <div className="form-grid">
              <label className="field full">
                <span>Name</span>
                <input className="input" name="name" required minLength={2} maxLength={160} autoFocus placeholder="Margalla Capital Bank" />
              </label>
              <label className="field">
                <span>Kind</span>
                <select className="select" name="kind" defaultValue="prospect">
                  <option value="prospect">Prospect</option>
                  <option value="client">Client</option>
                  <option value="partner">Partner</option>
                </select>
              </label>
              <label className="field">
                <span>Industry</span>
                <input className="input" name="industry" maxLength={80} placeholder="Banking, Telecom, Healthcare…" />
              </label>
              <label className="field">
                <span>City</span>
                <input className="input" name="city" maxLength={80} placeholder="Islamabad" />
              </label>
              <label className="field">
                <span>Country</span>
                <input className="input" name="country" maxLength={80} defaultValue="Pakistan" />
              </label>
              <label className="field full">
                <span>Website</span>
                <input className="input" name="website" maxLength={200} placeholder="example.com.pk" />
              </label>
              <label className="field">
                <span>Account manager</span>
                <select className="select" name="ownerId" defaultValue="">
                  <option value="">None yet (set when it becomes a client)</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.role})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Sales owner</span>
                <select className="select" name="salesOwnerId" defaultValue={sellers.some((p) => p.id === user.id) ? user.id : ""}>
                  <option value="">None</option>
                  {sellers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.id === user.id ? " (you)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="hint-line">Every account needs an owner and a next step. You can set the next step, renewal and audit dates on the account once it exists.</p>
          </ActionForm>
        </div>
      </section>
    </>
  );
}
