"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { createDeal } from "@/lib/actions/deals";
import { LINES, PRODUCTS, type DealType, type Line } from "@/lib/stages";
import { FormMsg } from "../form-bits";
import { CALLS, CURRENCIES, DEAL_TYPES, FX_DEFAULT, TRIGGER_KINDS, addDaysIso, todayIso, type Currency } from "../rules";

type Opt = { id: string; name: string; city?: string };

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
  const [state, run, pending] = useActionState(createDeal, undefined);
  const [mode, setMode] = useState<"existing" | "new">(accounts.length ? "existing" : "new");
  const [type, setType] = useState<DealType>("service");
  const [line, setLine] = useState<Line>("offensive");
  const [currency, setCurrency] = useState<Currency>("PKR");
  const [fx, setFx] = useState("1");
  const today = todayIso();
  const effectiveLine: Line = type === "product" ? "product" : line;

  return (
    <form action={run} className="panel dd-new" aria-busy={pending} noValidate>
      <section className="dd-new-sec" aria-labelledby="nd-account">
        <h2 id="nd-account">Account</h2>
        <div className="form-grid">
          <div className="field full">
            <span id="nd-mode">Who is it for</span>
            <div className="seg dd-seg-radio" role="radiogroup" aria-labelledby="nd-mode">
              <label>
                <input type="radio" className="sr-only" name="accountMode" value="existing" checked={mode === "existing"} onChange={() => setMode("existing")} disabled={!accounts.length} />
                Existing account
              </label>
              <label>
                <input type="radio" className="sr-only" name="accountMode" value="new" checked={mode === "new"} onChange={() => setMode("new")} />
                New account
              </label>
            </div>
          </div>
          {mode === "existing" ? (
            <label className="field full">
              <span>Account</span>
              <select className="select" name="accountId" defaultValue={presetAccount ?? ""} required>
                <option value="" disabled>
                  Pick an account…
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
                <span>Account name</span>
                <input className="input" name="newAccountName" required maxLength={160} placeholder="Company as the client writes it" />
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

      <section className="dd-new-sec" aria-labelledby="nd-deal">
        <h2 id="nd-deal">Deal</h2>
        <div className="form-grid">
          <label className="field full">
            <span>Title</span>
            <input className="input" name="title" required minLength={3} maxLength={160} placeholder="Web app pentest, retail banking portal" />
          </label>
          <label className="field">
            <span>Type</span>
            <select
              className="select"
              name="type"
              value={type}
              onChange={(e) => {
                const t = e.target.value as DealType;
                setType(t);
                if (t === "product") setLine("product");
              }}
            >
              {DEAL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Service line</span>
            <select className="select" name="line" value={effectiveLine} onChange={(e) => setLine(e.target.value as Line)}>
              {(Object.keys(LINES) as Line[])
                .filter((l) => type !== "product" || l === "product")
                .map((l) => (
                  <option key={l} value={l}>
                    {LINES[l].label}
                  </option>
                ))}
            </select>
          </label>
          {effectiveLine === "product" && (
            <label className="field">
              <span>Product</span>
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
              <span>Registering partner</span>
              <select className="select" name="partnerAccountId" defaultValue="" required>
                <option value="" disabled>
                  {partners.length ? "Pick a partner…" : "No partners registered yet"}
                </option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Value</span>
            <input className="input" name="value" inputMode="decimal" defaultValue="" placeholder="0 if not sized yet" />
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
              <span>FX · PKR per {currency}</span>
              <input className="input" name="fxRate" inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} aria-describedby="nd-fx" />
              <small id="nd-fx" className="dd-hint">
                Frozen on the deal; the forecast converts at this rate.
              </small>
            </label>
          )}
          <label className="field">
            <span>Expected close</span>
            <input className="input" type="date" name="expectedClose" min={today} />
          </label>
          <div className="field">
            <span id="nd-call">Your call</span>
            <div className="seg dd-seg-radio" role="radiogroup" aria-labelledby="nd-call">
              {CALLS.map((c) => (
                <label key={c.value}>
                  <input type="radio" className="sr-only" name="call" value={c.value} defaultChecked={c.value === "pipeline"} />
                  <i className={`call-mark ${c.value}`} aria-hidden />
                  {c.label}
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            <span>Owner</span>
            <select className="select" name="ownerId" defaultValue={owners.some((o) => o.id === me) ? me : owners[0]?.id}>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.id === me ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>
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
                <span>Submission deadline</span>
                <input className="input" type="date" name="tenderSubmission" />
              </label>
              <label className="field">
                <span>Bid security returned by</span>
                <input className="input" type="date" name="tenderBondReturn" />
              </label>
            </>
          )}
        </div>
      </section>

      <section className="dd-new-sec" aria-labelledby="nd-trigger">
        <h2 id="nd-trigger">Buying trigger</h2>
        <div className="form-grid">
          <label className="field">
            <span>What&apos;s driving it</span>
            <select className="select" name="triggerKind" defaultValue={type === "tender" ? "tender" : ""}>
              <option value="">Not known yet</option>
              {TRIGGER_KINDS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Framework or event</span>
            <input className="input" name="triggerFramework" maxLength={120} placeholder="PCI DSS 4.0, SBP ETGRMF, ransomware at peer" />
          </label>
          <label className="field">
            <span>Deadline</span>
            <input className="input" type="date" name="triggerDeadline" />
          </label>
          <label className="field">
            <span>Budget holder</span>
            <input className="input" name="budgetHolder" maxLength={120} placeholder="CFO, CISO, IT director" />
          </label>
          <label className="field">
            <span>Procurement route</span>
            <input className="input" name="procurementRoute" maxLength={120} placeholder="Direct PO, 3 quotes, PPRA tender" />
          </label>
          <label className="field">
            <span>Effort (days)</span>
            <input className="input" name="effortDays" inputMode="decimal" placeholder="From the scope sizer" />
          </label>
        </div>
      </section>

      <section className="dd-new-sec" aria-labelledby="nd-next">
        <h2 id="nd-next">Next step</h2>
        <div className="form-grid">
          <label className="field">
            <span>Next step</span>
            <input className="input" name="nextStep" required minLength={3} maxLength={200} placeholder="Discovery call with the CISO" />
          </label>
          <label className="field">
            <span>Due</span>
            <input className="input" type="date" name="nextStepDue" required defaultValue={addDaysIso(today, 2)} />
          </label>
        </div>
      </section>

      <div className="dd-new-foot">
        <button className="btn primary" disabled={pending} aria-busy={pending}>
          {pending ? "Creating…" : "Create deal"}
        </button>
        <Link className="btn ghost" href="/pipeline">
          Cancel
        </Link>
        <div style={{ flexBasis: "100%" }}>
          <FormMsg state={state} />
        </div>
      </div>
    </form>
  );
}
