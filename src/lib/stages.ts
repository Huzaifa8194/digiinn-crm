/** Shared, framework-free definitions of the thread, pipelines and lifecycles. */

export const THREAD = ["signal", "qualify", "scope", "won", "engage", "report", "retest", "renew"] as const;
export type ThreadStage = (typeof THREAD)[number];
export const THREAD_LABEL: Record<ThreadStage, string> = {
  signal: "Signal",
  qualify: "Qualify",
  scope: "Scope & propose",
  won: "Won",
  engage: "Engage",
  report: "Report",
  retest: "Retest",
  renew: "Renew",
};

export type DealType = "service" | "tender" | "product" | "partner";

export const PIPELINES: Record<DealType, { stage: string; thread: ThreadStage }[]> = {
  service: [
    { stage: "Signal", thread: "signal" },
    { stage: "Qualified", thread: "qualify" },
    { stage: "Scoping call", thread: "scope" },
    { stage: "Scope sized", thread: "scope" },
    { stage: "Proposal sent", thread: "scope" },
    { stage: "Procurement", thread: "scope" },
    { stage: "Won", thread: "won" },
  ],
  tender: [
    { stage: "Spotted", thread: "signal" },
    { stage: "Bid / no-bid", thread: "qualify" },
    { stage: "Pre-bid", thread: "scope" },
    { stage: "Submitted", thread: "scope" },
    { stage: "Technical evaluation", thread: "scope" },
    { stage: "Financial opened", thread: "scope" },
    { stage: "Won", thread: "won" },
  ],
  product: [
    { stage: "Signal", thread: "signal" },
    { stage: "Demo done", thread: "qualify" },
    { stage: "POC agreed", thread: "scope" },
    { stage: "POC running", thread: "scope" },
    { stage: "POC passed", thread: "scope" },
    { stage: "Quote", thread: "scope" },
    { stage: "Won", thread: "won" },
  ],
  partner: [
    { stage: "Registered", thread: "signal" },
    { stage: "Approved", thread: "qualify" },
    { stage: "Joint demo / POC", thread: "scope" },
    { stage: "Partner quotes", thread: "scope" },
    { stage: "Partner PO", thread: "scope" },
    { stage: "Won", thread: "won" },
  ],
};

export const LOST = "Lost";

export function dealThread(type: DealType, stage: string): ThreadStage {
  return PIPELINES[type].find((s) => s.stage === stage)?.thread ?? "signal";
}

export type EngType = "pentest" | "redteam" | "grc" | "soc" | "licence";

export const LIFECYCLES: Record<EngType, { state: string; thread: ThreadStage }[]> = {
  pentest: [
    { state: "Handover received", thread: "engage" },
    { state: "Scope confirmed", thread: "engage" },
    { state: "RoE signed", thread: "engage" },
    { state: "Scheduled", thread: "engage" },
    { state: "Pre-flight", thread: "engage" },
    { state: "Testing live", thread: "engage" },
    { state: "Reporting", thread: "report" },
    { state: "QA", thread: "report" },
    { state: "Delivered", thread: "report" },
    { state: "Readout done", thread: "report" },
    { state: "Retest window", thread: "retest" },
    { state: "Retested", thread: "retest" },
    { state: "Closed", thread: "renew" },
  ],
  redteam: [] as { state: string; thread: ThreadStage }[], // same as pentest, filled below
  grc: [
    { state: "Kickoff", thread: "engage" },
    { state: "Evidence requested", thread: "engage" },
    { state: "Gap assessment", thread: "engage" },
    { state: "Fieldwork", thread: "engage" },
    { state: "Draft findings", thread: "report" },
    { state: "Remediation support", thread: "retest" },
    { state: "Final report", thread: "report" },
    { state: "Surveillance due", thread: "renew" },
    { state: "Closed", thread: "renew" },
  ],
  soc: [
    { state: "Onboarding", thread: "engage" },
    { state: "Log integration", thread: "engage" },
    { state: "Tuning", thread: "engage" },
    { state: "Hypercare", thread: "engage" },
    { state: "Steady state", thread: "report" },
    { state: "At risk", thread: "report" },
    { state: "Renewal due", thread: "renew" },
    { state: "Renewed", thread: "renew" },
  ],
  licence: [
    { state: "Ordered", thread: "engage" },
    { state: "Provisioned", thread: "engage" },
    { state: "Licence issued", thread: "engage" },
    { state: "Adoption check", thread: "report" },
    { state: "Active", thread: "report" },
    { state: "Expiring", thread: "renew" },
    { state: "Renewed", thread: "renew" },
  ],
};
LIFECYCLES.redteam = LIFECYCLES.pentest;

export function engThread(type: EngType, state: string): ThreadStage {
  return LIFECYCLES[type].find((s) => s.state === state)?.thread ?? "engage";
}

/** States an engagement cannot enter until the handover packet is accepted. */
export const NEEDS_HANDOVER = new Set(["Scheduled", "Pre-flight", "Testing live"]);
/** States that require the Go / No-Go checks. */
export const NEEDS_GO = new Set(["Testing live"]);
/** States that require the Delivered gate. */
export const NEEDS_QA = new Set(["Delivered"]);

export const LINES = {
  offensive: { label: "Offensive security", short: "Offensive" },
  grc: { label: "GRC", short: "GRC" },
  soc: { label: "Managed SOC", short: "SOC" },
  infra: { label: "Network & infrastructure", short: "Infra" },
  appdata: { label: "Data & application", short: "App/Data" },
  product: { label: "Products", short: "Product" },
} as const;
export type Line = keyof typeof LINES;

export const PRODUCTS = ["ShadowAD", "SysBastion", "AEGIS-SHIELD", "AppSiege", "DarkIntel360", "AeroNexus", "Colosseum"] as const;

export const BALLS = {
  ".": { label: "No reply", short: "•" },
  "1": { label: "Small progress", short: "1" },
  "2": { label: "Progress", short: "2" },
  "4": { label: "Meeting held", short: "4" },
  "6": { label: "Proposal accepted / PO", short: "6" },
  W: { label: "Gone quiet", short: "W" },
} as const;
export type Ball = keyof typeof BALLS;
