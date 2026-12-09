import {
  pgTable,
  text,
  uuid,
  timestamp,
  boolean,
  integer,
  numeric,
  date,
  jsonb,
  bigserial,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["admin", "sales", "delivery"]);
export const leadKindEnum = pgEnum("lead_kind", ["inquiry", "demo", "partner"]);
export const leadStatusEnum = pgEnum("lead_status", ["new", "contacted", "qualified", "converted", "closed", "spam"]);
export const dealTypeEnum = pgEnum("deal_type", ["service", "tender", "product", "partner"]);
export const lineEnum = pgEnum("service_line", ["offensive", "grc", "soc", "infra", "appdata", "product"]);
export const callEnum = pgEnum("forecast_call", ["commit", "best", "pipeline"]);
export const handoverEnum = pgEnum("handover_status", ["none", "pending", "accepted", "rejected"]);
export const engTypeEnum = pgEnum("engagement_type", ["pentest", "redteam", "grc", "soc", "licence"]);
export const severityEnum = pgEnum("severity", ["critical", "high", "medium", "low"]);
export const findingStatusEnum = pgEnum("finding_status", ["open", "fixed", "risk_accepted", "retest_failed"]);
export const healthEnum = pgEnum("health", ["green", "amber", "red"]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  title: text("title").notNull().default(""),
  role: roleEnum("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** AES-256-GCM ciphertext of the base32 TOTP secret; null until enrolled. */
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Last accepted TOTP time-step, so a code can never be replayed. */
  totpLastStep: integer("totp_last_step").notNull().default(0),
  /** sha256 hashes of unused recovery codes. */
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default([]),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  capacityDays: numeric("capacity_days", { precision: 3, scale: 1 }).notNull().default("5"),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastLoginAt: ts("last_login_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    /** sha256 of the opaque cookie token; the raw token is never stored. */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    mfaPassed: boolean("mfa_passed").notNull().default(false),
    stepUpAt: ts("step_up_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    ip: text("ip").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: ts("window_start").notNull().defaultNow(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: text("kind").$type<"client" | "prospect" | "partner">().notNull().default("prospect"),
  industry: text("industry").notNull().default(""),
  country: text("country").notNull().default("Pakistan"),
  city: text("city").notNull().default(""),
  website: text("website").notNull().default(""),
  /** Account manager (delivery side) once a client. */
  ownerId: uuid("owner_id").references(() => users.id),
  salesOwnerId: uuid("sales_owner_id").references(() => users.id),
  partnerTier: text("partner_tier"),
  partnerTerritory: text("partner_territory"),
  nextStep: text("next_step").notNull().default(""),
  nextStepDue: date("next_step_due"),
  renewalDate: date("renewal_date"),
  health: healthEnum("health").notNull().default("green"),
  healthNote: text("health_note").notNull().default(""),
  nextAuditFramework: text("next_audit_framework"),
  nextAuditDate: date("next_audit_date"),
  lastPentestAt: date("last_pentest_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title").notNull().default(""),
    email: text("email").notNull().default(""),
    phone: text("phone").notNull().default(""),
    /** technical | emergency | report_recipient | approver | auth_signer | procurement | ciso */
    roles: jsonb("roles").$type<string[]>().notNull().default([]),
    lastContactAt: date("last_contact_at"),
  },
  (t) => [index("contacts_account_idx").on(t.accountId)],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: leadKindEnum("kind").notNull(),
    status: leadStatusEnum("status").notNull().default("new"),
    name: text("name").notNull().default(""),
    email: text("email").notNull(),
    company: text("company").notNull().default(""),
    phone: text("phone").notNull().default(""),
    interest: text("interest").notNull().default(""),
    product: text("product").notNull().default(""),
    partnerType: text("partner_type").notNull().default(""),
    website: text("website").notNull().default(""),
    country: text("country").notNull().default(""),
    message: text("message").notNull().default(""),
    sourcePage: text("source_page").notNull().default(""),
    receivedAt: ts("received_at").notNull().defaultNow(),
    firstTouchAt: ts("first_touch_at"),
    ownerId: uuid("owner_id").references(() => users.id),
    dealId: uuid("deal_id"),
  },
  (t) => [index("leads_status_idx").on(t.status), index("leads_received_idx").on(t.receivedAt)],
);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ref: text("ref").notNull().unique(),
    accountId: uuid("account_id").notNull().references(() => accounts.id),
    title: text("title").notNull(),
    type: dealTypeEnum("type").notNull().default("service"),
    line: lineEnum("line").notNull(),
    product: text("product"),
    stage: text("stage").notNull(),
    call: callEnum("call").notNull().default("pipeline"),
    value: numeric("value", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: text("currency").$type<"PKR" | "USD" | "AED" | "SAR">().notNull().default("PKR"),
    /** PKR per unit of currency, frozen when the proposal went out. */
    fxRate: numeric("fx_rate", { precision: 10, scale: 4 }).notNull().default("1"),
    expectedClose: date("expected_close"),
    ownerId: uuid("owner_id").references(() => users.id),
    sourcedById: uuid("sourced_by_id").references(() => users.id),
    closedById: uuid("closed_by_id").references(() => users.id),
    partnerAccountId: uuid("partner_account_id").references(() => accounts.id),
    triggerKind: text("trigger_kind").$type<"compliance" | "incident" | "mandate" | "tender" | "renewal" | "other">(),
    triggerFramework: text("trigger_framework"),
    triggerDeadline: date("trigger_deadline"),
    budgetHolder: text("budget_holder"),
    procurementRoute: text("procurement_route"),
    nextStep: text("next_step").notNull().default(""),
    nextStepDue: date("next_step_due"),
    effortDays: numeric("effort_days", { precision: 6, scale: 1 }),
    tenderNumber: text("tender_number"),
    tenderPrebid: date("tender_prebid"),
    tenderSubmission: date("tender_submission"),
    tenderBondReturn: date("tender_bond_return"),
    pocCriteria: jsonb("poc_criteria").$type<{ text: string; met: boolean }[]>(),
    pocEnds: date("poc_ends"),
    wonAt: ts("won_at"),
    lostReason: text("lost_reason"),
    handover: handoverEnum("handover").notNull().default("none"),
    handoverDue: ts("handover_due"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("deals_account_idx").on(t.accountId), index("deals_stage_idx").on(t.stage)],
);

/** A touch is one ball in the six-ball strip and one line in the thread. */
export const touches = pgTable(
  "touches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    engagementId: uuid("engagement_id"),
    leadId: uuid("lead_id"),
    kind: text("kind").$type<"email" | "call" | "meeting" | "proposal" | "po" | "no_reply" | "note" | "stage">().notNull(),
    /** "." no reply · "1" · "2" small progress · "4" meeting · "6" PO/acceptance · "W" gone quiet */
    ball: text("ball").$type<"." | "1" | "2" | "4" | "6" | "W">(),
    note: text("note").notNull().default(""),
    at: ts("at").notNull().defaultNow(),
    userId: uuid("user_id").references(() => users.id),
  },
  (t) => [index("touches_deal_idx").on(t.dealId, t.at), index("touches_account_idx").on(t.accountId, t.at)],
);

