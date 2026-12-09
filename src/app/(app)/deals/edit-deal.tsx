"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { PencilSimple, X } from "@phosphor-icons/react";
import { loadDealForEdit, updateDealDetails, type DealEditData } from "@/lib/actions/deals";
import { SubmitButton, useFeedback } from "@/components/feedback";
import { useKeptAction } from "@/components/keep-form";
import { NumberInput } from "@/components/number-input";
import { LINES, LOST, PIPELINES, PRODUCTS, type DealType, type Line } from "@/lib/stages";
import { FormMsg } from "./form-bits";
import { DeleteDeal } from "./[id]/deal-forms";
import { CALLS, CURRENCIES, DEAL_TYPES, FX_DEFAULT, TRIGGER_KINDS, stepMeans, type Currency } from "./rules";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const stepsOf = (t: DealType) => PIPELINES[t].map((s) => s.stage);

/**
 * "Edit details" button + window. Loads the whole deal when opened, so it works the same from the
 * deal page and from the Deals board's quick panel. Every field on "About this deal" is editable here.
 */
export function EditDealButton({ dealId, className = "btn sm", label = "Edit details" }: { dealId: string; className?: string; label?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [data, setData] = useState<DealEditData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [loading, start] = useTransition();

  const open = () => {
    dialog.current?.showModal();
    setErr(null);
    setData(null);
    setRound((n) => n + 1);
    start(async () => {
      const r = await loadDealForEdit(dealId);
      if ("error" in r) setErr(r.error);
      else setData(r);
    });
  };
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className={className} onClick={open}>
        <PencilSimple size={15} aria-hidden />
        {label}
      </button>
      <dialog ref={dialog} className="sheet wide" aria-labelledby={titleId}>
        <div className="sheet-h">
          <h2 id={titleId}>Edit deal{data ? ` · ${data.deal.ref}` : ""}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="sheet-b">
          {err ? (
            <div className="ed-sec">
              <p className="msg error">{err}</p>
            </div>
          ) : !data || loading ? (
            <p className="ed-loading" role="status">
              Loading the deal…
            </p>
          ) : (
            <EditDealForm key={round} data={data} onDone={close} />
          )}
        </div>
      </dialog>
    </>
  );
}

function Section({ n, title, lead, children }: { n: number; title: string; lead?: string; children: React.ReactNode }) {
  return (
    <section className="ed-sec">
      <h3 className="ed-sec-h">
        <span className="ed-n" aria-hidden>
          {n}
        </span>
        <b>{title}</b>
        {lead && <span>{lead}</span>}
      </h3>
      {children}
    </section>
  );
}

