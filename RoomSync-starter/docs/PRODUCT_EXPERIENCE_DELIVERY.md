# RoomSync complete product experience

## Baseline and boundary

Implementation baseline: branch `codex/complete-mvp`, HEAD
`4a93d27519284ed8dbfb2fff96cda26376e228b4` (`slice 5 completed`). The application
worktree was clean at preflight. The owner supplied Auditor brief/audit files in
the shared workspace; they are preserved alongside this delivery. All changes
are uncommitted for owner inspection; no push or deployment is part of this task.

All five experience checkpoints are one integrated delivery, not a new financial
slice. No financial command, money projection, access policy, migration,
credential, live provider or operating-model decision is changed. There is no
cross-expense net position. Existing development data, `.env` and Docker volumes
are outside the verification fixture.

## What changed in the interaction

| Previously | Current experience |
| --- | --- |
| Combined home/group administration and bill forms | Persistent Home / Groups / Inbox / History; invitation-first Home, ledger-first group, separate People & settings and composer |
| Users locate their own role among technical record sections | Expense personal position, `You (Name)` Share entry, remaining/due/authorized next action first |
| Original Expense total confused with amounts owed by others | One-expense reconciliation: original payable = confirmed cash + waiver + remaining; pending report annotated within remaining |
| Dense payment/dispute/proposal/history stacks | Deliberate Expense -> Share -> Resolution hierarchy; active decisions before supporting records |
| Generic notification expense links | Real authorized Share/proposal/action coordinates and focus; To do separate from Updates/read state |
| Exit competes with ordinary bill actions; history shortcut unfiltered | Exit in settings with consequence modal; previous group opens its filtered History; accurately scoped export labels |
| Exact-term acknowledgement survives edits | Review bound to field/context changes; uncertain attempts still retry their original payload/key |

The same forest/neutral tokens, system sans family, tabular amounts, buttons,
status labels, confirmations, breadcrumbs, timeline and recovery states apply to
sign-in, common decisions and uncommon historical paths. No new package is needed.

## Capability-to-screen and regression map

| Existing capability | Entry and result | Automated evidence |
| --- | --- | --- |
| Session login; unauthorized access | Sign in; persistent account controls; safe unavailable view | Existing backend auth tests; `slice-two.spec.ts`; keyboard case |
| Create/invite/accept | Groups -> Create group -> People & settings; invitations first on invitee Home | Connected product journey; existing group backend/browser cases |
| Select participants; PAYER/EVEN; zero cents | Group -> Add expense -> review live allocation; post -> exact Expense ID | `slice-two.spec.ts`; AUD-001 |
| Understand one bill | Expense personal position + labeled breakdown + original member rows | Screenshot fixture; connected journey; responsive cases |
| Partial report/confirm/reject | Share next action; actual transfer reports and decision timeline | `slice-one.spec.ts`, `slice-two-b.spec.ts`, backend money/concurrency suite |
| Mock handoff and return | Share payment amount -> Go to payment -> explicit return prompt/Later | Existing `slice-two-b.spec.ts`, historical return case |
| Unknown write recovery | Same actor/resource draft, frozen attempted payload/key; retry original request | Existing payment/dispute/waiver/closure/consent cases; connected journey; AUD-002/003 |
| Open issue and append responses | Share -> Question this share; auto Resolution workspace; supporting discussion | `slice-three-a.spec.ts`, `resolution-workspace.spec.ts` |
| Recipient waiver | Resolution -> Choose recipient waiver, exact before/after; or secondary Share action | `recipient-waivers.spec.ts`; AUD-002 |
| Publish exact redistribution | Resolution -> Prepare; exact terms/review; explicit publish confirmation | Existing proposal backend tests; integrated browser cases; AUD-003 |
| Fixed vote; personal increase consent; author decision | Same Resolution, independent decision checklist and exact action forms | Connected journey; `complete-mvp.spec.ts`; backend proposal/race suite |
| Resolve/withdraw; immutable closed history | Debtor controls in Resolution, read-only historical threads/proposals | `dispute-lifecycle.spec.ts`; stale target acceptance |
| Dates/extensions | Share Due date & extensions; recipient-owned dates/decisions | Connected journey; existing reminder/extension backend/browser cases |
| Private persistent reminders | Inbox Updates; exact overdue Share; independent read/unread | Projection tests; connected journey; existing scheduler/suppression tests |
| Exit and retained settlement | People & settings -> Leave; filtered History -> retained Share | Existing exit/export browser and backend cases; connected journey |
| Current-invitation rejoin | Active permitted inviter -> People; former member -> Home invitation | Connected journey; existing invitation identity/race tests |
| JSON exports | Expense records & export; History all-authorized export with scope explanation | `complete-mvp.spec.ts`; connected download; backend export privacy tests |
| Navigation and durable drafts | Typed URL; reload/Back/Forward, resource checks and focus; actor-scoped drafts | `slice-two.spec.ts`, Resolution navigation cases, task focus/accessibility cases |

