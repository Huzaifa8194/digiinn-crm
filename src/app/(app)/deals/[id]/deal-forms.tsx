"use client";

import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  acceptHandover,
  approveProposal,
  changeCall,
  changeStage,
  createProposal,
  logTouch,
  rejectHandover,
  saveHandover,
  updateNextStep,
} from "@/lib/actions/deals";
import { BallMark } from "@/components/marks";
import { BALLS, type Ball } from "@/lib/stages";
import { short } from "@/lib/format";
import { FormMsg, PacketMeter } from "../form-bits";
import {
  CALLS,
  CURRENCIES,
  DEFAULT_BALL,
  DISCOUNT_LIMIT,
  FX_DEFAULT,
  TOUCH_KINDS,
  addDaysIso,
  packetChecks,
  todayIso,
  type Call,
  type Currency,
  type Packet,
} from "../rules";

/* ---------- Stage ---------- */

export function StageForm({ dealId, stages, current }: { dealId: string; stages: string[]; current: string }) {
  const [state, run, pending] = useActionState(changeStage, undefined);
  const [stage, setStage] = useState(current);
  return (
    <form action={run} className="stack dd-form" aria-busy={pending}>
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>Stage</span>
        <select className="select" name="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
          {stages.map((s) => (
            <option key={s} value={s}>
              {s}
              {s === current ? " (now)" : ""}
            </option>
          ))}
          <option value="Lost">Lost{current === "Lost" ? " (now)" : ""}</option>
        </select>
      </label>
      {stage === "Lost" && current !== "Lost" && (
        <label className="field">
          <span>Why was it lost?</span>
          <textarea className="textarea" name="lostReason" required minLength={5} maxLength={300} placeholder="Budget moved, chose a competitor, scope dropped…" />
        </label>
      )}
      {stage === "Won" && current !== "Won" && (
        <p className="msg info">Won starts Delivery&apos;s 3-working-day handover clock. You&apos;ll fill in the handover packet next.</p>
      )}
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending || stage === current} aria-busy={pending}>
          {pending ? "Moving…" : stage === "Won" && current !== "Won" ? "Mark as Won" : stage === "Lost" ? "Mark as Lost" : "Move stage"}
        </button>
      </div>
    </form>
  );
}

/* ---------- Call ---------- */

