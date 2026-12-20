# RoomSync — Acceptance and Test Plan

## Slice 1 acceptance

Use separate sessions for Alex and Sam and a mock external payment link. Alex
creates a $60 expense. Sam owes $30 to Alex. In this original payment workflow,
only Alex's manual confirmation reduces the balance. W-series separately covers
the new recipient-authorized waiver path.

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| T01 | Create a $60 expense with two members | Sam owes exactly 3000 cents. Also verify an odd-cent split, a one-cent expense settled with no share, and rejection of zero, negative, and fractional cents. |
| T02 | Sam opens the configured mock link and returns | Balance and payment status are unchanged. Verify that only the debtor sees the outstanding share's link. |
| T03 | Sam reports $30 | Report becomes REPORTED and Sam still owes $30. The link is hidden while pending and after settlement. Another full report is rejected in both states. |
| T04 | Sam tries to confirm or reject the report | Both actions are forbidden. Expense and audit history are unchanged. |
| T05 | Alex confirms $30 | Outstanding balance is zero. Share and Expense are SETTLED. Receipt and audit history persist. |
| T06 | Replay a financial POST with the same key and request | Original response is returned. Conflicting key reuse returns 409. No duplicate expenses, reports, decisions, or audit events. A lost create response followed by a browser reload and retry produces one Expense. A later intentional entry can use the same values. |
| T07 | Submit concurrent reports or confirmations | Independent transactions serialize. With distinct keys only one report or decision is accepted. With the same key both successes represent one operation. |
| T08 | Enter an invalid amount | Reject zero, negative, fractional, oversized, and mismatched confirmation amounts. Reject non-USD input. Positive partial reports are valid in Slice 2B. The ledger remains intact. |
| T09 | Read or write without permission | Test unauthenticated requests, outsider access, participant role mismatches, and cross-origin mutations. No financial data is exposed to outsiders or mutated. |
| T10 | Correct a previously recorded expense or settled payment | **Deferred.** The full correction workflow will preserve the original and append a linked record under a future owner-approved policy. Slice 1 tests that unsupported changes are rejected and existing facts persist. |
| T11 | Configure a malformed or untrusted link | Startup rejects schemes, hosts, authorities, and paths outside the mock allowlist. Changing the configured host and link together cannot enable an unapproved host or an IP alias. |
| T12 | Fail inside receipt confirmation | Receipt, audit event, and idempotency result roll back together. Retry succeeds after recovery. |
| T13 | Alex rejects a pending report with a reason | Rejection and reason are visible in history. Balance is unchanged, the original report persists, the link returns, Sam can re-report, and the rejected report cannot later be confirmed. |
| T14 | Validate local startup configuration | Reject example or duplicated demo passwords, detect a seeded account mismatch without overwriting it, and reject invalid or noncanonical Origin values. Verify the default and overridden local PostgreSQL port. |
| T15 | Run Playwright with Windows process teardown | Run against a dedicated test database on a nondefault web port. Verify its generated schema is cleaned on success and failure. Reject the development database as a test target. |

The browser flow uses a mock destination, never a live payment provider. API
tests use PostgreSQL and isolate their data. Verify the build with the frontend
type check and run the browser test against the built page with both sessions.

