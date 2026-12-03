# Digiinn360 CRM — concept

## The idea in one line

**Every client is one live thread**, from the first website form to the third renewal, and the CRM shows where on that thread each client is, who is holding it, and what has gone quiet.

## Why a security firm needs its own CRM

Generic CRMs model "deal → won". A security firm's money is made *after* "won": a pentest has a scope, rules of engagement, a testing window, findings, a report, a retest, and next year's renewal; a managed SOC contract has onboarding, monthly reviews and an expiry date; a product sale (ShadowAD, SysBastion, AEGIS-SHIELD, AppSiege, DarkIntel360, AeroNexus, Colosseum) has a licence term and often a partner in between. Sales and delivery lose the thread at the handover, and renewals arrive as surprises.

## The thread

```
Signal  →  Qualify  →  Scope & propose  →  Won  →  Engage  →  Report  →  Retest  →  Renew
(lead)     (deal)       (proposal)                (delivery)   (findings)              (account)
```

One record moves along it. Sales holds the left half, delivery the right half, and the handover in the middle is an explicit, visible event, not an email.

## What it must feel like

- **Not safe.** The user's rule: SAFE = BAD. This is the tool the whole company opens every morning; it should feel like the company's own instrument, as considered as its product sites, not a grey admin panel.
- **Operational first.** It is still a working tool: fast, keyboard-driven, dense where density helps, readable on a phone between meetings.
- **Sensitive by default.** Roles, 2FA, an audit trail; client scopes and findings visible only to people who need them.

## Ground rules

- Next.js + Postgres (PGlite locally, Neon on Vercel). Runs on the office network first.
- Demo data during design is synthetic and labelled; no invented clients presented as real.
- Website leads (inquiry, demo, partner) land in a lead inbox; the real form backend is connected before deploy.

## How we get to the build

1. This concept.
2. Three agents, each speaking for one side of the company (sales, delivery, leadership/security), propose features, then critique each other.
3. Synthesis: the feature set, ranked into v1 and later.
4. Visual direction (rolled, not defaulted), then the build.
