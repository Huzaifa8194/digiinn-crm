/**
 * Pure, client-safe rules for deals: FX defaults, touch kinds, the handover packet checklist,
 * the engagement type a service line becomes, and the Mon–Fri working-day clock.
 * Imported by the deal pages, the client forms and the server actions, so it holds no I/O.
 */
import type { HandoverData } from "@/db/schema";
import type { DealType, EngType, Line } from "@/lib/stages";

export const CURRENCIES = ["PKR", "USD", "AED", "SAR"] as const;
export type Currency = (typeof CURRENCIES)[number];
/** PKR per unit. Editable on every deal and proposal; frozen once saved. */
export const FX_DEFAULT: Record<Currency, number> = { PKR: 1, USD: 280.5, AED: 76.35, SAR: 74.75 };

export const DEAL_TYPES: { value: DealType; label: string; tab: string; plain: string }[] = [
  { value: "service", label: "Service", tab: "Services", plain: "Work our team does, e.g. a security test or an audit." },
  { value: "tender", label: "Tender", tab: "Tenders", plain: "A public bid with fixed dates and paperwork." },
  { value: "product", label: "Product", tab: "Products", plain: "A licence for one of our products, e.g. ShadowAD." },
  { value: "partner", label: "Partner-registered", tab: "Partner", plain: "A partner company found it and sells through us." },
];

/** Confidence: how sure the owner is that the client will sign. DB values stay commit / best / pipeline. */
export const CALLS = [
  { value: "commit", label: "Sure", plain: "I expect them to sign this quarter." },
  { value: "best", label: "Likely", plain: "Good chance, but not certain yet." },
  { value: "pipeline", label: "Early", plain: "Still early: first conversations." },
] as const;
export type Call = (typeof CALLS)[number]["value"];

/** Why they're buying. */
export const TRIGGER_KINDS = [
  { value: "compliance", label: "A rule they must meet" },
  { value: "incident", label: "They were attacked" },
  { value: "mandate", label: "Their boss or regulator asked" },
  { value: "tender", label: "A public tender" },
  { value: "renewal", label: "Something is ending" },
  { value: "other", label: "Other reason" },
] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number]["value"];
export const triggerLabel = (k: string | null | undefined) => TRIGGER_KINDS.find((t) => t.value === k)?.label ?? "—";

/** Kinds of contact, in the order the "Log a contact" buttons show them. */
export const TOUCH_KINDS = [
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
  { value: "meeting", label: "Meeting" },
  { value: "no_reply", label: "No reply" },
  { value: "po", label: "Signed" },
  { value: "proposal", label: "Price sent" },
  { value: "note", label: "Note" },
] as const;
export type TouchKind = (typeof TOUCH_KINDS)[number]["value"] | "stage";
export const touchLabel = (k: string) => TOUCH_KINDS.find((t) => t.value === k)?.label ?? (k === "stage" ? "Step changed" : "Contact");

/** The ball each kind usually scores, as the default in the Log a contact form. */
export const DEFAULT_BALL: Record<string, "." | "1" | "2" | "4" | "6" | "W"> = {
  email: "1",
  call: "1",
  meeting: "4",
  proposal: "2",
  po: "6",
  no_reply: ".",
  note: "1",
};

/**
 * Plain words for every step of every deal type: what it means, and the usual next move.
 * Used by the deal page stepper, the board and the "what happens next" toasts.
 */
