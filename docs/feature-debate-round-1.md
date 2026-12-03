# Feature debate — round 1 (2026-12-03)

Three voices, each briefed with PRODUCT.md and CONCEPT.md. Condensed from their reports.

---

## A. Sales & BD

**v1 must-haves**
1. **Lead inbox with a response clock** — timer from website lead to first touch; Gulf working week aware. Fields: kind, source page, received_at, first_touch_at, owner, country, timezone, SLA state, spam flag.
2. **Scope sizer** — per-service questions turn assets (web apps, roles, API endpoints, IPs, hosts, mobile apps, AD users, SOC log sources/EPS) into effort-days and a price range. Box type, prod/UAT, onsite/remote, day rate, margin.
3. **Buying trigger on every deal** — compliance / incident / board or insurer mandate / tender; framework, deadline, budget holder, procurement route.
4. **Tender tracker** — PPRA-style tenders: number, portal, pre-bid and submission dates, bid security and return date, envelope status, document checklist (NTN, SECP, PSEB, certs).
5. **Buying committee map** — CISO, IT head, compliance, procurement, CFO marked champion / neutral / blocker with last contact.
6. **Versioned proposals** — PKR/USD/AED/SAR line items, FX frozen at proposal date, validity, discount approval.
7. **Partner register + deal registration** — territory, tier, margin; 90-day registration protection against channel conflict.
8. **Handover gate** — can't mark Won until handover pack is complete and delivery accepts it (SOW/PO, scope sheet, draft RoE, NDA, tech contact, window, *promises made by sales*).

**Signature ideas**
- **Compliance Clock** — pipeline sorted by days until the *client's* audit (PCI DSS, ISO 27001 surveillance, SBP ETGRMF, SAMA CSF, NCA ECC, UAE IA); known deadlines open an opportunity 120 days ahead; timeline with amber at 60 days, red at 30.
- **Outside-in Snapshot** — passive-only public profile of a lead's domain (CT-log subdomains, expiring certs, SPF/DMARC, internet-facing host count) pre-fills the scope sizer; never active scanning; owner-only.
- **POC War Room** — product trials with agreed success criteria, dates, licence key issued, daily health note, criteria checklist → "Convert to PO".

**Pipelines** — Services: Signal → Qualified → Scoping call → Scope sized → Proposal sent → Procurement → Won/Lost. Tender: Spotted → Bid/no-bid → Pre-bid → Submitted → Technical eval → Financial opened → Awarded/Lost. Products: Signal → Demo → POC agreed → POC running → POC passed → Quote → PO + licence. Partner deals: Registered → Approved → Joint demo/POC → Partner quotes → Partner PO → Won. Partner onboarding: Application → Vetting → Agreement → Enabled → First deal → Active.

