"use client";

import Link from "next/link";
import { useState } from "react";
import { useKeptAction } from "@/components/keep-form";
import { NumberInput } from "@/components/number-input";
import { Briefcase, Buildings, CalendarCheck, CurrencyCircleDollar, Gavel, Handshake, Package, PlusCircle, Storefront, type Icon } from "@phosphor-icons/react";
import { createDeal } from "@/lib/actions/deals";
import { LINES, PRODUCTS, type DealType, type Line } from "@/lib/stages";
import { NextHint, SubmitButton, useFeedback } from "@/components/feedback";
import { Term } from "@/components/help";
import { FormMsg } from "../form-bits";
import { CALLS, CURRENCIES, DEAL_TYPES, FX_DEFAULT, TRIGGER_KINDS, addDaysIso, todayIso, type Currency } from "../rules";

type Opt = { id: string; name: string; city?: string };

const TYPE_ICON: Record<DealType, Icon> = { service: Briefcase, tender: Gavel, product: Package, partner: Handshake };

function StepHead({ n, title, lead, icon: I }: { n: number; title: string; lead: string; icon: Icon }) {
  return (
    <header className="nd-head">
      <span className="nd-n" aria-hidden>
        {n}
      </span>
      <div>
        <h2 id={`nd-s${n}`}>
          <span className="sr-only">Step {n}: </span>
          {title}
        </h2>
        <p>{lead}</p>
      </div>
      <I size={30} weight="duotone" className="nd-icon" aria-hidden />
    </header>
  );
}

