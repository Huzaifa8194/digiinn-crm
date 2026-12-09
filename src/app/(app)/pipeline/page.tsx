import { requireUser } from "@/lib/auth/session";
import { can, requireCan } from "@/lib/auth/rbac";
import {
  listDealOwners,
  listHandoverPending,
  listPipeline,
} from "@/lib/data/deals";
import { PageGuide, Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { FlashFromUrl } from "@/components/feedback";

/** Toasts for actions that redirect here (fixed keys, never user text). */
const FLASH = {
  "deal-deleted": { ok: "Deal deleted.", next: "Its contacts, proposals and handover were removed with it. The activity record keeps a note that it was deleted." },
};
import { DealsBoard, type BoardDeal } from "./deals-board";
import "./pipeline.css";

export const metadata = { title: "Deals" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const user = await requireUser();
  requireCan(user, "pipeline");
  const sp = await searchParams;
  const closed = one(sp.closed) === "1";

  const [{ rows }, owners, pending] = await Promise.all([
    listPipeline({ sort: "value", dir: "desc", closed }),
    listDealOwners(),
    listHandoverPending(),
  ]);

  // Plain, serialisable rows for the interactive board.
  const deals: BoardDeal[] = rows.map((r) => ({
    id: r.id,
    ref: r.ref,
    title: r.title,
    type: r.type,
    line: r.line,
    product: r.product,
    stage: r.stage,
    call: r.call,
    value: r.value,
    currency: r.currency,
    pkr: r.pkr,
    nextStep: r.nextStep,
    nextStepDue: r.nextStepDue,
    handover: r.handover,
    accountId: r.accountId,
    accountName: r.accountName,
    city: r.city,
    ownerId: r.ownerId,
    ownerName: r.ownerName,
    balls: r.balls,
    stalled: r.stalled,
    triggerFramework: r.triggerFramework,
    triggerDeadline: r.triggerDeadline,
  }));

  return (
    <>
    <FlashFromUrl messages={FLASH} />
    <DealsBoard
      guide={
        <PageGuide
          id="deals-v2"
          compact
          title="How the Deals board works"
          art={<Illo name="handshake" size={84} decorative />}
          lead={
            <>
              Each card is one <Term k="deal">deal</Term>. Columns are the{" "}
              <Term k="stage">steps</Term> from first chat to signed.
            </>
          }
          points={[
            "Drag a card to the next column when things move on.",
            "Click a card to log a call, set the next step or change how sure you are.",
            "Red means late. Every change can be undone.",
          ]}
        />
      }
      deals={deals}
      owners={owners.map((o) => ({ id: o.id, name: o.name }))}
      pending={pending.map((p) => ({
        id: p.id,
        title: p.title,
        account: p.account,
        due: p.handoverDue ? p.handoverDue.toISOString() : null,
      }))}
      canEdit={can(user.role, "dealEdit")}
      me={user.id}
      closedShown={closed}
      initial={{
        type: one(sp.type),
        view: one(sp.view),
        q: one(sp.q),
        owner: one(sp.owner),
        line: one(sp.line),
        call: one(sp.call),
        nudge: one(sp.nudge),
      }}
    />
    </>
  );
}
