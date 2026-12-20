# RoomSync engineering progress and architecture index

This index follows five product slices, not nested product milestones. The owner
authorized the integrated MVP on 2026-12-15, including ordinary engineering/MVP
defaults without intermediate approval pauses. Safety boundaries, original
financial facts, existing development data and real-payment exclusions remain.
All examples are fictional; no local credentials are recorded.

| Slice | Product delivery / status | New mechanism, not a new framework | Main entry points |
| --- | --- | --- | --- |
| 1 | Two-user ledger, report/confirm/reject, Session and audit; delivered | Existing baseline stack and transaction-bound idempotency | http.py, ledger.py, auth.py, migration 001 |
| 2 | Groups, allocation selection, partial payments and safe navigation/return; delivered | Existing stack reused; allocation vs obligation, URL selection and durable drafts | groups.py, allocation.py, ExpenseForm, PaymentReturn, migration 002 |
| 3 | Discussion, waivers, historical threads, public votes, consent and redistribution; delivered and verified | Immutable domain events/projections; Group then Share coordination and deferred exact-term checks | disputes.py, adjustments.py, proposals.py, coordination.py, migrations 003-006 |
| 4 | Dates, extensions, pending actions, private persistent reminders; delivered and verified | Durable PG jobs/deliveries, SKIP LOCKED, in-process asyncio lifespan worker | reminders.py, DuePanel, NotificationsPage, migration 007 |
| 5 | Immediate exit, limited history/settlement, invitation rejoin and JSON; delivered and verified | Membership events, direct-participation authorization view and invitation identity | groups.py, expense_viewers, join/exit/export APIs, migration 008 |

## Slice 1: ledger and authenticated receipt decisions

- Technologies introduced by the historical baseline: React/TypeScript/Vite,
  FastAPI/Pydantic/Uvicorn, PostgreSQL with psycopg2, pytest and Playwright.
  The current assignment reuses these; it introduces no dependency or framework.
- Data: Expense -> Payable Share -> Payment -> immutable Payment Decision.
  Integer USD cents, append-only audit, actor/key fingerprint/result in the same
  transaction. Session cookie identifies actor; server checks the financial role.
- Flow: PaymentReportForm -> http.report -> authorize_share -> idempotent ->
  ledger.report_payment/locked_balance -> report/audit/cache -> commit.
  Confirmation independently requires recipient; only then cash increases.
- Tradeoff: explicit parameterized SQL keeps financial writes/locks visible;
  an ORM could reduce mapping code but would not remove authorization/transaction
  work. Live providers, reversal and general original-expense editing are excluded.
- Verification: test_slice_one.py, test_config.py, test_setup.py and
  slice-one.spec.ts. Historical checkpoint b21b7c5.

## Slice 2: groups, allocation, partial payment and navigation

- Reused all baseline technologies. Migration 002 adds membership and immutable
  Expense Allocations; positive non-payer allocations create separate obligations.
  PAYER/EVEN only allocate original equal-split cents.
- Flow: ExpenseForm -> NewGroupExpense -> validate_group_participants ->
  equal_allocations/add_allocations -> expense/allocations/shares/audit.
  Partial reports reuse the ledger with one pending report and exact receipt.
- App dispatches URL pages; selected expense persists as ?expense=id.
  PaymentReturn reads current state before an explicit report. Actor/resource
  sessionStorage preserves uncertain payload/key and unsent drafts.
- Tradeoff: manual URL dispatch is sufficient for this small page set; no routing
  library/SSE was introduced. Foreground/focus and 12-second polling remain.
  Multiple original payers, additional splits and cross-bill aggregation defer.
- Verification: test_slice_two.py/test_slice_two_b.py and matching browser suites,
  including 390 x 844 navigation, same-named expense reload and draft preservation.
  Checkpoints 19fe6bd/c218b79. The integrated work fixes the pending-save reset race:
  new Expense inputs stay disabled until save and local reset both finish.

## Slice 3: disagreement, waiver, lifecycle and exact redistribution

- No new library. Migrations 003-005 add immutable claims/replies, waiver facts,
  terminal events and protected Open index. Checkpoints da9d7ce/43c0c44 and
  verified waiver/lifecycle commit 17665ee.
- Migration 006 adds proposals/terms/fixed electorate/votes/consents/acceptance/
  events plus protected active index. Independent cash, waiver and net
  redistribution aggregates compute remaining balance; discussions/votes never
  join into cash SUM. Deferred checks require exact balanced execution lines.