function EditDealForm({ data, onDone }: { data: DealEditData; onDone: () => void }) {
  const d = data.deal;
  const [state, run, , ref] = useKeptAction(updateDealDetails, "always");
  useFeedback(state);
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);

  const [type, setType] = useState<DealType>(d.type);
  const [line, setLine] = useState<Line>(d.line as Line);
  const [stage, setStage] = useState(d.stage);
  const [cur, setCur] = useState<Currency>(d.currency as Currency);
  const [rate, setRate] = useState(fmt.format(Number(d.fxRate || 1)));

  const steps = stepsOf(type);
  const effLine: Line = type === "product" ? "product" : line;
  const people = [...data.owners, ...data.extraPeople];
  const isWon = d.stage === "Won";

  const pickType = (t: DealType) => {
    setType(t);
    if (t === "product") setLine("product");
    else if (line === "product") setLine("offensive");
    // Keep the step if the new kind has one with the same name; otherwise start at its first step.
    if (stage !== LOST && !stepsOf(t).includes(stage)) setStage(stepsOf(t)[0]);
  };

  const lockNote = data.locked;

  return (
    <>
    <form ref={ref} action={run} className="ed-form" noValidate>
      <input type="hidden" name="dealId" value={d.id} />

      <Section n={1} title="The deal" lead="What it is and who it's for.">
        {lockNote && <p className="ed-lock">Delivery started a project from this deal, so its client, kind and step are locked. Everything else can change.</p>}
        <div className="ed-grid">
          <label className="field full">
            <span>Deal name (required)</span>
            <input className="input" name="title" defaultValue={d.title} required minLength={3} maxLength={160} />
          </label>
          <label className="field">
            <span>Client</span>
            <select className="select" name={lockNote ? undefined : "accountId"} defaultValue={d.accountId} disabled={lockNote}>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.city ? ` · ${a.city}` : ""}
                </option>
              ))}
            </select>
            {lockNote && <input type="hidden" name="accountId" value={d.accountId} />}
          </label>
          <label className="field">
            <span>Kind of deal</span>
            <select className="select" name={lockNote ? undefined : "type"} value={type} onChange={(e) => pickType(e.target.value as DealType)} disabled={lockNote}>
              {DEAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            {lockNote && <input type="hidden" name="type" value={type} />}
            <small className="ed-hint">{DEAL_TYPES.find((t) => t.value === type)?.plain}</small>
          </label>
          <label className="field">
            <span>Service</span>
            <select className="select" name={type === "product" ? undefined : "line"} value={effLine} onChange={(e) => setLine(e.target.value as Line)} disabled={type === "product"}>
              {(Object.keys(LINES) as Line[]).map((l) => (
                <option key={l} value={l}>
                  {LINES[l].label}
                </option>
              ))}
            </select>
            {type === "product" && <input type="hidden" name="line" value="product" />}
          </label>
          {effLine === "product" ? (
            <label className="field">
              <span>Which product</span>
              <select className="select" name="product" defaultValue={d.product}>
                <option value="">Pick a product</option>
                {PRODUCTS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="product" value="" />
          )}
          {type === "partner" ? (
            <label className="field">
              <span>Partner who registered it</span>
              <select className="select" name="partnerAccountId" defaultValue={d.partnerAccountId}>
                <option value="">Pick the partner</option>
                {data.partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="partnerAccountId" value="" />
          )}
        </div>
      </Section>

      <Section n={2} title="Where it stands" lead="Step, how sure you are, and what's next.">
        <div className="ed-grid">
          <label className="field">
            <span>Step</span>
            <select className="select" name={lockNote ? undefined : "stage"} value={stage} onChange={(e) => setStage(e.target.value)} disabled={lockNote}>
              {steps.map((s, i) => (
                <option key={s} value={s}>
                  {i + 1}. {s}
                  {s === d.stage ? " (now)" : ""}
                </option>
              ))}
              <option value={LOST}>Lost{d.stage === LOST ? " (now)" : ""}</option>
            </select>
            {lockNote && <input type="hidden" name="stage" value={stage} />}
            {stage !== d.stage && (
              <small className="ed-hint">
                {stage === "Won"
                  ? "Saving marks it won: a handover form opens and Delivery gets 3 working days to accept it."
                  : stage === LOST
                    ? "Saving marks it lost: it leaves the board and stops counting toward the goal."
                    : d.stage === "Won"
                      ? "Saving moves it back from Won: the handover is cancelled until it's won again."
                      : stepMeans(stage) ?? ""}
              </small>
            )}
          </label>
          <label className="field">
            <span>Expected to sign by</span>
            <input className="input" type="date" name="expectedClose" defaultValue={d.expectedClose} />
          </label>
          {(stage === LOST || d.stage === LOST) && (
            <label className="field full">
              <span>Why it was lost{stage === LOST && d.stage !== LOST ? " (required)" : ""}</span>
              <textarea className="textarea" name="lostReason" defaultValue={d.lostReason} maxLength={300} rows={2} placeholder="Their budget moved to next year, they chose another company…" />
            </label>
          )}
          <div className="field full">
            <span>How sure are you?</span>
            <div className="ed-calls" role="radiogroup" aria-label="How sure are you?">
              {CALLS.map((c) => (
                <label key={c.value} className="ed-call">
                  <input type="radio" name="call" value={c.value} defaultChecked={d.call === c.value} />
                  <b>{c.label}</b>
                  <small>{c.plain}</small>
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            <span>Next step</span>
            <input className="input" name="nextStep" defaultValue={d.nextStep} maxLength={200} placeholder="Send the revised price to Ali in procurement" />
          </label>
          <label className="field">
            <span>Next step by</span>
            <input className="input" type="date" name="nextStepDue" defaultValue={d.nextStepDue} />
          </label>
        </div>
      </Section>

      <Section n={3} title="Money" lead="The price as the client will pay it.">
        <div className="ed-grid three">
          <label className="field">
            <span>Price</span>
            <NumberInput name="value" unit={cur} defaultValue={fmt.format(Number(d.value || 0))} placeholder="3,000,000 or 3M" />
          </label>
          <label className="field">
            <span>Currency</span>
            <select
              className="select"
              name="currency"
              value={cur}
              onChange={(e) => {
                const c = e.target.value as Currency;
                setCur(c);
                setRate(c === d.currency ? fmt.format(Number(d.fxRate || 1)) : String(FX_DEFAULT[c]));
              }}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {cur === "PKR" ? (
            <input type="hidden" name="fxRate" value="1" />
          ) : (
            <label className="field">
              <span>Rate (PKR per {cur})</span>
              <NumberInput name="fxRate" value={rate} onValueChange={setRate} />
            </label>
          )}
          <label className="field">
            <span>Size of the work (days)</span>
            <NumberInput name="effortDays" defaultValue={d.effortDays} placeholder="Not sized yet" />
          </label>
        </div>
      </Section>

      <Section n={4} title="Why they're buying, and who" lead="Leave anything you don't know empty.">
        <div className="ed-grid">
          <label className="field">
            <span>Why they&apos;re buying</span>
            <select className="select" name="triggerKind" defaultValue={d.triggerKind}>
              <option value="">Not known yet</option>
              {TRIGGER_KINDS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Rule or standard behind it</span>
            <input className="input" name="triggerFramework" defaultValue={d.triggerFramework} maxLength={120} placeholder="PCI DSS, SBP rules, ISO 27001…" />
          </label>
          <label className="field">
            <span>Their deadline</span>
            <input className="input" type="date" name="triggerDeadline" defaultValue={d.triggerDeadline} />
          </label>
          <label className="field">
            <span>Who holds the budget</span>
            <input className="input" name="budgetHolder" defaultValue={d.budgetHolder} maxLength={120} placeholder="Their finance head, IT director…" />
          </label>
          <label className="field">
            <span>How they buy</span>
            <input className="input" name="procurementRoute" defaultValue={d.procurementRoute} maxLength={120} placeholder="Direct order, 3 quotes, public tender" />
          </label>
          <label className="field">
            <span>Owner</span>
            <select className="select" name="ownerId" defaultValue={d.ownerId}>
              {!d.ownerId && <option value="">Pick someone</option>}
              {people.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Found by</span>
            <select className="select" name="sourcedById" defaultValue={d.sourcedById}>
              <option value="">Not recorded</option>
              {people.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          {isWon ? (
            <label className="field">
              <span>Won by</span>
              <select className="select" name="closedById" defaultValue={d.closedById}>
                <option value="">Not recorded</option>
                {people.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="closedById" value={d.closedById} />
          )}
        </div>
      </Section>

      {type === "tender" ? (
        <Section n={5} title="Tender" lead="Dates from the tender notice.">
          <div className="ed-grid">
            <label className="field">
              <span>Tender number</span>
              <input className="input" name="tenderNumber" defaultValue={d.tenderNumber} maxLength={80} />
            </label>
            <label className="field">
              <span>Pre-bid meeting</span>
              <input className="input" type="date" name="tenderPrebid" defaultValue={d.tenderPrebid} />
            </label>
            <label className="field">
              <span>Submit by</span>
              <input className="input" type="date" name="tenderSubmission" defaultValue={d.tenderSubmission} />
            </label>
            <label className="field">
              <span>Bid security back by</span>
              <input className="input" type="date" name="tenderBondReturn" defaultValue={d.tenderBondReturn} />
            </label>
          </div>
        </Section>
      ) : (
        <>
          <input type="hidden" name="tenderNumber" value={d.tenderNumber} />
          <input type="hidden" name="tenderPrebid" value={d.tenderPrebid} />
          <input type="hidden" name="tenderSubmission" value={d.tenderSubmission} />
          <input type="hidden" name="tenderBondReturn" value={d.tenderBondReturn} />
        </>
      )}

      <div className="ed-foot">
        <FormMsg state={state} />
        <SubmitButton className="btn dark">Save changes</SubmitButton>
        <button type="button" className="btn ghost" onClick={onDone}>
          Cancel
        </button>
        <span className="spacer" />
        <small className="mute">Every change is noted in the activity record.</small>
      </div>
    </form>
    {data.canDelete && (
      <div className="ed-danger">
        <h3>Delete this deal</h3>
        <p>Only for mistakes, like a duplicate or the wrong client. If the client said no, set the step to Lost instead.</p>
        <DeleteDeal dealId={d.id} dealRef={d.ref} title={d.title} />
      </div>
    )}
    </>
  );
}
