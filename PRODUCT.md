# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router, TypeScript) + Postgres. Locally: embedded Postgres (PGlite), no install, served on the local network. Production: Vercel + Neon Postgres. Same SQL in both. (User's choice, 2026-12-03.)

## Users

Everyone at Digiinn360, a cybersecurity company in Islamabad, Pakistan:

- **Sales / BD** chase deals for services (offensive security, GRC, managed SOC, network and infrastructure security, data and application security) and for the in-house products.
- **Delivery and account managers** run engagements after the sale (pentests, audits, SOC onboarding) and own renewals.
- **Leadership / admins** watch the pipeline, revenue and team load, and manage users.

## Product Purpose

One place where a lead from the website becomes a qualified deal, a signed engagement, a delivered report and a renewal, without anyone keeping a spreadsheet on the side. Success: no website lead goes unanswered, every deal has a next step and an owner, and nobody is surprised by a renewal date.

## Positioning

A CRM shaped around how a security firm sells and delivers: scoped engagements (scope, rules of engagement, testing windows, findings, retest), compliance frameworks (ISO 27001, PCI DSS, SOC 2, local regulators), product licences and partner channels, not generic "widgets sold" deals.

## Operating Context

- Website forms on digiinn360.com create leads of three kinds: project inquiry, demo request, partner application (reseller, MSP/MSSP, technology, referral). Fields: name, email, company, phone, service/topic, product(s), partner type, website, country, message, source page. Existing statuses: new, contacted, qualified, won, closed/no fit, spam. These will flow into the CRM's lead inbox (backend connection made before deploy).
- Products sold: ShadowAD, SysBastion, AEGIS-SHIELD, AppSiege, DarkIntel360, AeroNexus, Colosseum (cyber range).
- Used on office desktops, laptops and phones on the local network now; on Vercel later.

## Capabilities and Constraints

- Per-user accounts with roles (admin, sales, delivery) and TOTP 2FA.
- Security matters more than usual: the company sells security and was pentested in November 2026. Client data (scopes, findings, contacts) is sensitive.
- Undecided: currency handling (PKR / USD), email integration, invoicing.

## Brand Commitments

- Company name is written **Digiinn360** in site copy; the user writes "digiInn360".
- The user rejects safe, restrained design: "SAFE = BAD". Their product sites use rich colour, shine and detail.

## Evidence on Hand

- No real client, deal or revenue data is available. All data in the CRM during design is synthetic and labelled as demo data.
- Logo: `../digin-3/logo.png`.

## Product Principles

1. Every record has an owner and a next step.
2. The engagement lifecycle (lead → deal → engagement → report → renewal) is one continuous thread, not separate apps.
3. Sensitive by default: least privilege, audit trail, nothing client-sensitive exposed without a role.
4. Fast for daily use: keyboard first, dense when the task needs density.
