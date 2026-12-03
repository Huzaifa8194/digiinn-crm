# Digiinn360 CRM — agreed feature set

Outcome of a two-round debate between three voices: Sales & BD, Delivery & Account Management, Leadership & Security. Round 1 proposals: [feature-debate-round-1.md](feature-debate-round-1.md).

## Decisions the debate settled

| Question | Decision | Who argued it |
|---|---|---|
| Hard gate on Won? | **Won is not blocked.** A signed PO/SOW sets *Won · handover pending* (counts in the forecast). The hard gate sits on the **engagement**: it cannot be Scheduled, and no consultant can be booked, until Delivery accepts the handover packet. Delivery has **3 working days** to accept or reject with a reason. | Sales + Leadership (Delivery asked) |
| Who can override a gate? | **Admin only**, with a written reason, step-up TOTP and an audit entry. Every override shows on the Leak report. | All three |
| Who owns the client after the report? | Delivery lead until the retest window closes, then the **account manager** owns the account (renewals, repeat work). Sales owns new logos and new service lines. Each deal records **sourced by** and **closed by**. One owner at a time; every move is a logged stage event. | Delivery + Leadership |
| What time data will people enter? | Sales: effort-days, produced by the scope sizer (never typed twice). Delivery: one number per consultant per engagement per week, in half-days, **pre-filled from the booking**, confirmed on Friday. SOC: % allocation per analyst. No hours, no timesheets. | Sales + Delivery |
| Stage probabilities? | **None.** Owners call each deal Commit / Best case / Pipeline. | Sales, accepted by all |
| Outside-in Snapshot? | **Cut.** Stores an attack-surface map of non-clients (a target list if breached), needs outbound fetching (SSRF), produces wrong scope counts. | Delivery + Leadership |
| LIVE testing strip? | Kept, but shown **only to the assigned team and admins**, never company-wide. | Leadership |
| Bulk import? | One-time **admin-only CSV import** with step-up, so the side spreadsheets die on day one. | Sales |

## v1

**Signal (leads)**
1. **Lead inbox with response clock** — website inquiries, demo requests and partner applications land typed; a clock runs to first touch (Gulf working week aware). HMAC-signed intake from the site.

**Sell (deals)**
2. **Accounts & contacts** — contacts carry roles per engagement: technical, 24/7 emergency, report recipient, approver, authorisation signer.
3. **Pipelines by deal type** — Services, Tender (a deal type with pre-bid, submission and bid-security-return dates), Product (with POC), Partner-registered.
4. **Buying trigger** on every deal — compliance / incident / mandate / tender, framework, deadline, budget holder, procurement route.
5. **Scope sizer** — per-service questions → effort-days → price range.
6. **Proposals with versions** — PKR / USD / AED / SAR, FX frozen on the proposal date, validity, discount approval.
7. **POC war room** — product trials with agreed success criteria, countdown, criteria checklist → Convert to PO.
8. **Partner register + deal registration** — 90-day protection against channel conflict.

**Handover**
9. **Handover packet** — contract terms, dates and the hard deadline (and why), scope with exclusions, compliance driver, testing restrictions, access to be provided, contacts by role, authorisation signer, entitlements, *what sales promised*, proposal.

**Deliver (engagements)**
10. **Lifecycles** per type: pentest/red team, GRC audit, managed SOC, product licence.
11. **Scope sheet** — assets in/out by type, counts, environment, approach, methodology.
12. **Go / No-Go** — an engagement cannot go *Testing live* until authorisation signer + date, whitelisted source IPs, credentials "held in vault" and emergency contact are recorded. LIVE strip for the assigned team and admins.
13. **Findings ledger (summary only) + exposure clocks** — severity, status, days open; evidence and reports stay in the reporting tool (link only).
14. **Retest entitlement** — retests included, window, result.
15. **Delivered gate** — QA reviewer, sign-off date, password sent separately.
16. **SOC onboarding checklist** + RAG health note per account.

**Lead the company**
17. **Renewal radar** — absorbs the Compliance Clock: accounts plotted by urgency with a stated reason (contract/licence expiry, last pentest > 10 months, client's next audit, open or failed-retest findings). Opens a renewal deal at 90 days (audits at 120).
18. **The Bench** — 8-week consultant heatmap from bookings, testing windows drawn in; confirmed and won work only.
19. **The Wire** — every client as one strand across Signal → Renew; quiet threads dim; the handover is a lit gate; a time scrubber replays the quarter.
20. **Forecast** (commit / best case / pipeline, PKR with frozen FX), **Renewal wall**, **Leak report** (lead → first reply, stalls, overrides).

**Security (non-negotiable)**
21. Per-user accounts, Argon2id, mandatory TOTP with encrypted secrets and hashed recovery codes, step-up for exports / role changes / user creation / findings.
22. Opaque hashed sessions in Postgres, `__Host-` cookie, SameSite=Strict, 30-min idle / 12-h absolute.
23. Server-side role checks on every query (admin, sales, delivery); leadership views show aggregates only.
24. Append-only hash-chained audit log; **Watchtower** view (2FA coverage, failed logins, exports, out-of-team findings views).
25. Postgres-backed rate limiting and lockout; admin-only exports with formula-injection escaping; strict CSP, no third-party scripts.
26. Never stored: client credentials or VPN details, evidence, raw findings, report files, CNIC or card numbers.

## v1.1 (cut from v1 by the debate)

Capacity collision · effective day rate (needs a quarter of real days) · full tender tracker (envelopes, document checklist) · buying committee map · structured monthly SOC service review · full report QA workflow.

## Out of scope

Email sync and sequences · open tracking · leaderboards / activity points · SKU catalogue · invoicing · live FX · AI scoring · custom fields · file attachments · client portal · SSO · commissions · native app.
