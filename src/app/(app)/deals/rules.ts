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

export const DEAL_TYPES: { value: DealType; label: string; tab: string }[] = [
  { value: "service", label: "Service", tab: "Services" },
  { value: "tender", label: "Tender", tab: "Tenders" },
  { value: "product", label: "Product", tab: "Products" },
  { value: "partner", label: "Partner-registered", tab: "Partner" },
];

export const CALLS = [
  { value: "commit", label: "Commit" },
  { value: "best", label: "Best case" },
  { value: "pipeline", label: "Pipeline" },
] as const;
export type Call = (typeof CALLS)[number]["value"];

export const TRIGGER_KINDS = [
  { value: "compliance", label: "Compliance" },
  { value: "incident", label: "Incident" },
  { value: "mandate", label: "Mandate" },
  { value: "tender", label: "Tender" },
  { value: "renewal", label: "Renewal" },
  { value: "other", label: "Other" },
] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number]["value"];
export const triggerLabel = (k: string | null | undefined) => TRIGGER_KINDS.find((t) => t.value === k)?.label ?? "—";

export const TOUCH_KINDS = [
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
  { value: "meeting", label: "Meeting" },
  { value: "proposal", label: "Proposal sent" },
  { value: "po", label: "PO / acceptance" },
  { value: "no_reply", label: "No reply" },
  { value: "note", label: "Note" },
] as const;
export type TouchKind = (typeof TOUCH_KINDS)[number]["value"] | "stage";
export const touchLabel = (k: string) => TOUCH_KINDS.find((t) => t.value === k)?.label ?? (k === "stage" ? "Stage change" : "Touch");

/** The ball each kind usually scores, as the default in the Log a touch form. */
export const DEFAULT_BALL: Record<string, "." | "1" | "2" | "4" | "6" | "W"> = {
  email: "1",
  call: "1",
  meeting: "4",
  proposal: "2",
  po: "6",
  no_reply: ".",
  note: "1",
};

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
    { key: "sowRef", label: "SOW / PO reference", done: has(p.sowRef) },
    { key: "contractedStart", label: "Contracted start date", done: has(p.contractedStart) },
    { key: "scopeSummary", label: "Scope summary", done: has(p.scopeSummary) },
    { key: "authSigner", label: "Authorisation signer", done: has(p.authSigner) },
    { key: "complianceDriver", label: "Compliance driver (or “none”)", done: has(p.complianceDriver) },
    { key: "salesPromises", label: "What sales promised, or confirmed nothing", done: has(p.salesPromises) || p.promisesConfirmed === true },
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
