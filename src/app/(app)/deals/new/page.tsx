import Link from "next/link";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getDealFormOptions } from "@/lib/data/deals";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { NewDealForm } from "./new-deal-form";
import "../deals.css";

export const metadata = { title: "New deal" };

export default async function NewDealPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  requireCan(user, "dealEdit");
  const sp = await searchParams;
  const preset = z.uuid().safeParse(Array.isArray(sp.account) ? sp.account[0] : sp.account);
  const { accounts, partners, owners } = await getDealFormOptions();
  const presetAccount = preset.success && accounts.some((a) => a.id === preset.data) ? preset.data : undefined;

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/pipeline">Deals</Link>
        <span aria-hidden>/</span>
        <span aria-current="page">New deal</span>
      </nav>
      <div className="page-head">
        <h1>New deal</h1>
        <span className="sub">Four short steps. Only the fields marked (required) are needed now.</span>
      </div>
      <PageGuide
        id="deal-new"
        title="Starting a new deal"
        art={<Illo name="handshake" size={150} />}
        lead={
          <>
            A <Term k="deal" /> is one piece of work we&apos;re trying to sell, with a price. Write down who it&apos;s for, what it is, roughly how much,
            and what happens next. It takes about a minute.
          </>
        }
        points={[
          "Not sure of the price yet? Leave it at 0 and update it later.",
          "The deal starts at the first step and moves forward as things happen.",
          "The next step and its date go on the owner's to-do list.",
        ]}
      />
      {owners.length === 0 ? (
        <div className="panel empty-state">
          <Illo name="people" size={120} />
          <b>Nobody can own a deal yet</b>
          <p>Every deal needs an owner from sales or an admin. An admin needs to add at least one active sales person first.</p>
          <Link href="/pipeline" className="btn">
            Back to Deals
          </Link>
        </div>
      ) : (
        <NewDealForm
          accounts={accounts.filter((a) => a.kind !== "partner")}
          partners={partners}
          owners={owners}
          me={user.id}
          presetAccount={presetAccount}
        />
      )}
    </>
  );
}
