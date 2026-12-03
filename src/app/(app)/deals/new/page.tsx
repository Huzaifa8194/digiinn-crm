import Link from "next/link";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getDealFormOptions } from "@/lib/data/deals";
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
        <Link href="/pipeline">Pipeline</Link>
        <span aria-hidden>/</span>
        <span aria-current="page">New deal</span>
      </nav>
      <div className="page-head">
        <h1>New deal</h1>
        <span className="sub">Every deal starts with an owner and a next step. It opens at the first stage of its pipeline.</span>
      </div>
      {owners.length === 0 ? (
        <div className="panel empty">
          <b>No one can own a deal yet</b>
          An admin needs to add at least one active sales user in People &amp; access.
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