## Slice 2 first delivery acceptance

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| S2-01 | Four users join a group and split $120 | Each of three non-payers owes $30. Sam's report leaves $90 outstanding. His confirmation leaves $60, settles only his share, and leaves the expense OPEN. All three confirmed receipts yield $0 and SETTLED. |
| S2-02 | Select three of four members | The fourth member sees allocations, reports, rejection reason and activity with no obligation. A different member cannot report, confirm, or reject a share. Pending invitees and outsiders cannot access private lists or records. Accepting an invitation grants access to previous group expenses without changing allocations. |
| S2-03 | Select members manually and via Select all, then preview both remainder policies | The payer stays selected. Only active members are selectable. $120.03 uses $30.03/$30.00/$30.00/$30.00 or $30.01/$30.01/$30.01/$30.00. Saved allocations match preview. A one-cent total retains zero allocations and creates no payable shares. |
| S2-04 | Upgrade Slice 1 records in an isolated database | Compare IDs, share balances, open and settled states, reports, decisions, and activity before and after migration. Only the original two participants have access. A pre-upgrade pending report remains confirmable. |
| S2-05 | Retry and race full-share writes | Re-run Slice 1 duplicate, concurrency and rollback regressions. Also check that group creation and grouped expense retries reuse the same IDs and audit records. |
| S2-06 | Sam posts $101.01 in a group created by Alex | The form requires two people including the payer. With all four selected and Payer covers remainder, Sam pays $101.01 and is allocated $25.26. Each other member is allocated and owes $25.25. Display payer, total paid, per-person allocation, and $75.75 outstanding separately. With Sam and Casey selected, posting succeeds and Alex can read the result without an obligation. |
| S2-07 | Update two open sessions | The acting session updates after accepting an invitation, reporting a payment, or confirming it. Other sessions update when the page regains focus or on the visible page's 12-second poll. A hidden page skips polling until visible again. The selected expense and the unsaved description, amount, participant choices, and remainder policy survive a background update. |
| S2-08 | Use group shortcuts at 390 × 844 | Add expense is reachable above the ledger and opens/focuses the dedicated composer. Expenses returns to the ledger with useful focus. Desktop group and settlement flows remain covered. |
| S2-09 | Open and reload group pages | From the home list, open sss at /groups/<id>, reload, and confirm its title and expenses. Back to groups and browser back return to the home list. Opening ss shows only ss data, and expense posts and invitations target ss. Repeat direct navigation and login at a saved address. |
| S2-10 | Open a group as an outsider or pending invitee | The app shell loads, the API denies access, and the page displays no private content with a Back to groups link. After acceptance, the member can read the group at the same address. API failures remain JSON responses. |
| S2-11 | Inspect a long group name on desktop and 390 × 844 | The name wraps without overlapping shortcuts, account controls or the return link. Ledger/composer/People navigation is addressable and moves focus. Home has invitations and tasks, without group-specific expense forms. |

Run the browser scenarios with four independent sessions and mock links.
Retain the historical expense payment regression and the foreground update
regression when changing navigation.

## Slice 2B acceptance

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| B01 | A $30 share reports $10, confirms it, rejects a subsequent $5, then confirms the remaining $20 | The report leaves $30 outstanding, confirmation leaves $20, rejection preserves $20 and its reason, and the last receipt settles only this share. Other unpaid shares keep the expense OPEN. |
| B02 | A $10 report commits but its response is lost; reload and retry; after confirmation submit a new $10 | Retry returns the original report. Cover both the direct form and the return dialog. An uncertain dialog submission resumes its saved operation in the original expense. The later payment has a new ID and key. After both receipts the $30 share has $10 remaining. |
| B03 | Open a mock link for $10 and return | Read the original expense and show the matching amount and recipient once. Later preserves the draft and creates no report. Explicit reporting creates one pending record. Further focus changes do not re-open the same jump prompt. |
| B04 | The share changes before returning | Show the latest pending, settled, or smaller-balance state. Do not submit a conflicting report. Keep the original expense and share identity even when the user was viewing another expense. |
| B05 | Retry, race, validate and authorize partial payments | Cover concurrent reports, repeated confirmation, confirm-versus-reject, overpayment, zero, fractions, 1-cent payments, actor mismatches and transaction rollback. |
| B06 | Open legacy records | Existing pending full reports remain confirmable. Legacy unsettled shares accept partial reports. Original allocations, expense IDs and history persist. |

Re-run Slice 1 and Slice 2A suites, including navigation, amount allocation,
automatic refresh and draft preservation, using isolated databases and mock links.

