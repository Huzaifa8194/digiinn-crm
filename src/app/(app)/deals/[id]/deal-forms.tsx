"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useKeptAction } from "@/components/keep-form";
import { NumberInput } from "@/components/number-input";
import { parseAmount } from "@/lib/numbers";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Envelope, FileText, NotePencil, Phone, PhoneSlash, Signature, UsersThree, type Icon } from "@phosphor-icons/react";
import {
  acceptHandover,
  approveProposal,
  changeCall,
  changeStage,
  createProposal,
  deleteDeal,
  deleteTouch,
  updateDealDetails,
  logTouch,
  rejectHandover,
  saveHandover,
  updateNextStep,
} from "@/lib/actions/deals";
import { BallMark } from "@/components/marks";
import { ConfirmSubmit, NextHint, SubmitButton, useFeedback } from "@/components/feedback";
import { Term } from "@/components/help";
import { Illo } from "@/components/illustrations";
import { BALLS, LOST, type Ball } from "@/lib/stages";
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
  stepMeans,
  todayIso,
  type Call,
  type Currency,
  type Packet,
} from "../rules";

/* ---------- Step ---------- */

export function StageForm({ dealId, stages, current, handover }: { dealId: string; stages: string[]; current: string; handover: string }) {
  const [state, run] = useActionState(changeStage, undefined);
  useFeedback(state);
  const [stage, setStage] = useState(current);
  const [reason, setReason] = useState("");
  // After a successful move the page re-renders with the new step: follow it.
  const [seenCurrent, setSeenCurrent] = useState(current);
  if (current !== seenCurrent) {
    setSeenCurrent(current);
    setStage(current);
    setReason("");
  }

  const same = stage === current;
  const toLost = stage === LOST && current !== LOST;
  const toWon = stage === "Won" && current !== "Won";
  const reopen = current === LOST && stage !== LOST;
  const backwards = !same && !toLost && !reopen && stages.indexOf(stage) < stages.indexOf(current);
  const reasonOk = reason.trim().length >= 5;

  return (
    <form action={run} className="stack dd-form">
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>Move to step</span>
        <select className="select" name="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
          {stages.map((s, i) => (
            <option key={s} value={s}>
              {i + 1}. {s}
              {s === current ? " (now)" : ""}
            </option>
          ))}
          <option value={LOST}>Lost{current === LOST ? " (now)" : ""}</option>
        </select>
      </label>
      {stepMeans(stage) && (
        <p className="next-hint">
          {same ? "Now: " : `${stage}: `}
          {stepMeans(stage)}
        </p>
      )}
      {toLost && (
        <label className="field">
          <span>Why was it lost? (required)</span>
          <textarea
            className="textarea"
            name="lostReason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={5}
            maxLength={300}
            placeholder="Their budget moved to next year, they chose another company, the project was cancelled…"
          />
        </label>
      )}
      <FormMsg state={state} />
      <div className="row">
        {same ? (
          <>
            <button type="button" className="btn dark" disabled>
              Move
            </button>
            <span className="small mute">Pick a different step first.</span>
          </>
        ) : toLost ? (
          <>
            <ConfirmSubmit
              title="Mark this deal as lost?"
              disabled={!reasonOk}
              pendingText="Saving…"
              confirmLabel="Yes, mark as lost"
              body={
                <ul>
                  <li>It stops counting toward the sales goal and leaves the Deals board (tick “Show won &amp; lost” to find it).</li>
                  <li>Your reason is saved, so the team can learn from it.</li>
                  {current === "Won" && handover !== "none" && <li>The handover to Delivery is cancelled.</li>}
                  <li>You can reopen it any time by moving it back to a step.</li>
                </ul>
              }
            >
              Mark as lost
            </ConfirmSubmit>
            {!reasonOk && <span className="small mute">Write why it was lost (at least 5 characters) first.</span>}
          </>
        ) : toWon ? (
          <ConfirmSubmit
            tone="normal"
            className="btn primary"
            title="Mark this deal as won?"
            pendingText="Saving…"
            confirmLabel="Yes, we won it!"
            body={
              <div className="dd-win">
                <Illo name="trophy" size={150} />
                <p>Great news! When you confirm:</p>
                <ul>
                  <li>the deal counts as signed toward the sales goal;</li>
                  <li>a handover form opens on this page for you to fill in;</li>
                  <li>once you send it, Delivery has 3 working days to accept it and start the project.</li>
                </ul>
              </div>
            }
          >
            Mark as Won
          </ConfirmSubmit>
        ) : backwards ? (
          <ConfirmSubmit
            tone="normal"
            className="btn dark"
            title={`Move this deal back to ${stage}?`}
            pendingText="Moving…"
            confirmLabel="Yes, move it back"
            body={
              <ul>
                <li>
                  The deal goes back from <b>{current}</b> to <b>{stage}</b>. The change is saved in the step history.
                </li>
                {current === "Won" && (
                  <li>It stops counting as won. The handover form and Delivery&apos;s 3-day clock are cancelled until it&apos;s won again.</li>
                )}
                <li>You can move it forward again any time.</li>
              </ul>
            }
          >
            Move back to {stage}
          </ConfirmSubmit>
        ) : (
          <SubmitButton className="btn dark" pendingText="Moving…">
            {reopen ? `Reopen at ${stage}` : `Move to ${stage}`}
          </SubmitButton>
        )}
      </div>
    </form>
  );
}

