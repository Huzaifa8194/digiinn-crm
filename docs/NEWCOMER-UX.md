# Newcomer UX pass (binding for every screen)

Goal from the owner: **anyone who has never used a CRM, and isn't technical, can open any page and know what it's for, what to do, and what just happened.** More visual, less jargon, safer, with complete feedback. Keep The Scorecard look (green rail, black strip, gold actions), it stays bold. All rules in `docs/BUILD-CONVENTIONS.md` still apply (security, server-side checks, audit, zod).

## Shared kit (already built; use it, don't rebuild it)

- `@/components/help` (client):
  - `<PageGuide id="deals" title="…" art={<Illo name="handshake" size={150} />} lead="One sentence: what this page is for." points={["You can …", "…"]} />` at the **top of every page**, under `.page-head`. Hide/show is remembered per person.
  - `<Term k="handover" />` or `<Term k="handover">handed over</Term>`: a word with a dotted underline that explains itself on tap. Keys are in `@/lib/glossary` (crm, lead, deal, stage, call, nextStep, touch, handover, engagement, goNoGo, finding, retest, renewal, account, contact, owner, pipeline, target, stepUp, audit). Use it on the first occurrence of jargon in headings, labels and panel titles.
  - `<Visibility>Only you and the project team can see this</Visibility>`: put it in the header of any panel holding sensitive data (findings, scope, contacts, testing checks, security log).
- `@/components/illustrations` (server-safe): `<Illo name="…" size={…} />`, names: welcome, inbox, handshake, handover, shield, report, renew, team, journey, trophy, lock, radar, empty, allclear, people, wire. Use in page guides, **every empty state**, and celebration moments (deal won → trophy).
- `@/components/feedback` (client):
  - `useFeedback(state)` / `<Feedback state={state} />`: pops a toast for every server-action result. Actions return `{ ok: "Deal moved to Proposal sent.", next: "What happens next: …" }` or `{ error: "…" }`. **Every form gets a toast**, plus the existing inline message for screen readers.
  - `<SubmitButton pendingText="Saving…">Save next step</SubmitButton>`: use for every submit button (spinner, no double-submit).
  - `<ConfirmSubmit title="Mark this deal as lost?" body={<>…what will happen…</>} confirmLabel="Yes, mark as lost">Mark as lost</ConfirmSubmit>` inside the form, for **every action that is hard to undo or affects someone else**: mark lost, reject or accept handover, change stage backwards, delete/remove anything, close/spam a lead, convert a lead, deactivate/reset/role-change a user, end sessions, override a gate, export data, move a project to Testing live / Delivered. The body says in plain words what changes, who is notified/affected, and whether it can be undone.
  - `<NextHint>`: one short line under an important button saying what will happen when pressed ("Delivery gets 3 working days to accept this.").
  - `notify` = sonner `toast` for client-only events.
- Icons: prefer `@phosphor-icons/react` with `weight="duotone"` (client components) or `@phosphor-icons/react/ssr` (server components) for friendly, visual icons. lucide may stay where it already is, but new icons use Phosphor.
- Empty states: `.empty-state` with an `<Illo>` (≈120px), a bold line, one sentence that teaches, and the action button that fixes it.

## Words (use these in all visible text; keep DB values and URLs unchanged)

| Old | New (visible text) |
|---|---|
| Pipeline | Deals |
| Lead inbox / Leads | New enquiries / Enquiry |
| Accounts | Clients |
| Engagements | Projects |
| Renewal radar | Renewals |
| Bench | Team schedule |
| The Wire | Big picture |
| Watchtower | Security log |
| Stage | Step |
| Call: Commit / Best case / Pipeline | Confidence: Sure / Likely / Early (keep the marks) |
| THIS OVER / balls | Recent contact (last 6). Legend in words: No reply · Small step · Meeting · Signed · Gone quiet |
| Handover packet | Handover form |
| Go / No-Go | Ready to test? (with the four safety checks) |
| GO / NO-GO verdict | READY TO TEST / NOT READY YET |
| Findings ledger | Security problems found |
| Exposure clock | Days open |
| Touch | Contact / note |
| Trigger | Why they're buying |
| Scope sheet | What we're testing |
| RoE | Rules of the test |
| Step-up | Confirm it's you |
| Audit log | Activity record |

Headings use plain words; the expert term may follow in brackets once, e.g. "Projects (engagements)".

## Visual over text

- Prefer **cards with icons and colour** over bare tables where a person scans by eye; keep tables where comparing numbers matters, but give each row a visual anchor (icon, coloured dot, progress bar).
- Show progress as **bars/steppers**, status as **coloured badges with a word**, never colour alone.
- Big, friendly numbers for counts that matter ("3 enquiries waiting").
- Every status/badge has a `title` or a `<Term>` explaining it.

## Feedback & safety checklist (per screen)

1. A `PageGuide` with an illustration at the top.
2. Every button names its result ("Accept handover and start the project"), shows progress, and toasts the outcome with "what happens next".
3. Every hard-to-undo action uses `ConfirmSubmit` with a plain explanation.
4. Disabled buttons say why (visible text next to them, not only a tooltip).
5. Errors say what went wrong and how to fix it, in plain words, never codes.
6. Sensitive panels carry a `Visibility` note.
7. Empty states use an illustration and an action.
8. Forms: labels in plain words, a one-line hint under tricky fields (`.next-hint`), sensible defaults, required fields marked "(required)".

## Feedback after a redirect

Actions that `redirect()` can't return a toast. Redirect to the target with `?flash=<key>` and render `<FlashFromUrl messages={{ "<key>": { ok: "…", next: "What happens next: …" } }} />` (from `@/components/feedback`) on the target page. Keep keys short and fixed (never put user text in the URL).