## Slice 3A acceptance

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| A01 | Sam owes $30, receives a confirmed $10 receipt, opens a $5 dispute, and Alex adds two responses | Both responses are visible in order. Original obligation is $30, confirmed amount $10 and remaining balance $20. The claim and opening balance are $5/$20. No payment is counted twice. |
| A02 | Alex confirms another $18 and then the remaining $2; reload both sessions | Current balance becomes $2 and then $0. The original claim, reason and responses stay visible after full reload, and the thread stays OPEN. Authorized parties can still respond after settlement. Also test a four-person food expense paid by Sam: Alex's $25 share settles through $18/$7 while Casey and Jordan each still owe $25, leaving the expense OPEN. Select it from another same-named expense before payment; its ID must remain in the URL after selection and reload. No new dispute is allowed on the settled share. No current dispute-coverage amount is returned. |
| A03 | Check observers, outsiders, pending invitees and legacy expenses | Active group observers see text, responses and Activity but cannot open another person's thread or respond. Only debtor can open; only debtor/recipient can respond. Pending invitees and outsiders cannot read or write. Legacy threads stay private to the original two people. Authorization precedes replay, including after access is lost. |
| A04 | Retry, duplicate and race statement writes | Same-key retry returns one statement and one audit event. Changed-body reuse and a second thread are rejected. Independent intentional responses can use identical text. Concurrent openings create one thread; concurrent same-key replies create one response. |
| A05 | Race a $5 opening with an $18 receipt against a $20 balance | Test both deterministic Share lock orders. Opening first preserves a $20 snapshot; receipt first rejects $5 against the new $2 balance. The final ledger balance is $2 in both cases. |
| A06 | Inject a failure after the opening or response audit insert | Statement, audit and idempotency result roll back together; the same request can retry successfully. Original text cannot be updated or deleted. |
| A07 | Read several shares with several responses | Each thread and response attaches to its own ID in at most two extra discussion queries. Existing financial totals and payment history remain intact. |
| A08 | Upgrade a real Slice 2B schema | Snapshot financial tables before migration 003 and compare afterward. Partial receipts and pending reports remain valid; an old private share can open a thread and process its pending report after upgrade. |
| A09 | Update independent browser sessions and reload after a lost response | New responses arrive through existing foreground refresh without replacing drafts. Uncertain openings and replies recover their original key and result after reload. Check both group pages and /history. |
| A10 | Validate new input without blocking payments | Reject zero, negative, fractional or excessive claims, blank/NUL/oversized text and forged extra fields. Allow a 1-cent claim, allow opening while a payment is pending, and reject a fresh opening on a settled share. Existing Slice 2B payments and return prompts remain usable. |

Use mock links and isolated test schemas. Re-run Slice 1, 2A and 2B suites,
the TypeScript build and browser navigation/refresh regressions.

## Slice 3 recipient waiver acceptance

Use Sam as payer/recipient, with Alex, Casey and Jordan in the $100 split.
All original allocations are $25. Alex reports $18, Sam confirms, and Alex opens
a $5 dispute while $7 remains. Do not use real payment services.

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| W01 | Sam waives $5 with a reason | Alex shows Original $25, Confirmed cash $18, Waiver $5, Remaining $2. Other shares stay $25; Expense stays OPEN at $52. Original claim/replies remain OPEN and unchanged. |
| W02 | Try debtor/creator/observer, outsider, pending invitee, no Session or wrong Origin | Only recipient with expense access succeeds; unauthorized writes/history reads fail without financial/audit mutation. Lost access is checked before same-key replay. |
| W03 | Zero/negative/fractional/over-balance/unsafe amount, blank/NUL/oversized reason or forged extra field | Reject. A positive 1-cent waiver is valid; zero-balance shares reject a fresh waiver. |
| W04 | Same-key lost response, conflicting reuse, then a new intentional equal waiver | Replay original ID/result with one audit. Conflicting reuse fails; an intentional new key can create another valid adjustment. Recover a full-waiver response after reload even though current balance is zero. |
| W05 | Race waivers, including same-key requests | Latest Share balance is used; no negative balance, duplicate fact or duplicate concession. Same-key requests recover one result. |
| W06 | Race final $7 confirmation and $5 waiver against $7 remaining | Test both deterministic lock orders. Receipt first: cash $25, waiver $0, remaining $0 and waiver rejected. Waiver first: cash $18, waiver $5, remaining $2 and $7 confirmation rejected. No automatic report rewrite. |
| W07 | Fail after adjustment/audit insert or mutate adjustment facts | Parent, line, audit and retry result roll back together; same key can retry. UPDATE/DELETE/TRUNCATE are blocked. Line amount, identity and cross-Expense constraints reject invalid data. |
| W08 | Multiple waivers/receipts/replies; full waiver with no cash | Histories do not multiply one another. A fully waived share may be Settled with $0 confirmed cash; it has no invented Payment. Existing Open thread remains visible/respondable after settlement/reload. |
| W09 | Migrate real pre-waiver 3A schema with partial, pending, rejected, settled and one-cent records | Original financial/discussion tables are identical. Cash totals retain their receipt meaning and waiver starts at zero. Legacy privacy and pending decisions remain valid. Migration is repeatable. |
| W10 | API acknowledges waiver but detail refresh fails | Show recorded-success notice, clear acknowledged draft, do not offer an uncertain retry or duplicate POST. A later refresh displays the saved result. |