export const STEP_GUIDE: Record<string, { means: string; next: string }> = {
  // Services
  Signal: { means: "We've heard they may need something.", next: "book a first call to find out what they need." },
  Qualified: { means: "They have a real need, a budget and someone who decides.", next: "book a call to learn exactly what they want done." },
  "Scoping call": { means: "We're talking through what they want done.", next: "size the work: how many days, and what's included." },
  "Scope sized": { means: "We know how big the job is.", next: "send the client a proposal with the price." },
  "Proposal sent": { means: "The client has our price.", next: "agree a follow-up date with the client." },
  Procurement: { means: "Their purchasing team is processing the order.", next: "chase the purchase order (PO)." },
  Won: { means: "The client said yes.", next: "fill in the handover form so Delivery can start." },
  // Tenders
  Spotted: { means: "We found a public tender that fits us.", next: "decide whether it's worth bidding." },
  "Bid / no-bid": { means: "We're deciding whether to bid.", next: "go to the buyer's pre-bid meeting." },
  "Pre-bid": { means: "Questions are being asked at the buyer's pre-bid meeting.", next: "prepare the bid and submit it before the deadline." },
  Submitted: { means: "Our bid is in.", next: "wait for the technical scoring and answer any questions." },
  "Technical evaluation": { means: "The buyer is scoring the technical part of the bids.", next: "be ready to present or clarify." },
  "Financial opened": { means: "The buyer has opened and compared the prices.", next: "chase the award letter." },
  // Products
  "Demo done": { means: "We showed them the product.", next: "agree a trial (proof of concept) and what it must prove." },
  "POC agreed": { means: "They agreed to a trial and what it must prove.", next: "start the trial." },
  "POC running": { means: "They're trying the product.", next: "check the trial's success points with them." },
  "POC passed": { means: "The trial proved what it needed to.", next: "send the quote." },
  Quote: { means: "They have our price.", next: "chase the purchase order (PO)." },
  // Partner-registered
  Registered: { means: "A partner registered this deal with us.", next: "get the registration approved." },
  Approved: { means: "The partner's registration is approved.", next: "book a joint demo or trial with the partner." },
  "Joint demo / POC": { means: "We're showing or trialling it together with the partner.", next: "help the partner prepare their quote." },
  "Partner quotes": { means: "The partner has sent their price to the client.", next: "chase the partner's purchase order." },
  "Partner PO": { means: "The partner sent us a purchase order.", next: "mark the deal as Won and fill in the handover form." },
  Lost: { means: "The client said no, or the chance went away.", next: "nothing. Move it back to a step if it comes alive again." },
};
export const stepMeans = (stage: string) => STEP_GUIDE[stage]?.means ?? "";
export const stepNext = (stage: string) => STEP_GUIDE[stage]?.next ?? "update the next step so the team knows what to do.";

/** Above this, a proposal discount waits as a draft until an admin approves it. */
export const DISCOUNT_LIMIT = 15;

/** Service line → the engagement Delivery runs once the handover is accepted. */
export function engTypeForLine(line: Line): EngType {
  if (line === "grc") return "grc";
  if (line === "soc") return "soc";
  if (line === "product") return "licence";
  return "pentest"; // offensive, appdata, infra
}

export type Packet = HandoverData & {
  /** "Nothing promised outside the SOW" — explicit, so an empty promises box is a decision, not an omission. */
  promisesConfirmed?: boolean;
};

export type PacketCheck = { key: string; label: string; done: boolean };

/** The six things Delivery needs before it can accept. Same list drives the meter and the server check. */
export function packetChecks(p: Packet): PacketCheck[] {
  const has = (v: string | undefined) => !!v && v.trim().length > 0;
  return [
    { key: "scopeSummary", label: "What we're doing (scope)", done: has(p.scopeSummary) },
    { key: "complianceDriver", label: "Rule or standard behind it (or “none”)", done: has(p.complianceDriver) },
    { key: "sowRef", label: "Contract or PO number", done: has(p.sowRef) },
    { key: "contractedStart", label: "Agreed start date", done: has(p.contractedStart) },
    { key: "authSigner", label: "Who at the client approves testing", done: has(p.authSigner) },
    { key: "salesPromises", label: "Extra promises, or “nothing extra”", done: has(p.salesPromises) || p.promisesConfirmed === true },
  ];
}

export const packetComplete = (p: Packet) => packetChecks(p).every((c) => c.done);

/* ---------- Working-day clock (Mon–Fri, Asia/Karachi) ---------- */

const DAY = 86_400_000;
const PKT = 5 * 3_600_000; // UTC+5, no DST
const weekday = (t: number) => new Date(t + PKT).getUTCDay(); // 0 Sun … 6 Sat

/** `from` plus n working days (Mon–Fri), keeping the time of day. */
export function addWorkingDays(from: Date, n: number): Date {
  let t = from.getTime();
  let left = n;
  while (left > 0) {
    t += DAY;
    const w = weekday(t);
    if (w !== 0 && w !== 6) left--;
  }
  return new Date(t);
}

/** Working days from today until `due` (the due day counts). 0 = due today; negative = calendar days overdue. */
export function workingDaysLeft(due: Date, now = new Date()): number {
  const dayOf = (t: number) => Math.floor((t + PKT) / DAY);
  const a = dayOf(now.getTime());
  const b = dayOf(due.getTime());
  if (b < a) return b - a;
  let n = 0;
  for (let d = a + 1; d <= b; d++) {
    const w = new Date(d * DAY).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

/** Today in Karachi as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  return new Date(now.getTime() + PKT).toISOString().slice(0, 10);
}

/** YYYY-MM-DD plus n calendar days. */
export function addDaysIso(iso: string, n: number): string {
  const t = Date.parse(iso + "T00:00:00Z") + n * DAY;
  return new Date(t).toISOString().slice(0, 10);
}