**Cut** — stage-probability forecasting (use owner's commit/best case/pipeline call), email sequences and open tracking, leaderboards/activity points/SKU catalogue.

**Question** — After the report is delivered, who owns the client (renewal, upsell from findings, next year's scope), and who gets credit?

---

## B. Delivery & Account Management

**v1 must-haves**
1. **Scope sheet** — assets in/out with type (URL, IP range, mobile app, AD domain), counts, environment, approach, methodology.
2. **RoE & authorisation tracker** — authorisation letter (signer, date), our source IPs, whitelist confirmed, no-go hours, stop-testing contact.
3. **Consultant booking** — who is on which engagement and when; lead/support.
4. **Findings ledger (summary only)** — ID, one-line title, severity, status (open/fixed/risk accepted/retest failed), date. Evidence and reports stay in the reporting tool; CRM keeps a link.
5. **Report QA gate** — version, author, peer reviewer, QA reviewer, sign-off, delivery method, password sent separately, recipients.
6. **Retest entitlement** — retests included, window in days, retest date, result per finding.
7. **SOC onboarding checklist** — log sources planned/connected, escalation matrix, SLA tier, use cases, tuning end, go-live.
8. **Monthly service review** — attendees, alerts, incidents, MTTR, SLA breaches, actions, RAG health.
9. **Contact roles per engagement** — technical, 24/7 emergency, report recipients, approver.

**Handover packet** — contract terms, dates + hard deadline and why, full scope with exclusions, compliance driver (PCI, ISO 27001, SBP, PTA), testing restrictions, access to be provided, contacts by role, authorisation signer, entitlements (retests, report format, readout), *what sales promised*, the proposal.

**Signature ideas**
- **Go / No-Go board** — each testing window is a launch card, red until four checks are green (authorisation signed, IPs whitelisted, credentials received "held in vault", emergency contact confirmed). During testing a "LIVE: testing in progress" strip sits on every screen with a one-tap call to the stop contact.
- **Exposure clocks** — every critical/high finding runs a timer from report date ("2 critical · 47 days open") next to the retest-window countdown.
- **Renewal radar** — a radar sweep (echoing the website's radar) plotting accounts by urgency: contract/licence expiry, last pentest > 10 months, next compliance audit, open or failed-retest findings. Each blip states its reason; at 90 days it opens a renewal opportunity.

**Lifecycles** — Pentest: Handover → Scope confirmed → RoE signed → Scheduled → Pre-flight → Testing live (Paused) → Reporting → QA → Delivered → Readout → Retest window → Retested → Closed. GRC: Kickoff → Evidence requested → Gap assessment → Fieldwork → Draft findings → Remediation support → Final report → Surveillance due → Closed. SOC: Onboarding → Log integration → Tuning → Hypercare → Steady state → At risk → Renewal due → Renewed/Offboarding. Licence: Ordered → Provisioned → Issued → Adoption check → Active → Expiring 90/60/30 → Renewed/Lapsed.

**Cut** — findings write-up and report generation, SOC incident tickets, timesheets and any client credentials/VPN configs.

**Question** — Will Sales and Leadership accept a hard gate on Won until the handover packet is complete? Who may override it?

---

## C. Leadership & Security

**Views**
- **Forecast** — commit / best case / pipeline by quarter, by line and product, PKR with frozen FX.
- **Bench** — 8-week heatmap of booked days vs capacity per consultant, testing windows drawn in.
- **Renewal wall** — 30/60/90/180-day expiries with value, owner, health flag.
- **Effective day rate by line** — revenue ÷ days actually spent; estimate vs actual.
- **Leak report** — median lead → first reply; stages where threads stall.
- **CRM watchtower** — 2FA coverage, failed logins, new devices, exports, out-of-team findings views.

**Signature ideas**
- **The Wire** — full-screen: eight stage columns, every client a glowing strand; thickness = value, colour = service line, brightness fades with days since last touch (ember red when quiet); the handover drawn as a lit gate; a time scrubber replays the quarter.
- **Capacity collision** — weighted pipeline overlaid on the Bench as ghost blocks; overflow weeks glow red a month early.

**Security model** — Argon2id; ≥12 chars + breached-password check; admin resets only. Mandatory TOTP enrolled on first login, secret AES-256-GCM encrypted, 10 hashed recovery codes, step-up TOTP for exports/role changes/user creation/findings. Opaque hashed session tokens in Postgres, `__Host-` cookie, HttpOnly, Secure, SameSite=Strict, 30-min idle / 12-h absolute, rotate on login. Server-side role checks on every query. Append-only hash-chained audit log. Postgres rate limiting + lockout; HMAC-signed lead intake. Admin-only exports with step-up, formula-injection escaping. Never store client credentials, evidence, raw findings, reports, CNIC/card numbers. Strict CSP, no third-party scripts.

**Data model** — User, Session, Account (client/partner), Contact, Lead, Deal, Engagement, Assignment, FindingsSummary, Contract/Licence, Partner, Activity, StageEvent, AuditLog.

**Cut** — email sync, invoicing, live FX, AI scoring, custom fields, attachments, client portal, SSO, commissions, native app, bulk import.

**Question** — What time data will Sales (estimated days) and Delivery (actual days weekly) reliably enter? Without it, cut Bench, Capacity collision and day rate.