## Connected manual acceptance (four independent Sessions)

Use provisioned `alex`, `sam`, `casey`, `jordan` accounts with their existing local
passwords. Use a fresh fictional group and mock links only. This scenario changes
only the test records you explicitly create. Each core operation below has an
all-UI counterpart in `product-experience.spec.ts`; API reads there assert saved
facts, not replace the user commands. Screenshots use a separate reproducible
API fixture and are not evidence of all-UI onboarding by themselves.

1. **Alex:** Groups -> Create group. Name it `Connected household`. The empty
   ledger guides Invite someone -> People & settings. Invite the other three
   usernames. **Sam/Casey/Jordan:** Home -> accept the named invitation. Sam
   returns to that group; Add expense is available once members accept.
2. **Sam:** Add expense -> `Connected groceries`, USD `100.00`, select all four.
   Verify four original allocations of $25.00, then post. Expense Overview shows
   Sam paid $100, own allocation $25 and others originally payable $75. Alex's
   entry says `You (Alex)'s share` only in Alex's Session.
3. **Alex:** open own Share, report $18. Remaining stays $25; total stays $75.
   **Sam:** Home -> Review Alex's payment report -> confirm $18 only after the
   fictional external receipt. Alex now remains $7, confirmed cash $18, bill $57.
   The browser regression additionally loses the saved report's response, reloads
   and retries with one original key; no second report is created.
4. If Casey has opted out, enable private collection reminders in Inbox
   -> Reminder preferences first. **Sam:** Expense -> Casey's Share -> set a fictional overdue date/reason.
   **Casey:** Inbox -> Updates -> Review an overdue share. The exact Share opens.
   Request a later date with reason. **Sam:** decide extension Approve with reason.
   Check the accepted date/history; no balance changes. Reminder suppression for
   Open issue, pending payment/extension and exit remains the existing server rule.
5. **Alex:** own Share -> Question this share -> claim $5 with reason. Resolution
   opens automatically; no vote exists. **Sam:** same workspace -> recipient
   waiver $3 with reason. Alex remains $4; cash remains $18; original claim stays
   $5 and Open. Expense reconciliation is $18 + $3 + $54 = $75, distinct from
   the original $100 paid. Pending reports, if any, are part of that $54.
6. **Alex or Sam:** prepare redistribution. Explicit terms: Alex -$2, Casey +$1,
   Jordan +$1, all payable to Sam. Check exact preview, acknowledge and publish.
   Editing terms/context clears acknowledgement. Alex, Sam and Casey record YES
   without combining personal consent. Check approved vote but unchanged money.
   Alex separately accepts the resolution; Casey/Jordan separately accept exact
   $1 increases. Only when all requirements hold: Alex $2, Casey/Jordan $26,
   bill $54. Cash stays $18 and waiver $3. The issue remains Open.
7. **Alex:** explicitly Resolve the issue after reviewing the recorded outcome.
   Inspect closed discussion/proposal history. Reload an old proposal action link:
   it explains execution and retains records rather than offering a new decision.
8. **Alex:** People & settings -> Leave this group -> review consequence -> confirm.
   History opens for that group. Original Share IDs and authorized records remain.
   Expense export is one expense; Export all your authorized history includes
   all authorized historical expenses even when this group's filter is selected.
   Existing historical-settlement regression also reports/confirms another $1
   after exit without exposing unrelated records.
9. **Sam:** People -> invite original creator Alex back (existing creator-left
   policy). **Alex:** Home -> accept the current invitation -> same ledger/Share
   IDs and amounts. Direct foreign-group/wrong-parent/unavailable links show a
   safe recovery view without rendering hidden records.