export function NewDealForm({
  accounts,
  partners,
  owners,
  me,
  presetAccount,
}: {
  accounts: Opt[];
  partners: Opt[];
  owners: { id: string; name: string }[];
  me: string;
  presetAccount?: string;
}) {
  const [state, run, , ref] = useKeptAction(createDeal);
  useFeedback(state);
  const [mode, setMode] = useState<"existing" | "new">(accounts.length ? "existing" : "new");
  const [type, setType] = useState<DealType>("service");
  const [line, setLine] = useState<Line>("offensive");
  const [currency, setCurrency] = useState<Currency>("PKR");
  const [fx, setFx] = useState("1");
  const today = todayIso();
  const effectiveLine: Line = type === "product" ? "product" : line;

  return (
    <form ref={ref} action={run} className="dd-new" noValidate>
      {/* 1. Which client? */}
      <section className="panel nd-step" aria-labelledby="nd-s1">
        <StepHead n={1} title="Which client?" lead="The company we're selling to." icon={Buildings} />
        <div className="nd-body form-grid">
          <div className="field full">
            <span id="nd-mode" className="sr-only">
              Is the client already in the CRM?
            </span>
            <div className="dd-choices dd-choices-2" role="radiogroup" aria-labelledby="nd-mode">
              <label className="dd-choice">
                <input type="radio" className="sr-only" name="accountMode" value="existing" checked={mode === "existing"} onChange={() => setMode("existing")} disabled={!accounts.length} />
                <span className="dd-choice-top">
                  <Buildings size={20} weight="duotone" aria-hidden />
                  Already in the CRM
                </span>
                <small>{accounts.length ? "Pick them from the list." : "No clients yet: add a new company instead."}</small>
              </label>
              <label className="dd-choice">
                <input type="radio" className="sr-only" name="accountMode" value="new" checked={mode === "new"} onChange={() => setMode("new")} />
                <span className="dd-choice-top">
                  <PlusCircle size={20} weight="duotone" aria-hidden />A new company
                </span>
                <small>We&apos;ll add them as a client as well.</small>
              </label>
            </div>
          </div>
          {mode === "existing" ? (
            <label className="field full">
              <span>Client (required)</span>
              <select className="select" name="accountId" defaultValue={presetAccount ?? ""} required>
                <option value="" disabled>
                  Pick a client…
                </option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.city ? ` · ${a.city}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="field full">
                <span>Company name (required)</span>
                <input className="input" name="newAccountName" required maxLength={160} placeholder="As the company writes it, e.g. Northern Bank Ltd" />
              </label>
              <label className="field">
                <span>City</span>
                <input className="input" name="newAccountCity" maxLength={80} placeholder="Lahore" />
              </label>
              <label className="field">
                <span>Country</span>
                <input className="input" name="newAccountCountry" maxLength={80} defaultValue="Pakistan" />
              </label>
            </>
          )}
        </div>
      </section>

      {/* 2. What are we selling? */}
      <section className="panel nd-step" aria-labelledby="nd-s2">
        <StepHead n={2} title="What are we selling?" lead="A short name for the work, and what kind of deal it is." icon={Storefront} />
        <div className="nd-body form-grid">
          <label className="field full">
            <span>Deal name (required)</span>
            <input className="input" name="title" required minLength={3} maxLength={160} placeholder="Security test of the online banking website" />
            <small className="dd-hint">Short and specific, so anyone reading the Deals board knows what it is.</small>
          </label>
          <div className="field full">
            <span id="nd-type">Kind of deal</span>
            <div className="dd-choices dd-choices-4" role="radiogroup" aria-labelledby="nd-type">
              {DEAL_TYPES.map((t) => {
                const I = TYPE_ICON[t.value];
                return (
                  <label key={t.value} className="dd-choice">
                    <input
                      type="radio"
                      className="sr-only"
                      name="type"
                      value={t.value}
                      checked={type === t.value}
                      onChange={() => {
                        setType(t.value);
                        if (t.value === "product") setLine("product");
                        else if (line === "product") setLine("offensive");
                      }}
                    />
                    <span className="dd-choice-top">
                      <I size={20} weight="duotone" aria-hidden />
                      {t.label}
                    </span>
                    <small>{t.plain}</small>
                  </label>
                );
              })}
            </div>
          </div>
          <label className="field">
            <span>Which service?</span>
            <select className="select" name="line" value={effectiveLine} onChange={(e) => setLine(e.target.value as Line)}>
              {(Object.keys(LINES) as Line[])
                .filter((l) => type !== "product" || l === "product")
                .map((l) => (
                  <option key={l} value={l}>
                    {LINES[l].label}
                  </option>
                ))}
            </select>
            <small className="dd-hint">The team that will do the work. It sets the deal&apos;s colour on the board.</small>
          </label>
          {effectiveLine === "product" && (
            <label className="field">
              <span>Which product? (required)</span>
              <select className="select" name="product" defaultValue="" required>
                <option value="" disabled>
                  Pick a product…
                </option>
                {PRODUCTS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          )}
          {type === "partner" && (
            <label className="field">
              <span>Partner who registered it (required)</span>
              <select className="select" name="partnerAccountId" defaultValue="" required>
                <option value="" disabled>
                  {partners.length ? "Pick a partner…" : "No partners in the CRM yet"}
                </option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {!partners.length && <small className="dd-hint">Ask an admin to add the partner company first.</small>}
            </label>
          )}
          {type === "tender" && (
            <>
              <label className="field">
                <span>Tender number</span>
                <input className="input" name="tenderNumber" maxLength={80} placeholder="PHD/IT/2026/114" />
              </label>
              <label className="field">
                <span>Pre-bid meeting</span>
                <input className="input" type="date" name="tenderPrebid" />
              </label>
              <label className="field">
                <span>Bid must be in by</span>
                <input className="input" type="date" name="tenderSubmission" />
              </label>
              <label className="field">
                <span>Bid security (deposit) back by</span>
                <input className="input" type="date" name="tenderBondReturn" />
              </label>
            </>
          )}
        </div>
      </section>

      {/* 3. How much and how sure? */}
      <section className="panel nd-step" aria-labelledby="nd-s3">
        <StepHead n={3} title="How much and how sure?" lead="A rough price is fine. You can change it any time." icon={CurrencyCircleDollar} />
        <div className="nd-body form-grid">
          <label className="field">
            <span>Price</span>
            <NumberInput name="value" unit={currency} placeholder="e.g. 3,000,000 or 3M (0 if you don't know yet)" />
            <small className="dd-hint">It updates by itself when you record a proposal (the price you send).</small>
          </label>
          <label className="field">
            <span>Currency</span>
            <select
              className="select"
              name="currency"
              value={currency}
              onChange={(e) => {
                const c = e.target.value as Currency;
                setCurrency(c);
                setFx(String(FX_DEFAULT[c]));
              }}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {currency === "PKR" ? (
            <input type="hidden" name="fxRate" value="1" />
          ) : (
            <label className="field">
              <span>Exchange rate (PKR per {currency})</span>
              <NumberInput name="fxRate" value={fx} onValueChange={setFx} aria-describedby="nd-fx" />
              <small id="nd-fx" className="dd-hint">
                Locked on the deal, so the sales forecast doesn&apos;t jump when currencies move.
              </small>
            </label>
          )}
          <label className="field">
            <span>Expected to sign by</span>
            <input className="input" type="date" name="expectedClose" min={today} />
          </label>
          <div className="field full">
            <span id="nd-call">
              How sure are you? <Term k="call" />
            </span>
            <div className="dd-choices dd-choices-3" role="radiogroup" aria-labelledby="nd-call">
              {CALLS.map((c) => (
                <label key={c.value} className="dd-choice">
                  <input type="radio" className="sr-only" name="call" value={c.value} defaultChecked={c.value === "pipeline"} />
                  <span className="dd-choice-top">
                    <i className={`call-mark ${c.value}`} aria-hidden />
                    {c.label}
                  </span>
                  <small>{c.plain}</small>
                </label>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4. What happens next? */}
      <section className="panel nd-step" aria-labelledby="nd-s4">
        <StepHead n={4} title="What happens next?" lead="Every deal always has one next step, with a date and a person." icon={CalendarCheck} />
        <div className="nd-body form-grid">
          <label className="field">
            <span>
              <Term k="nextStep" /> (required)
            </span>
            <input className="input" name="nextStep" required minLength={3} maxLength={200} placeholder="First call with their IT head" />
            <small className="dd-hint">One clear action, e.g. “Send the price to Ali”.</small>
          </label>
          <label className="field">
            <span>By when (required)</span>
            <input className="input" type="date" name="nextStepDue" required defaultValue={addDaysIso(today, 2)} />
          </label>
          <label className="field">
            <span>
              <Term k="owner">Who owns this deal?</Term>
            </span>
            <select className="select" name="ownerId" defaultValue={owners.some((o) => o.id === me) ? me : owners[0]?.id}>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.id === me ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>

          <details className="nd-more full">
            <summary>Why they&apos;re buying, and other details (optional)</summary>
            <div className="form-grid">
              <label className="field">
                <span>Why they&apos;re buying</span>
                <select className="select" name="triggerKind" key={type} defaultValue={type === "tender" ? "tender" : ""}>
                  <option value="">Not known yet</option>
                  {TRIGGER_KINDS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Which rule or event</span>
                <input className="input" name="triggerFramework" maxLength={120} placeholder="PCI DSS, SBP rules, an attack at a similar bank" />
              </label>
              <label className="field">
                <span>Their deadline</span>
                <input className="input" type="date" name="triggerDeadline" />
              </label>
              <label className="field">
                <span>Who holds the budget</span>
                <input className="input" name="budgetHolder" maxLength={120} placeholder="Their finance head, IT director…" />
              </label>
              <label className="field">
                <span>How they buy</span>
                <input className="input" name="procurementRoute" maxLength={120} placeholder="Direct order, 3 quotes, public tender" />
              </label>
              <label className="field">
                <span>Size of the work (days)</span>
                <NumberInput name="effortDays" placeholder="If you've sized it" />
              </label>
            </div>
          </details>
        </div>
      </section>

      <div className="nd-foot">
        <SubmitButton pendingText="Creating the deal…">Create the deal</SubmitButton>
        <Link className="btn ghost" href="/pipeline">
          Cancel
        </Link>
        <div className="nd-foot-msg">
          <NextHint>It opens at the first step on the Deals board. You can change anything later.</NextHint>
          <FormMsg state={state} />
        </div>
      </div>
    </form>
  );
}