- Flow: ProposalsPanel/ActionForm -> role check -> idempotent -> proposals
  publish/vote/consent/accept -> evaluate -> Group then ordered Share locks ->
  adjustment/event/audit/cache -> commit. Final prerequisite executes immediately.
  A vote alone never imposes debt; personal consent and author acceptance differ.
- Coordination uses FOR NO KEY UPDATE to serialize writers while permitting
  immutable FK references. Waiver, close and voter exit atomically supersede/
  cancel unexecuted proposals. Cached operation replay precedes only new-state
  checks, never access/role checks.
- Tradeoff: coarse per-group locking is easy to review and sufficient locally;
  fine-grained membership/version coordination could improve large-group
  throughput but adds complexity. First-version existing Expense/Recipient
  Shares only; no refund, reversal or new nonparticipant debt.
- Verification: test_slice_three_a.py, test_recipient_waivers.py,
  test_dispute_lifecycle.py, test_proposals.py, test_mvp_integrity.py, and browser
  discussion/waiver/lifecycle/complete-mvp suites. Deterministic lock-order tests
  include execution vs receipt/exit, and rollback preserves prerequisites/facts.

## Slice 4: dates, extensions and durable private reminders

- Reused PostgreSQL and Python standard-library asyncio/datetime; no broker,
  queue service, cron infrastructure or external notification SDK added.
- Migration 007: share_due_events/share_schedules, extension request/decision and
  protected pending index; reminder_jobs/preferences; immutable notifications
  and separate owner read receipts. Dates are aware instants, displayed locally.
- Flow: DuePanel -> strict aware-date payload -> authorized/idempotent
  set_due/request_extension/decide_extension -> Share lock -> date/decision/job/
  audit/cache commit. New dates serialize in Pydantic JSON-mode fingerprints,
  preserving existing primitive-only request fingerprints.
- Delivery: lifespan -> worker_loop (30s) -> run_due/ensure_jobs -> per-candidate
  transaction -> Group/Share then job SKIP LOCKED -> eligibility/24h history ->
  notification + next run -> commit. GET inbox never creates delivery.
- Tradeoff: local app/CLI must run, but persistent jobs survive restarts and
  coalesce missed intervals. Reconciliation scans existing Shares; larger-scale
  indexing/partitioning can be separate work. Private in-app only, no channels,
  quiet-hour customization, penalties or current disputed-coverage calculation.
- Verification: test_reminders_and_exit.py, test_mvp_integrity.py and
  complete-mvp.spec.ts exercise approval/rejection, suppression, ownership,
  rollback, concurrent delivery, actual worker, deep link and rejoin resumption.
  Delivery slots advance past the last actual delivery, avoiding reused-slot
  suppression after a completed/absent Share becomes eligible again.

## Slice 5: exit, resource history, invitation identity and export

- Reused Session/Origin, SQL view, immutable events and JSON; no new dependency.
  Migration 008 adds membership_events and current left status. UNION access
  grants active members all group records, former direct participants their
  pre-exit Expense history, and original legacy parties their private records.
- Exit flow: ActionForm -> authorize_exit/idempotent -> Group lock ->
  cancel_for_exit -> membership EXITED/status + private notices + cache -> commit.
  Settlement/debt never gates exit and executed adjustments remain unchanged.
- Historical parties keep original report/confirm/reject/waiver/date/extension
  and existing-thread discussion/closure roles. Mock-link return rechecks access
  and restores the original Expense in history when no longer active. New group actions require active
  membership. Group page/roster stays denied; /history restores authorized IDs.
- Rejoin: authorized new invitation -> current INVITED event ID in Group list ->
  UI sends invitation_id -> locked groups.join validates current identity ->
  JOINED/status commit. An old acceptance cannot reactivate a later invitation.
  First-time legacy joins remain compatible; active retries add no event.
- Export: authorized read-only repeatable snapshot -> ledger plus independent
  histories -> roomsync-history-v1 JSON, per Expense/history ledger, omitting
  credentials, payment URLs, operation keys and unrelated records.
- Tradeoff: direct Expense participation is a conservative resource boundary;
  rejoin restores established active-member history. JSON keeps nested history
  without flattening to CSV. No automatic successor, empty-group recovery,
  account deletion or broader former-member access is claimed.