Backend evidence: `tests/test_recipient_waivers.py`. Browser evidence:
`frontend/tests/recipient-waivers.spec.ts`. Retain full Slice 1, 2A, 2B and 3A
regressions. Typecheck and build the frontend; use isolated test schemas and
verify teardown on Windows. No lifecycle/voting/reminder implementation is part
of W-series acceptance. T10 remains Deferred.

### Owner manual walkthrough

Use four private browser profiles/sessions. Create/accept a four-person group;
Sam posts $100 with all four participants. Alex reports $18 and Sam confirms it.
Alex opens a $5 dispute and Sam can add replies. Sam's Alex-share panel previews
a $5 waiver with a reason and unchanged $18 cash; explicitly confirm it.

Alex, Casey and Jordan must see the waiver after focus refresh or foreground poll,
but have no waiver control on Alex's share. Reload Alex/Sam and verify $18/$5/$2,
the $5 original claim, all replies, and $25 each for Casey/Jordan. Waiver itself
does not use the separate Resolve/Withdraw controls. No proposal or reminder
controls are delivered. For the separate
full-waiver check, Sam can waive the remaining $2: financial share settles, the
dispute stays OPEN, and the original parties can continue responses.

## Slice 3 lifecycle and historical dispute acceptance

These cases supersede the 3A lifetime-one-thread and always-Open baseline.
Financial settlement and explicit dispute closure remain independent.

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| L01 | Sam pays $100/four; Alex cash $18, claim $5 with two replies, waiver $3; Alex Resolves at $4 | Resolve is allowed; cash $18, waiver $3, remaining $4 and other shares unchanged. Thread becomes RESOLVED/read-only; immutable debtor/time/outcome event and audit exist. |
| L02 | New claim up to $4 after Resolve, then Withdraw | New thread links the original ID. At most one Open; withdrawal preserves $4 balance. Both histories/replies and original waiver remain visible after reload to every authorized viewer. Closed threads cannot reopen or accept fresh replies. |
| L03 | Recipient/observer/outsider/pending invitee/anonymous/wrong Origin attempts closure; old-key replay after access loss | Only debtor with expense access can close. Group/legacy read rules remain unchanged. Authorization precedes replay; rejected attempts create no lifecycle/audit/retry result. |
| L04 | Same-key sequential/concurrent replay, changed operation reuse, lost response followed by reload, and old replay after successor creation | One terminal event/audit per thread. Retry uses original key and result, including after closure; conflicting reuse fails. Old replay never closes a successor. Later intentional operations use new keys. Acknowledged success followed by failed detail read reports success without offering uncertain resubmission. |
| L05 | Inject audit failure after event/index mutation for both terminal actions | Event, Open-index change, audit and retry result roll back together; same key can retry successfully. No financial fact changes. |
| L06 | Race two new openings; reply versus Resolve/Withdraw in both Share-lock orders; race terminal actions | One Open only. Reply first invalidates an older Resolve revision, but may precede Withdraw. Close first rejects a new reply. At most one terminal action succeeds; histories and money remain consistent. |
| L07 | New reply, receipt or waiver after displayed outcome; cancel confirmation dialog | Stale Resolve is 409, refresh/review permits a new confirmation. Cancelling the dialog writes nothing. Withdraw records the locked latest outcome. |
| L08 | Fully settle by cash/waiver while thread Open, reply, explicitly close and reload | Existing Open thread remains accessible/respondable. Zero-balance Share cannot create a new claim before or after closure. Closed history remains visible/read-only; settlement never resolves automatically. |
| L09 | Upgrade a real 001-004 schema with waiver, original thread/reply, group and private legacy pending reports | All original financial/discussion/audit/retry facts preserve IDs and values. Old thread becomes Open without invented closing events. Migration is repeatable; legacy pending confirmation and private lifecycle operations work. |
| L10 | Mutate terminal facts/Open index directly; bypass API to insert second Open thread | Immutable events reject UPDATE/DELETE/TRUNCATE; direct index mutation fails; database uniqueness rejects second Open. Failed inserts leave original history intact. |
| L11 | Background focus refresh with unsent linked-claim draft; reload a chosen expense | Draft text/amount and exact expense URL remain. Terminal action success refreshes actor immediately; existing foreground/focus/12-second behavior remains unchanged. |