export function CallForm({ dealId, call }: { dealId: string; call: Call }) {
  const [state, run, pending] = useActionState(changeCall, undefined);
  return (
    <form action={run} className="stack dd-form" aria-busy={pending}>
      <input type="hidden" name="dealId" value={dealId} />
      <div className="field">
        <span id={`call-${dealId}`}>Your call</span>
        <div className="seg" role="group" aria-labelledby={`call-${dealId}`}>
          {CALLS.map((c) => (
            <button key={c.value} name="call" value={c.value} aria-pressed={c.value === call} disabled={pending}>
              <i className={`call-mark ${c.value}`} aria-hidden />
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <FormMsg state={state} />
    </form>
  );
}

/* ---------- Next step ---------- */

export function NextStepForm({ dealId, nextStep, due }: { dealId: string; nextStep: string; due: string | null }) {
  const [state, run, pending] = useActionState(updateNextStep, undefined);
  return (
    <form action={run} className="stack dd-form" aria-busy={pending}>
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>Next step</span>
        <input className="input" name="nextStep" defaultValue={nextStep} required minLength={3} maxLength={200} placeholder="Send revised SOW to procurement" />
      </label>
      <label className="field">
        <span>Due</span>
        <input className="input" type="date" name="nextStepDue" defaultValue={due ?? addDaysIso(todayIso(), 2)} required />
      </label>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save next step"}
        </button>
      </div>
    </form>
  );
}

/* ---------- Touch ---------- */

const BALL_ORDER: Ball[] = [".", "1", "2", "4", "6", "W"];

export function TouchForm({ dealId }: { dealId: string }) {
  const [state, run, pending] = useActionState(logTouch, undefined);
  const [ball, setBall] = useState<Ball>("1");
  return (
    <form action={run} className="stack dd-form" aria-busy={pending}>
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>What happened</span>
        <select className="select" name="kind" defaultValue="email" onChange={(e) => setBall(DEFAULT_BALL[e.target.value] ?? "1")}>
          {TOUCH_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="dd-balls">
        <legend>How did it go?</legend>
        {BALL_ORDER.map((b) => (
          <label key={b} title={BALLS[b].label}>
            <input type="radio" name="ball" value={b} checked={ball === b} onChange={() => setBall(b)} className="sr-only" />
            <BallMark ball={b} />
            <span className="sr-only">{BALLS[b].label}</span>
          </label>
        ))}
        <span className="dd-ball-name">{BALLS[ball].label}</span>
      </fieldset>
      <label className="field">
        <span>Note</span>
        <textarea className="textarea" name="note" maxLength={500} rows={2} placeholder="CISO wants the revised scope by Thursday" />
      </label>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          {pending ? "Logging…" : "Log touch"}
        </button>
      </div>
    </form>
  );
}

/* ---------- Proposals ---------- */

type LineRow = { id: number; item: string; days: string; amount: string };

export function ProposalForm({
  dealId,
  currency,
  fxRate,
  nextVersion,
  isAdmin,
}: {
  dealId: string;
  currency: Currency;
  fxRate: number;
  nextVersion: number;
  isAdmin: boolean;
}) {
  const [state, run, pending] = useActionState(createProposal, undefined);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState<Currency>(currency);
  const [rate, setRate] = useState(String(fxRate));
  const [discount, setDiscount] = useState("0");
  const [lines, setLines] = useState<LineRow[]>([{ id: 1, item: "", days: "", amount: "" }]);
  // Close the form once a version is recorded; the message stays visible above the button.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok) {
      setOpen(false);
      setLines([{ id: 1, item: "", days: "", amount: "" }]);
      setDiscount("0");
    }
  }

  if (!open)
    return (
      <div className="panel-b stack dd-form">
        <FormMsg state={state} />
        <button type="button" className="btn sm" onClick={() => setOpen(true)}>
          <Plus strokeWidth={1.75} aria-hidden />
          New version (v{nextVersion})
        </button>
      </div>
    );

  const subtotal = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const disc = Math.min(100, Math.max(0, Number(discount) || 0));
  const total = subtotal * (1 - disc / 100);
  const needsApproval = disc > DISCOUNT_LIMIT && !isAdmin;
  const update = (id: number, k: keyof Omit<LineRow, "id">, v: string) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, [k]: v } : l)));

  return (
    <form action={run} className="stack dd-form panel-b" aria-busy={pending}>
      <input type="hidden" name="dealId" value={dealId} />
      <div className="dd-lines">
        <div className="dd-lines-h" aria-hidden>
          <span>Item</span>
          <span>Days</span>
          <span>Amount</span>
          <span />
        </div>
        {lines.map((l, i) => (
          <div key={l.id} className="dd-line">
            <input className="input" name="item" aria-label={`Line ${i + 1} item`} value={l.item} maxLength={160} onChange={(e) => update(l.id, "item", e.target.value)} placeholder="External pentest" />
            <input className="input" name="days" aria-label={`Line ${i + 1} days`} inputMode="decimal" value={l.days} onChange={(e) => update(l.id, "days", e.target.value)} />
            <input className="input" name="amount" aria-label={`Line ${i + 1} amount`} inputMode="decimal" value={l.amount} onChange={(e) => update(l.id, "amount", e.target.value)} />
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remove line ${i + 1}`}
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}
            >
              <Trash2 strokeWidth={1.75} width={15} height={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn ghost sm"
          disabled={lines.length >= 30}
          onClick={() => setLines((ls) => [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, item: "", days: "", amount: "" }])}
        >
          <Plus strokeWidth={1.75} aria-hidden />
          Add line
        </button>
      </div>
      <div className="dd-prop-grid">
        <label className="field">
          <span>Currency</span>
          <select
            className="select"
            name="currency"
            value={cur}
            onChange={(e) => {
              const c = e.target.value as Currency;
              setCur(c);
              setRate(String(FX_DEFAULT[c]));
            }}
          >
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>FX · PKR per {cur}</span>
          <input className="input" name="fxRate" inputMode="decimal" value={cur === "PKR" ? "1" : rate} readOnly={cur === "PKR"} onChange={(e) => setRate(e.target.value)} />
        </label>
        <label className="field">
          <span>Discount %</span>
          <input className="input" name="discountPct" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} aria-describedby={`disc-${dealId}`} />
        </label>
        <label className="field">
          <span>Valid until</span>
          <input className="input" type="date" name="validUntil" defaultValue={addDaysIso(todayIso(), 30)} />
        </label>
      </div>
      <p className="dd-total">
        <span className="label">Total</span>
        <b className="num">
          {cur} {short(total)}
        </b>
        {cur !== "PKR" && <span className="mute small">≈ PKR {short(total * (Number(rate) || 0))}</span>}
      </p>
      {disc > DISCOUNT_LIMIT && (
        <p className={`msg ${needsApproval ? "warn" : "info"}`} id={`disc-${dealId}`}>
          {needsApproval
            ? `A discount above ${DISCOUNT_LIMIT}% saves as a draft until an admin approves it.`
            : `Above ${DISCOUNT_LIMIT}%: recorded with your approval as admin.`}
        </p>
      )}
      <FormMsg state={state} />
      <div className="row">
        <button className="btn dark" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : needsApproval ? `Save v${nextVersion} for approval` : `Record v${nextVersion} as sent`}
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ApproveProposal({ proposalId }: { proposalId: string }) {
  const [state, run, pending] = useActionState(approveProposal, undefined);
  return (
    <form action={run} className="dd-approve">
      <input type="hidden" name="proposalId" value={proposalId} />
      <button className="btn sm dark" disabled={pending} aria-busy={pending}>
        {pending ? "Approving…" : "Approve discount"}
      </button>
      <FormMsg state={state} />
    </form>
  );
}

/* ---------- Handover packet ---------- */

function readPacket(form: HTMLFormElement): Packet {
  const f = new FormData(form);
  const s = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  };
  return {
    sowRef: s("sowRef"),
    contractedStart: s("contractedStart"),
    scopeSummary: s("scopeSummary"),
    authSigner: s("authSigner"),
    complianceDriver: s("complianceDriver"),
    salesPromises: s("salesPromises"),
    promisesConfirmed: f.get("promisesConfirmed") === "on",
  };
}

export function HandoverForm({ dealId, data }: { dealId: string; data: Packet }) {
  const [state, run, pending] = useActionState(saveHandover, undefined);
  const [live, setLive] = useState<Packet>(data);
  const checks = packetChecks(live);
  const ready = checks.every((c) => c.done);
  return (
    <form action={run} className="stack dd-form" aria-busy={pending} onChange={(e) => setLive(readPacket(e.currentTarget))}>
      <input type="hidden" name="dealId" value={dealId} />
      <PacketMeter checks={checks} />
      <fieldset className="dd-fs">
        <legend>Contract</legend>
        <div className="form-grid">
          <label className="field">
            <span>SOW / PO reference *</span>
            <input className="input" name="sowRef" defaultValue={data.sowRef ?? ""} maxLength={120} placeholder="SOW-NB-2026-11" />
          </label>
          <label className="field">
            <span>Payment terms</span>
            <input className="input" name="paymentTerms" defaultValue={data.paymentTerms ?? ""} maxLength={200} placeholder="50% on start, 50% on report" />
          </label>
          <label className="field">
            <span>Contracted start *</span>
            <input className="input" type="date" name="contractedStart" defaultValue={data.contractedStart ?? ""} />
          </label>
          <label className="field">
            <span>Hard deadline</span>
            <input className="input" type="date" name="hardDeadline" defaultValue={data.hardDeadline ?? ""} />
          </label>
          <label className="field full">
            <span>Why that deadline</span>
            <input className="input" name="deadlineWhy" defaultValue={data.deadlineWhy ?? ""} maxLength={300} placeholder="Regulator submission, board meeting, audit date…" />
          </label>
        </div>
      </fieldset>
      <fieldset className="dd-fs">
        <legend>Scope</legend>
        <div className="form-grid">
          <label className="field full">
            <span>Scope summary *</span>
            <textarea className="textarea" name="scopeSummary" defaultValue={data.scopeSummary ?? ""} maxLength={2000} placeholder="What's in: apps, IP ranges, sites, endpoints, with counts" />
          </label>
          <label className="field full">
            <span>Exclusions</span>
            <textarea className="textarea" name="exclusions" defaultValue={data.exclusions ?? ""} maxLength={1000} rows={2} placeholder="No DoS, no social engineering, core banking out of scope" />
          </label>
          <label className="field">
            <span>Compliance driver *</span>
            <input className="input" name="complianceDriver" defaultValue={data.complianceDriver ?? ""} maxLength={120} placeholder="PCI DSS 4.0, or “none”" />
          </label>
          <label className="field">
            <span>Authorisation signer *</span>
            <input className="input" name="authSigner" defaultValue={data.authSigner ?? ""} maxLength={120} placeholder="Name and title" />
          </label>
          <label className="field full">
            <span>Testing restrictions</span>
            <textarea className="textarea" name="restrictions" defaultValue={data.restrictions ?? ""} maxLength={1000} rows={2} placeholder="Windows, blackout dates, rate limits" />
          </label>
          <label className="field full">
            <span>Access to be provided</span>
            <textarea
              className="textarea"
              name="access"
              defaultValue={data.access ?? ""}
              maxLength={1000}
              rows={2}
              placeholder="Test accounts per role, VPN, UAT build. Never the credentials themselves: those go to the vault."
            />
          </label>
        </div>
      </fieldset>
      <fieldset className="dd-fs">
        <legend>Entitlements</legend>
        <div className="form-grid">
          <label className="field">
            <span>Retests included</span>
            <input className="input" type="number" min={0} max={10} name="retestsIncluded" defaultValue={data.retestsIncluded ?? ""} />
          </label>
          <label className="field">
            <span>Report format</span>
            <input className="input" name="reportFormat" defaultValue={data.reportFormat ?? ""} maxLength={200} placeholder="Standard + regulator mapping appendix" />
          </label>
          <label className="check full">
            <input type="checkbox" name="readout" defaultChecked={!!data.readout} />
            Readout meeting included
          </label>
        </div>
      </fieldset>
      <fieldset className="dd-fs">
        <legend>What sales promised</legend>
        <div className="form-grid">
          <label className="field full">
            <span>Promises outside the SOW</span>
            <textarea
              className="textarea"
              name="salesPromises"
              defaultValue={data.salesPromises ?? ""}
              maxLength={1500}
              rows={2}
              placeholder="Arabic executive summary, a free retest of one finding, a named tester…"
            />
          </label>
          <label className="check full">
            <input type="checkbox" name="promisesConfirmed" defaultChecked={!!data.promisesConfirmed} />
            Nothing promised outside the SOW
          </label>
        </div>
      </fieldset>
      <FormMsg state={state} />
      <div className="row">
        <button className="btn primary" name="intent" value="submit" disabled={pending || !ready} aria-busy={pending}>
          {pending ? "Saving…" : "Submit to Delivery"}
        </button>
        <button className="btn" name="intent" value="save" disabled={pending}>
          Save draft
        </button>
        {!ready && <span className="small mute">Submit unlocks when all six checks are green.</span>}
      </div>
    </form>
  );
}

export function DecideHandover({ dealId }: { dealId: string }) {
  const [acc, runAccept, accepting] = useActionState(acceptHandover, undefined);
  const [rej, runReject, rejecting] = useActionState(rejectHandover, undefined);
  const [rejectOpen, setRejectOpen] = useState(false);
  return (
    <div className="stack dd-decide">
      <form action={runAccept} className="row">
        <input type="hidden" name="dealId" value={dealId} />
        <button className="btn primary" disabled={accepting || rejecting} aria-busy={accepting}>
          {accepting ? "Opening the engagement…" : "Accept handover"}
        </button>
        {!rejectOpen && (
          <button type="button" className="btn danger" onClick={() => setRejectOpen(true)}>
            Reject with reason
          </button>
        )}
      </form>
      <FormMsg state={acc} />
      {rejectOpen && (
        <form action={runReject} className="stack">
          <input type="hidden" name="dealId" value={dealId} />
          <label className="field">
            <span>What&apos;s missing or wrong</span>
            <textarea className="textarea" name="reason" required minLength={10} maxLength={500} placeholder="Scope has no IP ranges; authorisation signer isn't on the client's signatory list." />
          </label>
          <FormMsg state={rej} />
          <div className="row">
            <button className="btn danger" disabled={rejecting} aria-busy={rejecting}>
              {rejecting ? "Sending back…" : "Reject and send back to sales"}
            </button>
            <button type="button" className="btn ghost" onClick={() => setRejectOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