Use the same named record by its URL/ID, not only its description. The persistent
navigation remains available from nested pages. Browser Back returns to the prior
row/task, and refresh retains the record. A foreground page polls at the unchanged
12-second interval; focus/visibility return re-reads. Editing drafts survive those
reads and navigation/reload under their current actor/resource scope.

## Repeatable synthetic visual evidence

`frontend/tests/showcase-fixture.ts` creates synthetic authenticated API records
through the existing commands in an automatically isolated test schema. It builds
Maple House, $100 Weekly groceries, cash $18, waiver $3, remaining $54, an Open
$5 issue with two responses, an unpublished-decision proposal, Jordan's pending
$5 report, Casey's due update, a one-member empty group and a closed issue.
No credential or payment-provider secret appears in the screenshots.

Before images use original HEAD `4a93d275`; after images use this uncommitted
implementation. Same fixture, viewport sizes and screen coordinates are used.
The before version has its original combined group page; after keeps the exact
Expense/Share/Resolution coordinates. Presentation changes are intentional.

| Screen | Before desktop / mobile | After desktop / mobile |
| --- | --- | --- |
| Home | [Desktop](evidence/product-experience/before/home-desktop.png) / [Mobile](evidence/product-experience/before/home-mobile.png) | [Desktop](evidence/product-experience/after/home-desktop.png) / [Mobile](evidence/product-experience/after/home-mobile.png) |
| Populated group | [Desktop](evidence/product-experience/before/group-desktop.png) / [Mobile](evidence/product-experience/before/group-mobile.png) | [Desktop](evidence/product-experience/after/group-desktop.png) / [Mobile](evidence/product-experience/after/group-mobile.png) |
| Expense | [Desktop](evidence/product-experience/before/expense-desktop.png) / [Mobile](evidence/product-experience/before/expense-mobile.png) | [Desktop](evidence/product-experience/after/expense-desktop.png) / [Mobile](evidence/product-experience/after/expense-mobile.png) |
| Share receipt action | [Desktop](evidence/product-experience/before/share-desktop.png) / [Mobile](evidence/product-experience/before/share-mobile.png) | [Desktop](evidence/product-experience/after/share-desktop.png) / [Mobile](evidence/product-experience/after/share-mobile.png) |
| Resolution consent | [Desktop](evidence/product-experience/before/resolution-desktop.png) / [Mobile](evidence/product-experience/before/resolution-mobile.png) | [Desktop](evidence/product-experience/after/resolution-desktop.png) / [Mobile](evidence/product-experience/after/resolution-mobile.png) |
| Inbox | [Desktop](evidence/product-experience/before/inbox-desktop.png) / [Mobile](evidence/product-experience/before/inbox-mobile.png) | [Desktop](evidence/product-experience/after/inbox-desktop.png) / [Mobile](evidence/product-experience/after/inbox-mobile.png) |
| Empty household | [Desktop](evidence/product-experience/before/empty-desktop.png) / [Mobile](evidence/product-experience/before/empty-mobile.png) | [Desktop](evidence/product-experience/after/empty-desktop.png) / [Mobile](evidence/product-experience/after/empty-mobile.png) |
| Closed issue | [Desktop](evidence/product-experience/before/closed-desktop.png) / [Mobile](evidence/product-experience/before/closed-mobile.png) | [Desktop](evidence/product-experience/after/closed-desktop.png) / [Mobile](evidence/product-experience/after/closed-mobile.png) |

To regenerate **after** evidence, use the regular isolated browser-test setup
(README), set `ROOMSYNC_EVIDENCE_PHASE=after` and run:
`npm.cmd --prefix frontend run test:e2e -- experience-evidence.spec.ts --workers=1`.
Remove that environment variable for routine tests. The evidence test deliberately
skips by default; it is an explicit capture, not a screenshot-diff assertion.
Do not regenerate before images from the changed source. The fixture uses real
application commands against synthetic accounts, never your development database.

## Verification matrix and limits

