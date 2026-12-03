"use client";

import { useActionState } from "react";
import { openRenewalDeal } from "@/lib/actions/deals";
import { FormMsg } from "../deals/form-bits";

/** One click: opens a renewal deal for this radar item (re-derived and checked on the server). */
export function OpenRenewalButton({ itemKey, account }: { itemKey: string; account: string }) {
  const [state, run, pending] = useActionState(openRenewalDeal, undefined);
  if (state?.ok) return <FormMsg state={state} />;
  return (
    <form action={run} className="rd-action">
      <input type="hidden" name="key" value={itemKey} />
      <button className="btn sm dark" disabled={pending} aria-busy={pending} aria-label={`Open renewal deal for ${account}`}>
        {pending ? "Opening…" : "Open renewal deal"}
      </button>
      <FormMsg state={state} />
    </form>
  );
}
