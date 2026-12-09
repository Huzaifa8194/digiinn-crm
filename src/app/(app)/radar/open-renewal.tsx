"use client";

import { useActionState } from "react";
import { openRenewalDeal } from "@/lib/actions/deals";
import { ConfirmSubmit, useFeedback } from "@/components/feedback";
import { FormMsg } from "../deals/form-bits";

/** Opens a renewal deal for this item after a plain confirmation (the item is re-derived and checked on the server). */
export function OpenRenewalButton({ itemKey, account, reason }: { itemKey: string; account: string; reason: string }) {
  const [state, run] = useActionState(openRenewalDeal, undefined);
  useFeedback(state);
  if (state?.ok)
    return (
      <div className="rd-open-ok">
        <FormMsg state={state} />
      </div>
    );
  return (
    <form action={run} className="rd-action">
      <input type="hidden" name="key" value={itemKey} />
      <ConfirmSubmit
        tone="normal"
        className="btn sm dark"
        title={`Open a renewal deal for ${account}?`}
        pendingText="Opening…"
        confirmLabel="Yes, open the deal"
        body={
          <>
            <p>
              Reason: <b>{reason}</b>.
            </p>
            <p style={{ marginTop: 8 }}>This adds a new deal to the Deals board:</p>
            <ul>
              <li>at the first step, with Early confidence;</li>
              <li>owned by the person who looks after {account} (or you, if nobody does);</li>
              <li>priced like their last deal, so you have a starting point;</li>
              <li>with a next step to call them within 2 days.</li>
            </ul>
            <p style={{ marginTop: 8 }}>Nothing is sent to the client. You can change any of it on the deal page.</p>
          </>
        }
      >
        Open renewal deal<span className="sr-only"> for {account}</span>
      </ConfirmSubmit>
      <FormMsg state={state} />
    </form>
  );
}