- Verification: test_reminders_and_exit.py, test_mvp_integrity.py and
  complete-mvp.spec.ts cover stale invitation replay, privacy, historical payment,
  download, preserved IDs, cancellation rollback and membership/execution races.

## Delegated MVP assumptions

- Due dates: per Share, seven-day default, recipient-controlled, aware timestamps.
  One pending extension; debtor proposes later future date, recipient decides.
- Collection: private in-app, opt-out, at most once per Share/24h. Pause whole
  Share for Open dispute/pending report/extension, zero balance or absence.
- Proposal actions: separate vote/consent/author acceptance, at most one reminder
  per applicable incomplete action/24h. No expiry; no nonresponse-as-consent.
- Exact terms include the disputed Share and active affected debtors. Consent
  survives a vote change unless explicitly refused; refusal ends the proposal.
  Financial execution does not automatically close an objection.
- Former members access directly participated pre-exit Expenses and their later
  relevant history, with original settlement roles but no new group actions.
  Active rejoin restores whole-group visibility, including the absence period.
- Invitations: active creator generally controls them; active members may invite
  a departed original creator back. No successor; an empty group without a valid
  invitation has no automatic membership recovery, but original settlement
  rights remain. Export is JSON, not account deletion.

## Verification and checkpoint log

- Baseline: master at 43c0c44 with valid uncommitted waiver/lifecycle/PRD work.
  Preserved and checkpointed on codex/complete-mvp as 17665ee after the prior
  verified 144 backend/32 browser results. The unrelated empty docs/docs file
  was deliberately not committed or removed.
- Final backend: python -m pytest -q --tb=short -p no:cacheprovider: 185 passed.
  One Pydantic alias-metadata warning remains; no failing test. This includes
  genuine old-schema migration, financial rollback, exact-term checks and races.
- Final browser: npm.cmd --prefix frontend run test:e2e -- --workers=1:
  38 passed (6.2 minutes) using Edge. An earlier host/browser run had a login
  wait and Edge launch/pipe timeout; the unchanged full suite passed serially.
- npm.cmd --prefix frontend run typecheck and run build both passed (44 modules).
  No runtime code changed after the final suites.
- Cleanup: both dedicated databases had zero test UUID schemas, the owned
  temporary PostgreSQL cluster was stopped/removed, and ports 55439/8881 released.
  Historical migrations 001-005 and the actual .env hash were unchanged.
- Source was verified in a writable mirror and hash-checked into the actual
  repository; generated builds, dependencies and secrets were not copied.
  Git diff --check and git fsck --no-dangling passed before the final checkpoint.
- Concurrent backend/browser suites use separate dedicated test databases.
  Sharing one database while asserting global schema sets produced a teardown
  timing failure; cleanup assertions were preserved, not weakened.
- No runtime dependency changes. No development DB migration/reset, .env change,
  Docker volume operation, push or deployment is performed by this assignment.
  The owner applies additive setup and rebuilds locally using the demo guide.

Documentation index: [PRD](PRD.md), [DESIGN](DESIGN.md),
[TEST_PLAN](TEST_PLAN.md), [CODE_REVIEW_MAP](CODE_REVIEW_MAP.md),
[DEMO_WALKTHROUGH](DEMO_WALKTHROUGH.md).

## Local delivery commits

| Scope | Checkpoint |
| --- | --- |
| Slice 1 baseline | b21b7c5 |
| Slice 2 baseline / integrated navigation and draft fixes | 19fe6bd, c218b79 / 01ed64c |
| Slice 3 discussion / waiver-lifecycle / proposals | da9d7ce, 43c0c44 / 17665ee / 01ed64c |
| Slice 4 dates, extensions and durable reminders | 01ed64c |
| Slice 5 exit, history, invitation identity and export | 01ed64c |

The integrated source checkpoint is 01ed64c4501508b30a3d3a33ac021f12c799496b
on codex/complete-mvp. A following documentation-only checkpoint records this
identifier and verification history. These are local commits; no push or
deployment was performed.


## Integrated UX update, 2026-12-19

This is an interaction improvement across the delivered slices, not a new stage.
- Slice 2: compact ExpenseOverview and explicit Share detail navigation; member
  allocations and remaining balances share one summary instead of repeated lists.
- Slice 3: ResolutionWorkspace combines claim, progress, role-specific next actions,
  recipient waiver, explicit redistribution preparation/publication and discussion.
  A Dispute automatically presents its context, never an automatic vote or debt.