Backend evidence: `tests/test_dispute_lifecycle.py`; browser evidence:
`frontend/tests/dispute-lifecycle.spec.ts`. Retain all Slice 1-3A, partial-payment,
navigation, payment-return, settlement/discussion and waiver regressions. Run
full backend and Playwright suites plus TypeScript/build in isolated test schemas.
Do not run setup against development data as part of automated acceptance.

### Lifecycle owner walkthrough

1. Stop the web server; keep the existing database/container. Rebuild the frontend,
   load existing environment settings and run `python -m roomsync.setup` with the
   existing virtual environment to apply migration 005; restart Uvicorn as README
   describes. Do not recreate volumes or change passwords.
2. In four independent sessions, use an accepted group. Sam posts $100 for all
   four. Alex reports $18; Sam confirms. Alex opens $5 claim and Sam adds two
   responses. Sam waives $3 with a reason. All viewers see $25/$18/$3/$4, original
   $5 claim and Open thread. Casey/Jordan each still owe $25.
3. Alex selects Resolve, cancels once and verifies Open, then confirms acceptance
   of the $4 recorded outcome. Reload Alex/Sam: Resolved/read-only history,
   closing actor/time, two responses and unchanged money. Sam cannot close it.
4. Alex opens a new $4 claim linked to the previous ID, then confirms Withdraw.
   Reload: both closed threads and waiver history remain visible; no new reply
   controls on either thread. Remaining is still $4. Other members can read only.
5. In a separate positive-balance Open thread, settle the Share fully and reload.
   Existing thread stays Open and accepts authorized replies; no new claim is
   allowed. Explicitly close it and verify retained read-only history at $0.

Walkthrough order for code review: `DisputePanel.TerminalActions` ->
`Ledger.closeDispute` -> `disputeLifecycle.submitClosure` ->
`http.resolve_dispute/withdraw_dispute` -> `disputes.authorize_closure` ->
`http.idempotent` -> `disputes.close_dispute` / migration 005 triggers ->
`ledger.audit` / transaction commit. Then read `http.get_expense` ->
`ledger.expense_detail` -> `adjustments.attach_history` ->
`disputes.attach_threads`, followed by L01/L06/L09 backend tests and the browser
resolve/new-linked/withdraw test. Discussion rows never enter the financial SUM.

## Future slice acceptance

- Any approved correction or reversal preserves originals and adds linked history.
- Dispute and voting preserve individual dissent, restrict sensitive reads, and
  apply approved eligibility, timing, and balance rules.
- Reminders honor notification preferences and avoid duplicate notices. The
  delegated private in-app MVP defaults collection on with an explicit opt-out;
  external delivery remains outside scope.
- Exit is immediate and protects relevant history without exposing unrelated
  future activity.

These formerly future goals are now exercised by the integrated cases below;
general correction/reversal, real payment providers and external delivery remain
outside the local MVP.

## Slice 3 proposal and redistribution acceptance