/* ---------- Confidence ---------- */

export function CallForm({ dealId, call }: { dealId: string; call: Call }) {
  const [state, run, pending] = useActionState(changeCall, undefined);
  useFeedback(state);
  return (
    <form action={run} className="stack dd-form">
      <input type="hidden" name="dealId" value={dealId} />
      <div className="field">
        <span id={`call-${dealId}`}>
          How sure are you? <Term k="call" />
        </span>
        <div className="dd-choices dd-choices-3" role="group" aria-labelledby={`call-${dealId}`}>
          {CALLS.map((c) => (
            <button key={c.value} name="call" value={c.value} aria-pressed={c.value === call} disabled={pending} className="dd-choice">
              <span className="dd-choice-top">
                <i className={`call-mark ${c.value}`} aria-hidden />
                {c.label}
              </span>
              <small>{c.plain}</small>
            </button>
          ))}
        </div>
      </div>
      <NextHint>{pending ? "Saving…" : "Tap one to change it. It saves straight away."}</NextHint>
      <FormMsg state={state} />
    </form>
  );
}

/* ---------- Next step ---------- */

export function NextStepForm({ dealId, nextStep, due }: { dealId: string; nextStep: string; due: string | null }) {
  const [state, run, , ref] = useKeptAction(updateNextStep);
  useFeedback(state);
  return (
    <form ref={ref} action={run} className="stack dd-form">
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>
          <Term k="nextStep" /> (required)
        </span>
        <input className="input" name="nextStep" defaultValue={nextStep} required minLength={3} maxLength={200} placeholder="Send the revised price to Ali in procurement" />
        <small className="dd-hint">One clear action someone can do, not a status.</small>
      </label>
      <label className="field">
        <span>By when (required)</span>
        <input className="input" type="date" name="nextStepDue" defaultValue={due ?? addDaysIso(todayIso(), 2)} required />
      </label>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn dark">Save next step</SubmitButton>
      </div>
    </form>
  );
}

/* ---------- Log a contact ---------- */

const KIND_ICON: Record<string, Icon> = {
  email: Envelope,
  call: Phone,
  meeting: UsersThree,
  no_reply: PhoneSlash,
  po: Signature,
  proposal: FileText,
  note: NotePencil,
};

const BALL_ORDER: Ball[] = [".", "1", "2", "4", "6", "W"];

