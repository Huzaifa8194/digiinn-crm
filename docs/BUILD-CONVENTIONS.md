# Build conventions (read before writing any screen)

> Also binding: [NEWCOMER-UX.md](NEWCOMER-UX.md) — plain words, a page guide on every screen, illustrations, confirm-before-risky, a toast after every action.

Digiinn360 CRM. Next.js 16 App Router + TypeScript, Drizzle ORM on Postgres (PGlite locally, Neon on Vercel). Visual world: **The Scorecard** (Pakistan cricket broadcast graphics). Read first: `PRODUCT.md`, `docs/FEATURES.md`, `.impeccable/surfaces/src-app.md` (direction contract), `src/app/globals.css` (the whole design system), `src/db/schema.ts`, `src/lib/stages.ts`.

## Next.js 16 notes
- `params` and `searchParams` are **Promises**: `async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; }`.
- Middleware is now `src/proxy.ts` (already done: CSP + login redirect). Don't touch it.
- Server actions: a file starting with `"use server"`, exporting async functions. Forms use `useActionState` in a client component (see `src/components/auth-forms.tsx`) or plain `<form action={serverFn}>` for simple buttons. After writes call `revalidatePath(...)` and/or `redirect(...)`.
- Every page under `src/app/(app)/` is already wrapped in the shell (rail + score strip) by `src/app/(app)/layout.tsx`. Pages only render their content.
- Docs for this exact version live in `node_modules/next/dist/docs/`.

## Security rules (non-negotiable)
- Every page: `const user = await requireUser();` (`@/lib/auth/session`) then `requireCan(user, "<capability>")` (`@/lib/auth/rbac`). Every server action does the same **again** — never trust the page.
- Scope queries by role server-side: sales never see findings or Go/No-Go details; delivery sees engagement detail only for engagements they're assigned to (via `assignments`) or lead; admin sees all. Leadership aggregates never list client contact details.
- Validate all input with `zod` (`import { z } from "zod"`, v4 API: `z.email()`, `z.string().max(200)`). Cap string lengths. Never interpolate user input into SQL; use Drizzle builders or the `sql` tag with parameters.
- Every mutation writes `await audit({ actorId: user.id, actorEmail: user.email, action: "deal.stage", entityType: "deal", entityId, fields: ["stage"], detail: "Proposal sent → Procurement", ...(await requestMeta()) })` (`@/lib/audit`, `requestMeta` from session). Record field **names**, never sensitive values.
- Stage/state changes also insert a `stage_events` row (entityType, entityId, accountId, fromStage, toStage, byId).
- Overrides of gates: admin only, written reason (min 10 chars), and a fresh step-up (`user.stepUpFresh`; if false, redirect to `/step-up?next=<current path>&why=<Overriding a gate>`). Same for exports and user/role management.
- Never store: client credentials, VPN details, evidence, report files, CNIC/card numbers. Findings are summary rows only.
- No `dangerouslySetInnerHTML` with user data. No third-party scripts, fonts, images or fetches (CSP blocks them anyway).

## Data access
- `const db = await getDb();` from `@/db`; tables via `schema.*` (`import { getDb, schema } from "@/db"`). Server-only modules start with `import "server-only";`.
- Put queries in `src/lib/data/<area>.ts` and actions in `src/lib/actions/<area>.ts` (one file per area, owned by one builder).
- Money: deals store `value` + `currency` + frozen `fxRate` (PKR per unit). Convert with `toPkr(value, fxRate)` and display with `short()`/`money()` from `@/lib/format`. Dates: `fmtDate`, `fmtDay`, `dueLabel`, `daysFrom`, `ago` (Asia/Karachi).
- Pipelines, lifecycles, thread stages, gates: `@/lib/stages` (`PIPELINES`, `LIFECYCLES`, `THREAD`, `dealThread`, `engThread`, `NEEDS_HANDOVER`, `NEEDS_GO`, `NEEDS_QA`, `LINES`, `BALLS`).
- The local DB is embedded PGlite and **single-process**: the dev server holds it. Never run `npm run seed`, `next build`, `next dev`, or open `.data/pglite` yourself. Verify with `npx tsc --noEmit` and `npx eslint <your files>`.

## UI vocabulary (use these, don't reinvent)
- Classes in `globals.css`: `.page-head` (h1 + `.sub` + `.actions`), `.crumbs`, `.grid-2` (main + 318px side column), `.grid-halves`, `.stack`, `.row`, `.section-h`, `.btn` (`.primary` gold = the one primary action per screen, `.dark`, `.danger`, `.ghost`, `.sm`, `.lg`), `.field` + `.input/.select/.textarea`, `.form-grid` (`.full`), `.check`, `.search`, `.msg` (`.error/.ok/.warn/.info`), `.tabs` (links with `aria-current="page"`), `.filters`, `.seg`, `.table-wrap` + `.tbl` (rows `.is-stalled`, `.is-won`, `.is-selected`; `td.r` right-align; `.money`), `.tbl-foot`, `.tag` (`.won/.stalled/.live/.ok/.warn/.neutral/.lost`), `.sev` (`.critical/.high/.medium/.low`), `.health` (`.green/.amber/.red`), `.panel` + `.panel-h` (black header, `.count`, `.aside`; `.light`) + `.panel-b` / `.panel-row`, `.dl` (dt/dd pairs), `.furniture` (owner · renewal · next step, fixed order), `.gate` + `.gate-verdict.go/.nogo`, `.timeline`, `.thread` (8-step Signal→Renew stepper; li `.done/.now`), `.empty`, `dialog.sheet`, `.label`, `.num`, `.mute`, `.small`.
- Components: `@/components/marks` → `<Over balls={[...]} />` (THIS OVER six-ball strip; the signature move — show it wherever a deal or account's recent touches matter), `<BallLegend/>`, `<LineChip line product/>`, `<CallMark call/>`, `<Due date/>`, `lineColor(line)`. Icons: `lucide-react`, `strokeWidth={1.75}`, 15–16px.
- Route-specific CSS: create `src/app/(app)/<route>/<route>.css` and import it in that route's page. Use the CSS variables from `:root` only (no new hex colours unless it's a data series). Don't edit `globals.css`, `layout.tsx`, `shell.tsx`, `marks.tsx` or other shared files; if you need a shared helper, add it in your own area file.
- Type: one family — Barlow (`var(--f-ui)`) for UI text, Barlow Semi Condensed (`var(--f-label)`) for labels/headings/caps, Barlow Condensed (`var(--f-num)`) for figures. Tabular numerals everywhere numbers line up.
- States are marks, not colour alone: filled/struck/bracketed/labelled. Overdue = "! Overdue N days" in red. Stalled rows get `.is-stalled` **and** a `.tag.stalled` label.
- Copy: plain, specific, the product's own words (deal, engagement, handover packet, Go / No-Go, retest window). Buttons name their action ("Accept handover", not "Submit"). Errors say what's wrong and how to fix it. Empty states teach the next action.
- Every list has an empty state; every form has pending (`aria-busy`), error and success states; every interactive element has hover/focus/active (the base classes already do).
- Responsive: works at 375px. Tables sit in `.table-wrap` (horizontal scroll); `.grid-2` collapses under 1180px.
- Motion: only state-conveying, 150–250ms, `var(--ease-out)`. No page-load choreography. Gate hover effects behind `@media (hover: hover) and (pointer: fine)`.
- No eyebrow/kicker labels above headings. No gradient text. No side-stripe borders on cards. No emoji or unicode glyphs as icons. All data on screen comes from the database (synthetic seed); never hardcode demo rows into pages.