| ID | Scenario | Expected outcome / evidence |
| --- | --- | --- |
| P01 | Alex owes Sam $7 after $18 confirmed; propose Alex -$5, Casey/Jordan +$2.50 each | Three/four yes locks group approval but changes no balance without both increased debtors' explicit consents and Alex's separate acceptance. Final prerequisite executes automatically: $2/$27.50/$27.50; group $57 unchanged, cash $18, waiver $0, Alex net redistribution -$5. `test_proposals.py`. |
| P02 | Explicit YES with disclosed increase, ordinary YES, vote changes and early failure | Only disclosed affirmative consent records acceptance of the exact additional obligation. Ordinary YES grants no consent. Record vote revisions; final failure uses yes + not-yet-voted < required; final result rejects further votes. |
| P03 | Creator/observer/outsider/anonymous/cross-Origin/forged member attempts commands | Only dispute debtor/recipient publishes; fixed electorate votes; only increased debtor consents; only dispute author accepts; only proposal author withdraws. Existing Session/Origin rules and access-before-replay remain. |
| P04 | Waiver, dispute Resolve/Withdraw, refusal, proposal withdrawal or electorate exit | Unexecuted proposal becomes Superseded/Cancelled/Refused/Withdrawn as appropriate, without executing terms. Original votes and decisions remain. Executed adjustments cannot be undone by later exit/closure. |
| P05 | Final votes or prerequisites race/retry; inject execution audit failure | One adjustment/event only. Same key replays original result even after completion. Parent/lines, vote/consent/acceptance, event, audit and retry result roll back atomically on failure. |
| P06 | Receipt or exit competes with execution in both deterministic lock orders | Latest Group/Share lock state governs. No negative balance or stale execution. Exit before final acceptance cancels; exit after execution preserves the adjustment/debt. `test_mvp_integrity.py`. |
| P07 | New member/rejoin after proposal publication | Can view under active access, cannot vote or change original electorate/threshold. Rejoining never revives cancelled proposals. |
| P08 | Invalid/duplicate/cross-scope/zero/fractional/boolean/excessive terms or changed balances | Reject invalid publication. Exact changes sum to zero within existing Expense/Recipient Shares. If latest balance prevents execution, cancel; do not resize terms. Original allocations/cash/waiver remain distinct. |
| P09 | Read/export multiple threads/replies/votes plus cash, waiver and executed redistribution | Histories never participate in payment SUM. Cash stays $18 in the browser's $100/$3-waiver/$2-redistribution example; original $5 claim and both responses remain. `complete-mvp.spec.ts`. |

## Slice 4 persistent reminder and extension acceptance

| ID | Scenario | Expected outcome / evidence |
| --- | --- | --- |
| N01 | Default/set date; request later date; recipient approve/reject | Default seven days, aware timestamps. Only proper parties act. Approval atomically appends decision/date/audit and reschedules; rejection retains date/reason and permits another request. One pending request; financial fields unchanged. |
| N02 | Due Share with Open dispute, pending report/extension, opt-out, exit or zero balance | No collection delivery; whole-Share conservative suppression. New proposals' vote/consent reminders remain separate. `test_reminders_and_exit.py`. |
| N03 | Run persistent worker, restart/retry, two workers, rolling 24-hour boundary | One immutable delivery per eligible slot/action and no second within 24 hours. Existing jobs survive, catch up once, and deactivate completed proposal actions. Page GETs create no delivery. |
| N04 | Complete vote/consent/acceptance or end proposal | Corresponding pending action disappears and its reminders stop. Newly joined users get no old voting authority/actions. No expiry, penalty or assumed consent. |
| N05 | Inject date/extension audit failure or notification insertion failure | Date/decision/index/job/audit/retry changes roll back together. Failed delivery leaves the due job recoverable; retry yields one notice. |
| N06 | Open private inbox and its expense link in browser | Only owner reads/marks it. Correct group/expense ID restores through refresh; former parties use /history. Actual worker delivers before inbox read. Extension approval remains visible with unchanged $7. `complete-mvp.spec.ts`. |

## Slice 5 exit, history and JSON acceptance