export function TouchForm({ dealId }: { dealId: string }) {
  const [state, run, , ref] = useKeptAction(logTouch);
  useFeedback(state);
  const [kind, setKind] = useState("email");
  const [ball, setBall] = useState<Ball>("1");
  return (
    <form ref={ref} action={run} className="stack dd-form">
      <input type="hidden" name="dealId" value={dealId} />
      <fieldset className="dd-fs-plain">
        <legend>What happened?</legend>
        <div className="dd-kinds">
          {TOUCH_KINDS.map((k) => {
            const Icon = KIND_ICON[k.value];
            return (
              <label key={k.value} className="dd-kind">
                <input
                  type="radio"
                  className="sr-only"
                  name="kind"
                  value={k.value}
                  checked={kind === k.value}
                  onChange={() => {
                    setKind(k.value);
                    setBall(DEFAULT_BALL[k.value] ?? "1");
                  }}
                />
                <Icon size={26} weight="duotone" aria-hidden />
                <span>{k.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="dd-fs-plain">
        <legend>How did it go?</legend>
        <div className="dd-balls">
          {BALL_ORDER.map((b) => (
            <label key={b}>
              <input type="radio" name="ball" value={b} checked={ball === b} onChange={() => setBall(b)} className="sr-only" />
              <BallMark ball={b} />
              <span>{BALLS[b].label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>Note (optional)</span>
        <textarea className="textarea" name="note" maxLength={500} rows={2} placeholder="Their IT head wants the revised price by Thursday" />
      </label>
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn dark" pendingText="Logging…">
          Log this contact
        </SubmitButton>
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
  const [state, run, , ref] = useKeptAction(createProposal);
  useFeedback(state);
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
          Write a new price (version {nextVersion})
        </button>
      </div>
    );

  const subtotal = lines.reduce((s, l) => s + (parseAmount(l.amount) || 0), 0);
  const disc = Math.min(100, Math.max(0, parseAmount(discount) || 0));
  const total = subtotal * (1 - disc / 100);
  const needsApproval = disc > DISCOUNT_LIMIT && !isAdmin;
  const update = (id: number, k: keyof Omit<LineRow, "id">, v: string) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, [k]: v } : l)));

  return (
    <form ref={ref} action={run} className="stack dd-form panel-b">
      <input type="hidden" name="dealId" value={dealId} />
      <p className="next-hint" style={{ marginTop: 0 }}>
        List what the client is paying for. The total becomes the deal&apos;s value.
      </p>
      <div className="dd-lines">
        <div className="dd-lines-h" aria-hidden>
          <span>What</span>
          <span>Days</span>
          <span>Price</span>
          <span />
        </div>
        {lines.map((l, i) => (
          <div key={l.id} className="dd-line">
            <input className="input" name="item" aria-label={`Line ${i + 1}: what it is`} value={l.item} maxLength={160} onChange={(e) => update(l.id, "item", e.target.value)} placeholder="Website security test" />
            <span className="num-cell"><NumberInput name="days" aria-label={`Line ${i + 1}: days of work (optional)`} value={l.days} onValueChange={(t) => update(l.id, "days", t)} /></span>
            <span className="num-cell"><NumberInput name="amount" aria-label={`Line ${i + 1}: price`} unit={cur} placeholder="3,000,000" value={l.amount} onValueChange={(t) => update(l.id, "amount", t)} /></span>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remove line ${i + 1}`}
              title={lines.length === 1 ? "A proposal needs at least one line" : `Remove line ${i + 1}`}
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
          Add a line
        </button>
        {lines.length >= 30 && <span className="small mute">That&apos;s the maximum of 30 lines.</span>}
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
          <span>Exchange rate (PKR per {cur})</span>
          <NumberInput name="fxRate" value={cur === "PKR" ? "1" : rate} readOnly={cur === "PKR"} onValueChange={setRate} />
        </label>
        <label className="field">
          <span>Discount %</span>
          <NumberInput name="discountPct" value={discount} onValueChange={setDiscount} aria-describedby={`disc-${dealId}`} />
        </label>
        <label className="field">
          <span>Price valid until</span>
          <input className="input" type="date" name="validUntil" defaultValue={addDaysIso(todayIso(), 30)} />
        </label>
      </div>
      {cur !== "PKR" && <small className="dd-hint">The rate is locked from today, so the sales forecast doesn&apos;t jump when currencies move.</small>}
      <p className="dd-total">
        <span className="label">Total</span>
        <b className="num">
          {cur} {short(total)}
        </b>
        {cur !== "PKR" && <span className="mute small">≈ PKR {short(total * (parseAmount(rate) || 0))}</span>}
      </p>
      {disc > DISCOUNT_LIMIT && (
        <p className={`msg ${needsApproval ? "warn" : "info"}`} id={`disc-${dealId}`}>
          {needsApproval
            ? `A discount above ${DISCOUNT_LIMIT}% needs an admin's OK. It's saved as a draft and the old price stands until they approve it.`
            : `Above ${DISCOUNT_LIMIT}%: as an admin, your approval is recorded with it.`}
        </p>
      )}
      <FormMsg state={state} />
      <div className="row">
        <SubmitButton className="btn dark">{needsApproval ? `Save version ${nextVersion} and ask an admin` : `Record version ${nextVersion} as sent`}</SubmitButton>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ApproveProposal({
  proposalId,
  version,
  discount,
  total,
  currency,
}: {
  proposalId: string;
  version: number;
  discount: number;
  total: number;
  currency: string;
}) {
  const [state, run] = useActionState(approveProposal, undefined);
  useFeedback(state);
  return (
    <form action={run} className="dd-approve">
      <input type="hidden" name="proposalId" value={proposalId} />
      <ConfirmSubmit
        tone="normal"
        className="btn sm dark"
        title={`Approve the ${discount}% discount?`}
        pendingText="Approving…"
        confirmLabel="Yes, approve it"
        body={
          <ul>
            <li>
              Version {version} becomes the live proposal, at {currency} {short(total)}.
            </li>
            <li>The deal&apos;s value changes to match it, and older versions are marked as replaced.</li>
            <li>Your name is recorded as the approver.</li>
            <li>It can&apos;t be un-approved, but sales can always record a new version.</li>
          </ul>
        }
      >
        Approve discount
      </ConfirmSubmit>
      <FormMsg state={state} />
    </form>
  );
}

/* ---------- Handover form ---------- */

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
  const [state, run, , ref] = useKeptAction(saveHandover, "always");
  useFeedback(state);
  const [live, setLive] = useState<Packet>(data);
  const checks = packetChecks(live);
  const missing = checks.filter((c) => !c.done);
  const ready = missing.length === 0;
  return (
    <form ref={ref} action={run} className="stack dd-form" onChange={(e) => setLive(readPacket(e.currentTarget))}>
      <input type="hidden" name="dealId" value={dealId} />
      <PacketMeter checks={checks} />

      <fieldset className="dd-fs">
        <legend>
          <span className="dd-fs-n">1</span>What we sold
        </legend>
        <div className="form-grid">
          <label className="field full">
            <span>What we&apos;re doing (required)</span>
            <textarea className="textarea" name="scopeSummary" defaultValue={data.scopeSummary ?? ""} maxLength={2000} placeholder="Test the customer website and mobile app, 12 office computers, the Lahore office network" />
            <small className="dd-hint">What&apos;s included, with numbers where you can: websites, apps, offices, devices. Plain words are fine.</small>
          </label>
          <label className="field full">
            <span>What we must not touch</span>
            <textarea className="textarea" name="exclusions" defaultValue={data.exclusions ?? ""} maxLength={1000} rows={2} placeholder="The core banking system; no phishing emails to staff" />
          </label>
          <label className="field">
            <span>Rule or standard behind it (required)</span>
            <input className="input" name="complianceDriver" defaultValue={data.complianceDriver ?? ""} maxLength={120} placeholder="PCI DSS, SBP rules, ISO 27001, or “none”" />
            <small className="dd-hint">Why they need this, if a rule says so. Write “none” if there isn&apos;t one.</small>
          </label>
          <label className="field">
            <span>Free re-checks included</span>
            <NumberInput integer name="retestsIncluded" defaultValue={data.retestsIncluded ?? ""} placeholder="0 to 10" />
            <small className="dd-hint">How many times we re-check their fixes at no extra cost.</small>
          </label>
          <label className="field">
            <span>Report style</span>
            <input className="input" name="reportFormat" defaultValue={data.reportFormat ?? ""} maxLength={200} placeholder="Standard report, plus a page for the regulator" />
          </label>
          <label className="check">
            <input type="checkbox" name="readout" defaultChecked={!!data.readout} />A meeting to walk them through the report is included
          </label>
        </div>
      </fieldset>

      <fieldset className="dd-fs">
        <legend>
          <span className="dd-fs-n">2</span>When and who
        </legend>
        <div className="form-grid">
          <label className="field">
            <span>Contract or PO number (required)</span>
            <input className="input" name="sowRef" defaultValue={data.sowRef ?? ""} maxLength={120} placeholder="SOW-NB-2026-11" />
            <small className="dd-hint">The reference on the signed contract (SOW) or the client&apos;s purchase order (PO).</small>
          </label>
          <label className="field">
            <span>How they pay</span>
            <input className="input" name="paymentTerms" defaultValue={data.paymentTerms ?? ""} maxLength={200} placeholder="Half at the start, half on the report" />
          </label>
          <label className="field">
            <span>Agreed start date (required)</span>
            <input className="input" type="date" name="contractedStart" defaultValue={data.contractedStart ?? ""} />
          </label>
          <label className="field">
            <span>Must finish by</span>
            <input className="input" type="date" name="hardDeadline" defaultValue={data.hardDeadline ?? ""} />
          </label>
          <label className="field full">
            <span>Why that date matters</span>
            <input className="input" name="deadlineWhy" defaultValue={data.deadlineWhy ?? ""} maxLength={300} placeholder="Their regulator wants the report by then; board meeting; audit date…" />
          </label>
          <label className="field">
            <span>Who at the client approves testing (required)</span>
            <input className="input" name="authSigner" defaultValue={data.authSigner ?? ""} maxLength={120} placeholder="Sara Khan, Head of IT" />
            <small className="dd-hint">Name and job title of the person allowed to give us written permission to test.</small>
          </label>
          <label className="field">
            <span>Times or dates we can&apos;t test</span>
            <input className="input" name="restrictions" defaultValue={data.restrictions ?? ""} maxLength={1000} placeholder="Not during month-end; only after 8 pm" />
          </label>
          <label className="field full">
            <span>What access they&apos;ll give us</span>
            <textarea className="textarea" name="access" defaultValue={data.access ?? ""} maxLength={1000} rows={2} placeholder="Two test accounts, VPN access, a test copy of the app" />
            <small className="dd-hint">Never write passwords or logins here. Those are shared safely through the vault.</small>
          </label>
        </div>
      </fieldset>

      <fieldset className="dd-fs">
        <legend>
          <span className="dd-fs-n">3</span>Anything promised
        </legend>
        <div className="form-grid">
          <label className="field full">
            <span>Anything extra we promised</span>
            <textarea
              className="textarea"
              name="salesPromises"
              defaultValue={data.salesPromises ?? ""}
              maxLength={1500}
              rows={2}
              placeholder="A summary in Arabic, a named tester, one free extra check…"
            />
            <small className="dd-hint">Things the client was told that aren&apos;t written in the contract. Delivery can only keep promises they know about.</small>
          </label>
          <label className="check full">
            <input type="checkbox" name="promisesConfirmed" defaultChecked={!!data.promisesConfirmed} />
            We promised nothing beyond the contract
          </label>
        </div>
      </fieldset>

      <FormMsg state={state} />
      <div className="row">
        <SubmitButton name="intent" value="submit" disabled={!ready} pendingText="Sending…">
          Send to Delivery
        </SubmitButton>
        <SubmitButton name="intent" value="save" className="btn" pendingText="Saving…">
          Save draft
        </SubmitButton>
      </div>
      {ready ? (
        <NextHint>Delivery gets 3 working days to accept it (which opens the project) or send it back with a reason.</NextHint>
      ) : (
        <NextHint>
          “Send to Delivery” unlocks when all six must-haves are filled in. Still missing: {missing.map((m) => m.label.toLowerCase()).join(", ")}.
        </NextHint>
      )}
    </form>
  );
}

export function DecideHandover({ dealId, client }: { dealId: string; client: string }) {
  const [acc, runAccept] = useActionState(acceptHandover, undefined);
  const [rej, runReject] = useActionState(rejectHandover, undefined);
  useFeedback(acc);
  useFeedback(rej);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const reasonOk = reason.trim().length >= 10;
  return (
    <div className="stack dd-decide">
      <p className="dd-decide-q">Delivery: does this form tell you everything you need to start?</p>
      <form action={runAccept} className="row">
        <input type="hidden" name="dealId" value={dealId} />
        <ConfirmSubmit
          tone="normal"
          className="btn primary"
          title="Accept this handover and start the project?"
          pendingText="Opening the project…"
          confirmLabel="Yes, accept and start the project"
          body={
            <ul>
              <li>A new project opens for {client}, with you as its lead, and you&apos;re taken straight to it.</li>
              <li>Delivery takes over from here. This deal locks: its step can&apos;t change any more.</li>
              <li>Sales sees that you accepted it.</li>
              <li>This can&apos;t be undone.</li>
            </ul>
          }
        >
          Accept handover and start the project
        </ConfirmSubmit>
        {!rejectOpen && (
          <button type="button" className="btn danger" onClick={() => setRejectOpen(true)}>
            Something&apos;s missing: send it back
          </button>
        )}
      </form>
      <FormMsg state={acc} />
      {rejectOpen && (
        <form action={runReject} className="stack">
          <input type="hidden" name="dealId" value={dealId} />
          <label className="field">
            <span>What&apos;s missing or wrong? (required)</span>
            <textarea
              className="textarea"
              name="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={10}
              maxLength={500}
              placeholder="The scope doesn't list the IP ranges; the person approving testing isn't on the client's list of signers."
            />
            <small className="dd-hint">Sales reads this word for word, so be specific about what to fix.</small>
          </label>
          <FormMsg state={rej} />
          <div className="row">
            <ConfirmSubmit
              title="Send this handover back to sales?"
              disabled={!reasonOk}
              pendingText="Sending back…"
              confirmLabel="Yes, send it back"
              body={
                <ul>
                  <li>Sales sees your reason on this deal and in its history, and fixes the form.</li>
                  <li>No project opens yet. When sales sends it again, you get a fresh 3 working days to decide.</li>
                  <li>Nothing is deleted.</li>
                </ul>
              }
            >
              Send back to sales
            </ConfirmSubmit>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setRejectOpen(false);
                setReason("");
              }}
            >
              Cancel
            </button>
            {!reasonOk && <span className="small mute">Write what&apos;s missing (at least 10 characters) first.</span>}
          </div>
        </form>
      )}
    </div>
  );
}

/* ---------- Fixing mistakes ---------- */

export type DealEditable = {
  id: string;
  ref: string;
  title: string;
  value: string;
  currency: Currency;
  fxRate: string;
  expectedClose: string | null;
  ownerId: string | null;
  budgetHolder: string | null;
  procurementRoute: string | null;
  effortDays: string | null;
  triggerFramework: string | null;
  triggerDeadline: string | null;
  tenderNumber: string | null;
  isTender: boolean;
};

const fmtMoney = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** "Edit details" button and sheet: fix the name, price, owner and dates typed when the deal was made. */
export function EditDealDetails({ deal, owners }: { deal: DealEditable; owners: { id: string; name: string }[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, run, , ref] = useKeptAction(updateDealDetails, "always");
  useFeedback(state);
  const [cur, setCur] = useState<Currency>(deal.currency);
  const [rate, setRate] = useState(fmtMoney.format(Number(deal.fxRate)));
  useEffect(() => {
    if (state?.ok) dialog.current?.close();
  }, [state]);
  return (
    <>
      <button type="button" className="btn sm" onClick={() => dialog.current?.showModal()}>
        <Pencil strokeWidth={1.75} width={14} height={14} aria-hidden />
        Edit details
      </button>
      <dialog ref={dialog} className="sheet" aria-label="Edit deal details">
        <div className="sheet-h">
          <h2>Edit deal details</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X strokeWidth={1.75} width={16} height={16} />
          </button>
        </div>
        <div className="sheet-b">
          <p className="sheet-intro">Fix anything typed wrongly. To change the step or how sure you are, use “Update this deal”.</p>
          <form ref={ref} action={run} className="stack dd-form" noValidate>
            <input type="hidden" name="dealId" value={deal.id} />
            <div className="form-grid">
              <label className="field full">
                <span>Deal name (required)</span>
                <input className="input" name="title" defaultValue={deal.title} required minLength={3} maxLength={160} />
              </label>
              <label className="field">
                <span>Price</span>
                <NumberInput name="value" unit={cur} defaultValue={fmtMoney.format(Number(deal.value))} />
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
                    setRate(String(FX_DEFAULT[c]));
                  }}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              {cur !== "PKR" && (
                <label className="field">
                  <span>Exchange rate (PKR per {cur})</span>
                  <NumberInput name="fxRate" value={rate} onValueChange={setRate} />
                </label>
              )}
              <label className="field">
                <span>Owner</span>
                <select className="select" name="ownerId" defaultValue={deal.ownerId ?? ""}>
                  {!deal.ownerId && <option value="">Pick someone</option>}
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Expected to sign by</span>
                <input className="input" type="date" name="expectedClose" defaultValue={deal.expectedClose ?? ""} />
              </label>
              <label className="field">
                <span>Size of the work (days)</span>
                <NumberInput name="effortDays" defaultValue={deal.effortDays ? String(Number(deal.effortDays)) : ""} />
              </label>
              <label className="field">
                <span>Who holds the budget</span>
                <input className="input" name="budgetHolder" defaultValue={deal.budgetHolder ?? ""} maxLength={120} />
              </label>
              <label className="field">
                <span>How they buy</span>
                <input className="input" name="procurementRoute" defaultValue={deal.procurementRoute ?? ""} maxLength={120} />
              </label>
              <label className="field">
                <span>Rule or standard behind it</span>
                <input className="input" name="triggerFramework" defaultValue={deal.triggerFramework ?? ""} maxLength={120} />
              </label>
              <label className="field">
                <span>Their deadline</span>
                <input className="input" type="date" name="triggerDeadline" defaultValue={deal.triggerDeadline ?? ""} />
              </label>
              {deal.isTender && (
                <label className="field">
                  <span>Tender number</span>
                  <input className="input" name="tenderNumber" defaultValue={deal.tenderNumber ?? ""} maxLength={80} />
                </label>
              )}
            </div>
            <FormMsg state={state} />
            <div className="row">
              <SubmitButton className="btn dark">Save changes</SubmitButton>
              <button type="button" className="btn ghost" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}

/** Delete a deal made by mistake. Asks for the deal's reference so it can't happen by accident. */
export function DeleteDeal({ dealId, dealRef, title }: { dealId: string; dealRef: string; title: string }) {
  const [state, run] = useActionState(deleteDeal, undefined);
  useFeedback(state);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn sm danger" onClick={() => setOpen(true)}>
        <Trash2 strokeWidth={1.75} width={14} height={14} aria-hidden />
        Delete deal
      </button>
    );
  const ok = typed.trim().toUpperCase() === dealRef.toUpperCase();
  return (
    <form action={run} className="stack dd-form dd-delete">
      <input type="hidden" name="dealId" value={dealId} />
      <label className="field">
        <span>
          To delete it, type <b className="num">{dealRef}</b>
        </span>
        <input className="input" name="confirmRef" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        <small className="dd-hint">Only for mistakes, like a duplicate or the wrong client. If the client said no, move it to Lost instead.</small>
      </label>
      <FormMsg state={state} />
      <div className="row">
        <ConfirmSubmit
          title={`Delete “${title}”?`}
          disabled={!ok}
          pendingText="Deleting…"
          confirmLabel="Yes, delete it for good"
          body={
            <ul>
              <li>The deal, its contact history, proposals and handover form are removed.</li>
              <li>It disappears from the Deals board and the sales forecast.</li>
              <li>The activity record keeps a note that you deleted it.</li>
              <li>This can&apos;t be undone.</li>
            </ul>
          }
        >
          Delete deal
        </ConfirmSubmit>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setOpen(false);
            setTyped("");
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Small bin button on a logged contact, for one logged by mistake. */
export function DeleteTouch({ touchId, label }: { touchId: string; label: string }) {
  const [state, run] = useActionState(deleteTouch, undefined);
  useFeedback(state);
  return (
    <form action={run} className="dd-touch-del">
      <input type="hidden" name="touchId" value={touchId} />
      <ConfirmSubmit
        className="icon-btn ghost-del"
        title={`Remove this ${label.toLowerCase()}?`}
        pendingText="…"
        confirmLabel="Yes, remove it"
        body={<p>Use this if it was logged by mistake. It leaves the contact history and the recent-contact balls. This can&apos;t be undone.</p>}
      >
        <Trash2 strokeWidth={1.75} width={14} height={14} aria-label={`Remove this ${label.toLowerCase()}`} />
      </ConfirmSubmit>
    </form>
  );
}