export const proposals = pgTable("proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  currency: text("currency").notNull(),
  fxRate: numeric("fx_rate", { precision: 10, scale: 4 }).notNull(),
  lines: jsonb("lines").$type<{ item: string; days?: number; amount: number }[]>().notNull(),
  discountPct: numeric("discount_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  total: numeric("total", { precision: 14, scale: 2 }).notNull(),
  validUntil: date("valid_until"),
  approvedById: uuid("approved_by_id").references(() => users.id),
  status: text("status").$type<"draft" | "sent" | "accepted" | "superseded">().notNull().default("draft"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type HandoverData = {
  sowRef?: string;
  paymentTerms?: string;
  contractedStart?: string;
  hardDeadline?: string;
  deadlineWhy?: string;
  scopeSummary?: string;
  exclusions?: string;
  complianceDriver?: string;
  restrictions?: string;
  access?: string;
  authSigner?: string;
  retestsIncluded?: number;
  reportFormat?: string;
  readout?: boolean;
  salesPromises?: string;
  /** Sales explicitly confirmed nothing was promised outside the SOW. */
  promisesConfirmed?: boolean;
};

export const handovers = pgTable("handovers", {
  dealId: uuid("deal_id").primaryKey().references(() => deals.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<HandoverData>().notNull().default({}),
  submittedById: uuid("submitted_by_id").references(() => users.id),
  submittedAt: ts("submitted_at"),
  decidedById: uuid("decided_by_id").references(() => users.id),
  decidedAt: ts("decided_at"),
  rejectReason: text("reject_reason"),
});

export type ScopeAsset = { type: string; label: string; count: number; inScope: boolean };

export const engagements = pgTable(
  "engagements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ref: text("ref").notNull().unique(),
    dealId: uuid("deal_id").references(() => deals.id),
    accountId: uuid("account_id").notNull().references(() => accounts.id),
    type: engTypeEnum("type").notNull(),
    title: text("title").notNull(),
    state: text("state").notNull(),
    leadUserId: uuid("lead_user_id").references(() => users.id),
    windowStart: date("window_start"),
    windowEnd: date("window_end"),
    reportDue: date("report_due"),
    deliveredAt: date("delivered_at"),
    retestsIncluded: integer("retests_included").notNull().default(1),
    retestWindowDays: integer("retest_window_days").notNull().default(60),
    environment: text("environment"),
    approach: text("approach"),
    methodology: text("methodology"),
    scope: jsonb("scope").$type<ScopeAsset[]>().notNull().default([]),
    // Go / No-Go
    authSigner: text("auth_signer"),
    authDate: date("auth_date"),
    sourceIps: text("source_ips"),
    whitelistConfirmed: boolean("whitelist_confirmed").notNull().default(false),
    credsInVault: text("creds_in_vault"),
    emergencyContactId: uuid("emergency_contact_id").references(() => contacts.id),
    // Delivered gate
    qaReviewer: text("qa_reviewer"),
    signoffDate: date("signoff_date"),
    passwordSeparate: boolean("password_separate").notNull().default(false),
    reportRef: text("report_ref"),
    // SOC / licence
    goLive: date("go_live"),
    contractEnd: date("contract_end"),
    socChecklist: jsonb("soc_checklist").$type<{ item: string; done: boolean }[]>(),
    overrideReason: text("override_reason"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("eng_account_idx").on(t.accountId)],
);

export const assignments = pgTable(
  "assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id").notNull().references(() => engagements.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    role: text("role").$type<"lead" | "support" | "analyst">().notNull().default("support"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    daysPerWeek: numeric("days_per_week", { precision: 3, scale: 1 }).notNull().default("5"),
  },
  (t) => [index("assign_user_idx").on(t.userId)],
);

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id").notNull().references(() => engagements.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    title: text("title").notNull(),
    severity: severityEnum("severity").notNull(),
    status: findingStatusEnum("status").notNull().default("open"),
    reportedAt: date("reported_at").notNull(),
    closedAt: date("closed_at"),
  },
  (t) => [index("findings_eng_idx").on(t.engagementId)],
);

export const stageEvents = pgTable(
  "stage_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    entityType: text("entity_type").$type<"lead" | "deal" | "engagement" | "account">().notNull(),
    entityId: uuid("entity_id").notNull(),
    accountId: uuid("account_id"),
    fromStage: text("from_stage"),
    toStage: text("to_stage").notNull(),
    at: ts("at").notNull().defaultNow(),
    byId: uuid("by_id").references(() => users.id),
  },
  (t) => [index("stage_events_entity_idx").on(t.entityId), index("stage_events_at_idx").on(t.at)],
);

/** Append-only and hash-chained; UPDATE/DELETE are blocked by a trigger. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    actorId: uuid("actor_id"),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    /** Names of fields touched, never their values. */
    fields: jsonb("fields").$type<string[]>().notNull().default([]),
    detail: text("detail").notNull().default(""),
    ip: text("ip").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [index("audit_at_idx").on(t.at), uniqueIndex("audit_hash_idx").on(t.hash)],
);

/**
 * Personal sticky notes and reminders, private to their owner. A reminder has a time and,
 * optionally, the page it was set from (so "remind me about this deal" opens the deal).
 */
export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"note" | "reminder">().notNull(),
    body: text("body").notNull().default(""),
    /** "paper~font~sticker", e.g. "kraft~hand~star" (see lib/notes-style). */
    color: text("color").notNull().default("yellow"),
    pinned: boolean("pinned").notNull().default(false),
    remindAt: ts("remind_at"),
    doneAt: ts("done_at"),
    href: text("href"),
    hrefLabel: text("href_label"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("notes_user_idx").on(t.userId, t.kind), index("notes_remind_idx").on(t.remindAt)],
);

/** Each person's own settings (for now: how their top bar looks). Its own table so sign-in never depends on it. */
export const userPrefs = pgTable("user_prefs", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  bar: jsonb("bar").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