| ID | Scenario | Expected outcome / evidence |
| --- | --- | --- |
| E01 | Exit with unpaid/pending/disputed money, including creator | Immediate departure with immutable event; no reassignment/payment/waiver. Other active members receive private membership notice. Exact retry creates no second departure. |
| E02 | Former direct participant versus former uninvolved observer | Direct pre-exit Expense remains available in history, including relevant later settlements/discussion. Nonparticipated old bills, current roster/group page and unrelated new bills are denied in lists, detail, activity, deep links and export. |
| E03 | Historical payer/recipient attempts settlement or new group commands | Original report/confirm/reject/waiver and extension roles remain. Existing Open thread can respond/close; new disputes/proposals/votes/expenses require active membership. No creator bypass. |
| E04 | Rejoin without invitation, stale acceptance, current invitation and creator re-invitation | Direct join after exit fails. Rejoin requires current immutable invitation ID; missing/old ID fails without reactivation. Authorized acceptance restores same identity/Share IDs/allocations and current-member visibility. Only active creator invites generally; active members may re-invite original creator. No implicit successor. |
| E05 | Fixed voter exits during approved-but-unexecuted proposal; inject failure | Cancellation and departure commit together, preserving votes/consent; injected failure preserves original membership and active proposal. Both lock orders with execution are tested. |
| E06 | Download per-Expense/history JSON | Authorized balances, original claims/allocations and financial/proposal/date history present; no credentials, Sessions, retry records, payment links or unrelated bill IDs. Browser download is parsed/asserted. |
| E07 | Migrate genuine 001 and 005 databases and rerun migration | Original IDs/facts, closed/open threads, responses, waivers, cash, pending reports and cached keys remain. No fake historical membership/notifications created. `test_slice_two.py`, `test_dispute_lifecycle.py`, `test_mvp_integrity.py`. |

## Integrated browser and local acceptance

`frontend/tests/complete-mvp.spec.ts` drives the four-account waiver/lifecycle/
proposal flow, actual reminder delivery and date approval, historical settlement,
JSON download, actual mock-link return to authorized former-member history,
lost final-consent recovery, and a delayed Expense save that must
not wipe the next draft. Existing Slice 1-3 tests continue to cover navigation,
same-named bills, mobile 390 x 844 layout, payment return and draft preservation.

Use [DEMO_WALKTHROUGH](DEMO_WALKTHROUGH.md) for one exact owner sequence. The
default dates/history/notification policies are delegated assumptions documented
in PRD. All automated data is synthetic and schemas belong to dedicated test
databases ending in `_test`. Run backend and browser suites sequentially when
sharing a test database; concurrent suites should use different dedicated test
databases because cleanup tests assert the complete namespace set. Never weaken
cleanup assertions or use development data to avoid that test-environment race.

## Definition of Done

A working frontend, FastAPI API, PostgreSQL persistence, session authentication,
audit history, migration, local startup and example configuration. Run applicable
tests, report deferred scenarios, and keep design and acceptance docs current.
The live payment provider and final URL policy require owner confirmation before
any live links are configured.


## Integrated navigation and resolution UX regression (2026-12-19)

| ID | Scenario | Independent expected outcome |
| --- | --- | --- |
| U01 | Four-account expense overview -> Share -> workspace -> back/reload | Overview contains original allocations, remaining/status summaries and important tasks; no full report/dispute/waiver/date/Activity blocks. Each detail URL keeps the exact Expense and Share. |
| U02 | Debtor submits an Open dispute | Its linked workspace appears automatically; original claim/current balance/next paths are visible. No Proposal, vote, consent or financial adjustment is created automatically. |
| U03 | Jordan is creator, Alex debtor, Sam recipient; Alex publishes exact -$5/+2.50/+2.50 | Alex publishes without recipient authorization. Sam NO plus the other three YES approves the vote. Remaining stays $7 until Alex accepts and Casey/Jordan individually consent; execution yields $2/$27.50/$27.50 with cash still $18. |
| U04 | Recipient waiver in the same workspace, then final receipt | Claim $5 and cash $18 survive waiver $5 (remaining $2), then cash $20/waiver $5/remaining $0. Thread stays Open; reload retains responses and permits a new authorized response, but no new dispute. |
| U05 | Unpublished Expense/proposal, response/payment/waiver drafts; polling, reload and navigation | Account/resource-scoped drafts and uncertain keys survive supported recovery paths. No background read or page navigation submits financial commands. Explicit publication reviews exact affected members and requires confirmation. |
| U06 | 390 x 844 long group name and workspace | Navigation and buttons remain readable without horizontal overflow. |
| U07 | Wrong Share/Expense pair; group outsider; private legacy link | No fallback to another Share or disclosure. Original two-party privacy remains; private legacy workspaces offer no group redistribution. Group creator has no special financial controls. |