- Slices 1/4/5: report/receipt/rejection, dates/extensions, reminders, historical
  settlement, private records, rejoin and export retain their APIs and semantics.
- Reused React/TypeScript, History API and existing Session/SQL backend; no new
  library, infrastructure, migration or endpoint. New files: ledgerNavigation.ts,
  ExpenseOverview.tsx, ResolutionWorkspace.tsx. Changed Ledger/ShareView,
  ProposalsPanel, ActionForm preview and PaymentReturn's detail destination.
- Tradeoff: query-addressed pages fit the existing server routes and avoid a router
  migration. Context is derived from existing immutable records rather than a new
  database draft table. Group forms remain mounted/hidden across local navigation;
  resource-scoped sessionStorage retains existing financial-operation drafts.
  ExpenseForm also persists the actor/group draft through reload; its pending-save
  guard remains to prevent a late acknowledgement wiping a newer draft.
- Publish requires chosen path, exact amount preview, affected-member review and
  explicit confirmation. Server-side permissions, balance checks, locks, audit,
  idempotency and atomic execution are unchanged.
- Limits: no guessed redistribution, automatic vote/consent, concurrent Proposal
  policy change or disputed-balance recalculation. Existing one-active Proposal,
  legacy privacy and post-exit write restrictions remain.
- Tests: resolution-workspace.spec.ts covers debtor-led publication with recipient
  NO, separate consent, linked waiver/settlement discussion, compact pages, URL
  recovery/drafts, mobile and private/cross-group deep links. Existing browser
  tests use explicit navigation while retaining financial/security assertions.
- Final verification: full backend pytest (185 passed in 249.02s), full Edge
  Playwright suite (42 passed in 6.0m, one worker), TypeScript typecheck and
  production build (47 modules) passed. Commands: python -m pytest -q --tb=short
  -p no:cacheprovider; npm.cmd --prefix frontend run test:e2e -- --workers=1;
  npm.cmd --prefix frontend run typecheck; npm.cmd --prefix frontend run build.
- Earlier runs identified hidden-history navigation assertions and the need for
  a fresh detail read on entry. A fixture Session GET connection reset and a
  later long host/database interruption were followed by a complete passing
  rerun. Only the synthetic fixture's idempotent Session GET has one bounded
  network retry; production/financial requests and test timeouts were unchanged.
- Both isolated test databases had zero leftover UUID schemas. The owned native
  temporary PostgreSQL cluster was stopped/removed and test ports released.
  No actual development DB, .env, Docker volume or generated production asset
  was modified. Backend, migrations, dependencies and configuration hashes match
  the baseline. Source was tested in a writable mirror and hash-checked back.
- Base commit: 6b4e5b5 on codex/complete-mvp. This UX update remains uncommitted
  for owner review. No commit, push, deployment or development-server restart
  was performed. Git diff --check and integrity checks passed.

## Complete product experience (2026-12-19, uncommitted)

The owner authorized all five Auditor checkpoints as one integrated UX milestone.
Baseline: `codex/complete-mvp`, `4a93d27519284ed8dbfb2fff96cda26376e228b4`.
Shared shell/routes/styles, invitation-first Home, ledger-first Groups, dedicated
composer, role-first Expense/Share/Resolution, exact-action Inbox and scoped
History reuse the existing five-slice capabilities. New `presentation.py` is a
bounded authorized read projection; it does not change command schemas, financial
migrations, balance SQL, locks or access policy. Current foreground polling and
exact unknown-result draft recovery remain. No new dependency is introduced.

See [PRODUCT_EXPERIENCE_DELIVERY](PRODUCT_EXPERIENCE_DELIVERY.md) for capability
coverage, matched evidence, the UI walkthrough and actual verification results.
The prior same-page group form is superseded. AUD-001/002/003 have explicit
browser regressions; developer verification is distinct from independent audit.
No commit/push/deployment, live payment, development data, `.env` or Docker volume
change belongs to this milestone. Screen-reader/real-user checks remain separate.

Developer verification completed 2026-12-20: frontend typecheck/build passed;
full backend 189 passed (4 Pydantic metadata warnings); routine browser suite
48 passed, with one opt-in evidence case skipped and captured separately.
The complete UI journey and all three AUD cases passed. Automated schemas are
isolated from existing data. The host-suspended overnight run is excluded.

The real checkout production build passed after source promotion. The explicit
screenshot case passed and produced 32 matched before/after PNGs. Both temporary
test databases had zero leftover automated schemas. No Git commit or push was made.