| Gate | Evidence / result |
| --- | --- |
| Type safety / production startup assets | `npm.cmd --prefix frontend run typecheck`; `npm.cmd --prefix frontend run build` |
| All backend financial/privacy/migration/race regressions | Full pytest suite including four authorized presentation tests: 189 passed (477.64s); 4 dependency warnings |
| Complete browser regressions and connected journey | 42 original browser cases + 6 experience cases: 48 passed (9.8m); evidence capture intentionally skipped in the routine suite |
| Read-only task projection | Four backend cases: actual IDs/roles, pending/terminal transitions, unread independence, historical scope, no money side effects |
| AUD-001 | Zero nonpayer allocation case; original payer identity and no spurious Share |
| AUD-002 | Settled Open issue no fresh waiver; lost full waiver response recovers exact original key |
| AUD-003 | Field/context changes clear review; drafts retained; lost publication response retries exact frozen payload/key after context changes |
| Responsive/keyboard | 320/390/768/1440; long title; core keyboard creation, error, modal Escape/cancel/focus; exact task focus across reload/Back |
| Contrast and graphics | Actual semantic token pairs >=4.5:1 text, focus >=3:1; reconciliation has visible values and accessible text |
| Screen reader / real users | Not run with a live assistive-technology session or real households. No blanket WCAG conformance or usability claim |
| Development safety | Synthetic native PostgreSQL 18 on a separate temporary port and isolated test schemas; no development data, `.env` or Docker volume used |

Accessibility target: [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Automated role/
name/focus/contrast/reflow checks are targeted evidence, not a full conformance
audit. Windows screen-reader interaction, zoom beyond tested CSS widths, and a
real-user usability study remain independent verification. Browser automation uses
Edge/Chromium on Windows; Firefox/Safari are not claimed tested.

Engineering tradeoff: typed browser-history routing and a narrow bounded read
projection improve discoverability without replacing the stack or financial
transaction paths. Current 12-second polling is retained; SSE and shorter polling
are not prerequisites for these screens. Ambiguous old notices intentionally
fall back to their authorized Expense rather than fabricate a Share target.

## Checkpoint record

| Checkpoint | Concrete verification |
| --- | --- |
| 1. Baseline/reference | Clean HEAD/hash preflight, existing route/role matrix, matched synthetic before screens; protected environment unchanged |
| 2. Join/create | Dedicated directory/People/composer; four-session all-UI create/invite/accept/post; exact-cent PAYER/EVEN and draft/rounding regressions |
| 3. Understand/settle | One-expense and Share reconciliation, role-first receipt/report/reject, partial receipts, timeline and unknown-result recovery |
| 4. Resolve/return | Linked independent proposal decisions, exact-action Inbox, scoped exit/history/export/rejoin; AUD-001/002/003 executable cases |
| 5. Integrate/polish | Connected complete UI journey, responsive/keyboard/contrast checks, before/after eight-screen evidence and full regression commands |

Final integrated results (2026-12-20):

- `npm.cmd --prefix frontend run typecheck`: passed.
- `npm.cmd --prefix frontend run build`: passed, 55 modules; no new dependency.
- `python -m pytest -q -p no:cacheprovider`: **189 passed**, 4 existing Pydantic
  metadata warnings under Python 3.14; no failing money/privacy/transaction case.
- `npm.cmd --prefix frontend run test:e2e -- --workers=1 --max-failures=3`:
  **48 passed, 1 intentionally skipped**. The skipped case is opt-in evidence,
  not a missing financial or accessibility regression.
- Explicit `ROOMSYNC_EVIDENCE_PHASE=after` screenshot run: **1 passed (27.0s)**;
  before/after set contains 32 PNGs covering eight screens at desktop/mobile.
- Additional targeted settled-thread reload check verifies the explicit committed
  close before reload. No financial assertion, timeout or amount rule was weakened.

Verification used Python 3.14, PostgreSQL 18 and Edge/Chromium on Windows, a
synthetic temporary database and unique schemas. Browser ports were isolated
from the existing development server. The original backend suite also passed
185/185 before the four read-projection tests were added. Earlier layout-selector
failures and premature cross-session test reads were corrected; an overnight
host-suspended run is excluded. No production correctness assertion was removed.

Independent Auditor review remains appropriate for visual polish, the complete
live screen-reader experience and actual household usability. The delivery does
not authorize a pilot, public deployment, provider integration or financial-policy
change.