Executable evidence: frontend/tests/resolution-workspace.spec.ts plus the updated
existing 38 browser cases. Existing payment, lifecycle, waiver, reminder, exit,
export, mobile and draft assertions are retained and navigate through the new
explicit entries. No fixture uses the development database or real links.

## Complete product experience acceptance (2026-12-19)

The owner-approved [Implementation Prompt](PRODUCT_EXPERIENCE_IMPLEMENTATION.md)
supersedes earlier combined-page/scrolling UI instructions, not financial or
privacy outcomes. Current capability/screens/tests and manual steps are in
[PRODUCT_EXPERIENCE_DELIVERY](PRODUCT_EXPERIENCE_DELIVERY.md).

| Case | Independent expected outcome | Coverage |
| --- | --- | --- |
| PX-01 | Invitation-first Home, directory/create, ledger-first group and scoped People settings; first valid bill | Connected all-UI four-session journey |
| PX-02 | $100 total vs $75 payable; report $18 leaves $75 until confirmed, then $57; waiver $3 gives $54; pending annotation never a paid segment | Connected journey; matched fixture; existing settlement cases |
| PX-03 | Share action leads; exact authoritative reconciliation/timeline retains report/confirm/reject and multiple partial payments | Slice 1/2B regressions and connected journey |
| PX-04 | Independent votes, personal consent, author acceptance and execution; approved vote alone never changes debt; closed history remains | Complete MVP, Resolution, connected journey; proposal backend cases |
| PX-05 | Current task vs read update independent; real exact IDs focus correct action on reload/Back; stale terminal and unavailable recovery | Projection backend cases; connected and accessibility cases |
| PX-06 | Exit leads to filtered History; former direct rights and original IDs survive; unrelated bills hidden; exports labeled to actual all-authorized scope; current invitation rejoin | Existing exit/history/export cases; connected journey |
| PX-07 / AUD-001 | $0.01 two-person expense: original payer only, nonpayer zero allocation has no due/Share and no payer label | `product-experience.spec.ts` AUD-001 |
| PX-08 / AUD-002 | At $0 an Open issue/history remains but no new waiver; an uncertain original full waiver remains recoverable with one key | AUD-002 plus existing full waiver recovery |
| PX-09 / AUD-003 | Changing amounts/reason/recipient/member/balance context invalidates review and preserves inputs; attempted payload/key remain exact after context change/reload | AUD-003 browser case and existing proposal replay backend coverage |
| PX-10 | 320/390/768/1440 reflow, long labels, visible primary action/ledger, no page overflow; meaningful roles/names and text alternative to chart | `experience-accessibility.spec.ts`, group long-title case |
| PX-11 | Keyboard group creation and form error; modal Cancel/Escape return focus; exact decision target and Back focus survive reload | Accessibility browser cases |
| PX-12 | Deterministic before/after eight-screen desktop/mobile visual evidence; screenshot fixture never uses durable data | Explicit evidence capture, skipped by default |

Test schema isolation and cleanup remain mandatory. Preserve all existing
financial, privacy, migration, exact retry, concurrency and transaction assertions
when changing selectors. The connected scenario uses product UI for its commands;
API reads are assertions. The separate visual fixture is intentionally API-built.

Target WCAG 2.2 AA: actual semantic colors/focus, keyboard, form names/errors,
text alternatives and responsive behavior are tested. A live screen-reader smoke
session and broad browser/real-user accessibility review remain unverified;
passing these targeted tests is not a full conformance claim.
