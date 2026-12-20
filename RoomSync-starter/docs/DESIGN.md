# RoomSync — Design through delivered Slice 3 features

Approved scope recorded in the owner’s Design Review. The PRD remains the product baseline.

The owner subsequently authorized the complete local five-slice MVP. Current
integrated sections below supersede earlier future-work statements about
proposals, reminders and exit. Operational assumptions are explicitly recorded
in PRD and ENGINEERING_PROGRESS; no additional framework or service is introduced.

The Slice 1 sections preserve the original baseline; the Slice 2B section below
supersedes its full-balance-only report restriction for all unsettled shares.
The recipient waiver section supersedes the receipt-only balance formula with
separate cash and waiver aggregates. The dispute lifecycle section supersedes
the original lifetime-one-thread and always-Open restrictions. Earlier A/B labels
describe historical baselines within the five-product-slice roadmap.
Later slice sections describe the current additions. For a workflow-oriented
guide to actual identifiers and call chains, see [CODE_REVIEW_MAP](CODE_REVIEW_MAP.md).

## Slice 1 workflow and storage

Two seeded users share a USD expense equally. The original payer creates it and
covers the extra cent if the total is odd. The other member owes floor(total / 2).
A one-cent expense is recorded as settled with no Payable Share. A zero or
negative expense is invalid. Amounts in the API and PostgreSQL are integer cents.

- **Expense** records the submitted total, description, original payer, and other
  participant. Both participants can read its history even when no share exists.
- **PayableShare** records a settlement obligation from debtor to recipient. It
  covers only an amount owed to another member. Future slices can model
  **Expense Allocation**, each participant’s portion of the original consumption,
  separately from **Settlement Obligation**, the amount owed between members.
- **Payment** records the debtor’s external payment report. A separate immutable
  decision records either receipt confirmation with an amount or rejection with
  a reason. A share can reference multiple reports over its lifetime. The schema
  permits multiple confirmed payments on a share for future partial payments.
- **AuditEvent** records actor, resource, action, timestamp, and relevant facts.
  The financial records and audit events are append-only in Slice 1.

| Record | State and transitions |
| --- | --- |
| Expense | OPEN while any valid Payable Share has a positive balance. SETTLED when none does, including a one-cent expense with no obligation. |
| PayableShare | UNPAID on creation, PAYMENT_REPORTED while a report is pending, UNPAID again after rejection, SETTLED after full confirmation. |
| Payment | REPORTED, then CONFIRMED or REJECTED by the designated recipient. Both outcomes are final for that report. |

Outstanding balance equals the share amount minus confirmed receipts. Link
visits, return navigation, reports, and rejections leave the balance as it was.
Rejection retains the original report and permits a new full-amount report.
Slice 1 accepts a report only for the entire positive outstanding balance and
permits at most one pending report per share. Confirmations must match the
reported amount and current full outstanding balance.

## API and access

The React and TypeScript page uses the same origin as the FastAPI JSON API.
PostgreSQL stores financial records, idempotency responses, and server-side
sessions. Passwords for demo users come from local configuration. Sessions use
opaque tokens in HttpOnly cookies. Mutating requests require the configured
canonical browser Origin. HTTPS deployments use Secure cookies. Setup requires
distinct demo passwords and rejects the example values. It detects existing
account mismatches without overwriting passwords. Login also rejects the
example values for any legacy seeded account.

| Route | Access and operation |
| --- | --- |
| POST /api/session | Log in as a seeded user. |
| GET /api/session | Get the signed-in viewer. |
| DELETE /api/session | End the viewer's session. |
| GET /api/expenses | List the viewer's expenses. |
| POST /api/expenses | Create an equal split with the other seeded member. The viewer is the original payer. |
| GET /api/expenses/{id} | Read expense, share, payment history, and audit events as a participant. |
| POST /api/shares/{id}/payments | Report the full amount as the debtor. |
| POST /api/payments/{id}/confirm | Confirm receipt as the specified recipient. |
| POST /api/payments/{id}/reject | Reject a pending report as the specified recipient, with a nonblank reason. |

Authorization comes from the session and stored resource relationships. Private
resources return 404 to outsiders. A participant attempting the other role's
action receives 403. Invalid amounts receive 422 and state conflicts receive 409.
Update, delete, reversal, and cancellation operations are rejected by the API.

Every financial POST requires an Idempotency-Key. An actor's key identifies the
method's route, resource ID, and validated body. Identical retries return the
original status and body; reusing a key for a different operation returns 409.
Authorization is checked before replay. A share row lock serializes reports and
decisions, and a database unique constraint allows only one decision per report.
Financial facts, audit events, and the idempotency result commit together.
The expense form stores the unresolved request key in tab session storage,
scoped to the actor and a digest of the submitted body. Re-entering the same
values after a reload can safely recover a lost response. The key is cleared
after the page reflects a successful result, so identical later expenses can
be submitted as separate operations.

## Level 2 payment link

Each recipient has an optional configured external link. The application returns
it only to the debtor for an unpaid share without a pending report. Rejection
restores the link. The browser navigates directly to the configured URL.
The runtime allowlist currently accepts only the reserved mock host
`pay.example.test` and `/u/<handle>` over HTTPS. A live provider and its exact URL
rules require owner approval and an explicit allowlist entry. The supported URL
shape has no credentials, port, query, or fragment. RoomSync performs no network
request to the provider, stores no payment credentials, and has no payment
callback. A recipient manually attests to the amount received outside RoomSync.

## Local database and browser tests

Compose and the application share `ROOMSYNC_DB_PORT` and `ROOMSYNC_DB_PASSWORD`.
A complete `ROOMSYNC_DATABASE_URL` remains available for explicit overrides.
Tests require a separate database with a `_test` suffix. The browser test runner
owns the lifecycle of its random schema and supplies the server with the
isolated connection. Playwright passes its configured loopback port to the server.

## Slice 2 first delivery

`groups` records the creator. `group_memberships` records one invitation or
active membership per group and account. Group creation adds the creator as an
active member in the same transaction. The creator invites existing accounts by
username. Only the invited account can activate its membership.

A new group expense has a group ID and a recorded remainder policy. It writes one
immutable `expense_allocations` row per participant, including the payer and
any zero-cent allocations. The server requires at least two distinct active
members and includes the authenticated payer. A strictly positive non-payer
allocation creates a Payable Share owed to the payer. The API returns the saved
allocations, shares, and derived balances. The client previews the same integer
division and remainder ordering before submitting. Only a nonzero remainder
shows policy controls. The default assigns the remainder to the payer.
Even distribution applies one cent to the payer and then to members in
ascending ID order until the remainder is exhausted.

Migration 002 backfills two allocation rows per Slice 1 expense from its
original recorded amount and Payable Share. Existing expenses have a null
group ID. Their identities, amounts, shares, reports, decisions, audit events
and idempotency records stay intact. The legacy list is scoped to the original
two participants. The existing payment routes handle legacy pending reports.

| Route | Slice 2 contract |
| --- | --- |
| GET /api/session | Resolve the signed-in viewer independently of any group. |
| GET/POST /api/groups | List the viewer's active groups and pending invitations, or create a group. |
| GET /api/groups/{id} | Read the group and its active member roster as an active member. |
| POST /api/groups/{id}/invitations | Invite an existing account by username as the creator. |
| POST /api/groups/{id}/join | Accept the invitation as its intended account. |
| GET/POST /api/groups/{id}/expenses | Read the group ledger or post an expense with participant IDs and a remainder policy. |
| GET /api/expenses | Show the viewer's legacy two-person expenses. |
| GET /api/expenses/{id} | Include allocations and the existing shares, reports, rejection reasons and activity for authorized viewers. |

Active group membership grants read access to the entire group ledger,
including previous group expenses and rejection reasons. Acceptance grants no
access to private two-person expenses. Pending invitees see their invitations.
The debtor can report only on their own obligation. The recipient can confirm or
reject only reports on shares payable to them. The group creator has the same
payment permissions as every other member. The rejection form says that group
members can read the reason. Share-level row locks and idempotency rules still
apply. Expense remains OPEN while any share has an outstanding balance.

## Page navigation (current product experience)

The current route contract is in [Product experience delivery](PRODUCT_EXPERIENCE_DELIVERY.md).
The earlier combined group form/ledger and same-page scrolling composition is
superseded. Home (`/`) prioritizes invitations and authorized personal tasks.
Groups (`/groups`) is the directory; `/groups?view=new` creates a household.
`/groups/<id>` starts with Expenses; `?view=people` contains membership/invitation
settings and exit; `?view=new` is the dedicated expense composer.

The URL is authoritative for the selected Expense, Share and Resolution. Typed
`routes.tsx::readRoute/routeAddress` handles existing bookmarks, strict resource
IDs and parent coordinates. Same-origin Link uses pushState/popstate; modified
clicks remain native. Fresh scoped reads on entry reject mismatched parents and
ignore obsolete responses. Back restores a useful row/action focus. Former direct
parties enter through filtered History; an active member following an old History
bookmark is sent to the authorized current group context without changing IDs.

Forms unmount across views; actor/group or actor/resource scoped sessionStorage
preserves unsubmitted fields and uncertain request payloads/keys. Foreground
12-second refresh, visibility/focus refresh and payment-return drafts remain.
Refresh does not replace an editable draft. New financial writes continue to use
existing server authorization, coordination and transaction-bound idempotency.

## Slice 2B

The existing financial tables and share balance view support multiple receipts.
No historical rewrite or schema migration is needed. Report creation accepts
positive integer cents up to the current outstanding balance while holding the
share lock, and rejects a second pending report. Confirmation must equal the
report and must fit the current balance. Decisions, audit events and idempotency
results commit together using the existing routes.

Share responses add confirmed and pending totals. Settlement progress is
UNPAID, PARTIALLY_SETTLED or SETTLED. The existing PAYMENT_REPORTED status keeps
its pending meaning; the UI also shows partial progress when appropriate.
Only the debtor has a payment entry form and mock payment link. History shows
each report's amount, time, receipt amount or rejection reason.

Tab session storage scopes payment drafts to the account, expense and share.
It retains an operation key during an uncertain response, including reloads.
An unresolved submission is retried with that key before starting another
payment. Once the response is known to have succeeded, clear the operation so
a later intentional payment of the same amount gets a different key.

Opening a mock link records an immutable snapshot for that jump. A foreground
return reads the original expense before displaying a modal. Mark the jump as
prompted before showing it. The modal identifies the original expense and
recipient, preserves the selected amount, and offers Report or Later.
Pending, settled, unauthorized or excessive-amount drafts cannot create a new
report from the modal. A failed read leaves the jump available for retry.
The original ledger is addressed by /groups/<id>?expense=<id>, or by
/history?expense=<id> for private two-person expenses. The ledger validates the
expense's scope before display. No provider callback or link return attests
that money moved. Rejections explain that already-sent money need not be sent
again.

## Slice 3A: share disputes and responses

This section records the original discussion baseline. The current lifecycle
section below supersedes its lifetime uniqueness, always-Open status and absent
closure API; its financial aggregation and access rules continue to apply.

Migration 003 adds `disputes` and `dispute_responses`, preserving all earlier
financial facts and views. A unique share ID allows one thread per Payable Share.
The immutable opening records author, positive claimed cents, reason, timestamp
and the current outstanding balance under the Share lock. Responses are
immutable additions with an author and timestamp. Thread status is always OPEN
in 3A; no closure or disputed-coverage calculation is implemented.

The debtor opens a thread. Only that debtor and the designated recipient may
respond, including after financial settlement. Every write first checks Session,
Origin and expense visibility/role, then replays an existing idempotency result.
Only a new operation checks business state. A new opening uses
`ledger.locked_balance`, rejects a settled share or duplicate thread, and checks
the amount against the latest balance. A pending payment report does not stop
creation or reduce this balance. The statement, audit event and idempotency
response commit together. Unsupported edits, deletion and closure have no API.

| Route | Operation |
| --- | --- |
| POST /api/shares/{id}/disputes | Open as the debtor with amount_minor and reason. |
| POST /api/disputes/{id}/responses | Append a body as the debtor or recipient. |
| GET /api/expenses/{id} | Include each share's thread and ordered responses. |

Both POSTs require Idempotency-Key. Same-key retries return the original result;
conflicting reuse is 409. A different key cannot open a second thread. Each
intentional response gets a new key even if its text matches an earlier response.
Statement drafts and uncertain keys are scoped to the account and resource in
tab session storage. Confirmed success clears the draft before the next read;
uncertain results retain the exact operation for retry after reload. Background
refresh retains unsent statement text and amount.

All existing expense viewers can read the full thread and its related Activity.
The form warns that active group members can see the full text. Legacy two-person
expenses retain their original two-person visibility. Responses use separate
role checks; a group creator or an uninvolved observer cannot respond for others.
Text is rendered as plain text. Reason and response limits are 1-2000 trimmed
characters, with NUL rejected.

### Query walkthrough: separate financial aggregation from discussion

1. `http.get_expense` opens the existing REPEATABLE READ READ ONLY transaction.
2. `ledger.expense_detail` checks `expense_viewers`, reads `share_balances`, and
   derives confirmed totals and financial status exactly as before.
3. `disputes.attach_threads` batch-reads disputes for the authorized Share IDs,
   then responses for the resulting Dispute IDs. It uses `shares_by_id` and
   `threads_by_id` to attach data without changing financial fields. This is at
   most two extra queries regardless of the number of shares or responses.
4. `ShareDetail` and `DisputePanel` display the financial totals and opening claim
   separately. No discussion row participates in a payment SUM.

For one confirmed receipt of 1000 cents and two responses, a direct join of
payments -> payment_decisions -> disputes -> dispute_responses produces two
rows containing that same receipt. Summing after that join yields 2000 cents,
incorrectly showing only 1000 of an original 3000 cents remaining. The existing
balance view correctly returns 1000 confirmed and 2000 remaining; the separate
batch read attaches both responses without multiplying that receipt.
SUM(DISTINCT amount) is not a fix: two independent 1000-cent receipts must both
count. The API regression `test_two_responses_do_not_multiply_receipts_and_claim_never_changes`
and the browser walkthrough cover the correct result.

A $5 dispute submitted concurrently with an $18 confirmation against a $20
balance follows lock order. Opening first saves a $20 snapshot and a $5 claim;
the receipt then leaves $2. Receipt first leaves $2 and the new $5 claim is
rejected. Neither result overwrites an original claim. Financial settlement
does not close an existing thread.

Browser regression also covers a four-member expense paid by Sam: Alex owes
$25, claims $5, and Sam confirms $18 then $7. After the last receipt and a full
reload in both sessions, Alex's share is Settled while the expense stays Open
with Casey and Jordan each owing $25. The original thread and all responses
remain visible, and both parties can append responses. The test selects this
expense from another same-named expense first, guarding against stale URLs
making a different record appear after reload.

Later proposals and votes can reference the stable Dispute ID. Any authorized
adjustment needs a separate, audited financial record and future balance-view
design. Individual dissent must remain separate from a group decision. Reminder
pause granularity and consent remain Slice 4 work.

## Slice 3: financial adjustment foundation and recipient waiver

This financial foundation adds only waiver, not dispute closure, historical successor
threads, proposal/voting tables, reminders, refund or reversal. The three later
product boundaries approved on 2026-12-14 remain in PRD for their own deliveries.
Explicit closure and historical successor threads are implemented separately in
the lifecycle section below; they do not alter this financial foundation.

Migration `004_recipient_waivers.sql` appends:

- `financial_adjustments`: immutable ID, Expense, kind `WAIVER`, authorized
  recipient, reason and timestamp.
- `share_adjustments`: immutable per-share negative `delta_minor` lines. The
  composite primary key is `(adjustment_id, share_id)`. Composite foreign keys
  require the line's Expense to match both parent adjustment and original Share.
- Append-only triggers reject UPDATE/DELETE/TRUNCATE. Original allocations,
  Share principal, reports, decisions, disputes and audits are never rewritten.

The command inserts one WAIVER parent and one line. The structure keeps an
operation/line distinction without prematurely enabling redistribution: both
the kind and negative-delta checks accept only this delivery's waiver behavior.
A later additive migration can extend these constraints without rewriting facts.

### Financial reads and state

`share_balances` preserves its original columns and appends `confirmed_minor`
and `waived_minor`. It first aggregates receipts by Share and adjustment lines
by Share independently, then joins the aggregates:

`remaining = original share - confirmed cash - waiver`.

`ledger.expense_detail` reads confirmed cash directly from the View, never by
subtracting remaining from original. `adjustments.attach_history` adds one
batch read of authorized waiver history; `disputes.attach_threads` still uses
its independent discussion batches. A raw join of these histories would multiply
receipts. No SUM(DISTINCT amount) workaround is used.

Zero remaining still means Settled. Positive remaining after cash or waiver
reduction is Partially settled; this describes financial settlement progress,
not verified cash. Pending reports remain separately visible. Financial
settlement and any waiver leave the original dispute OPEN and writable under
the existing roles until explicitly closed. Waiver never triggers lifecycle
changes. The later lifecycle section replaces the lifetime-one-thread constraint.

### Command, authorization and transaction

`POST /api/shares/{id}/waivers` requires Session, canonical Origin and
Idempotency-Key. JSON is `{ "amount_minor": 500, "reason": "Recipient waiver" }`.
Amount uses the existing strict positive integer-cent limit; reason is trimmed,
1-500 characters and rejects NUL/extra fields.

`http.waive_share` -> `adjustments.authorize_waiver` -> `http.idempotent` ->
`adjustments.waive` -> `ledger.locked_balance` -> parent/line inserts ->
`ledger.audit(SHARE_WAIVED)` -> saved response -> `db.connect` commit.

Expense access and recipient identity are checked before replay. A new operation
locks the same Share row as payment reports/decisions, then reads latest balance.
A settled share is 409; an excessive amount is 422. Identical retry returns the
original 201 result even after settlement; changed key reuse is 409. Group creator,
debtor and observer privileges never substitute for recipient authority.

Response contains adjustment ID, kind, Share ID, waived amount and the operation's
remaining balance. UI reads the latest detail afterward; it does not optimistically
subtract the result. Adjustment, line, audit and idempotency result commit or roll
back together. No group-wide coordinator or proposal lifecycle is added before
there are multishare proposals to coordinate.

An existing pending report is not automatically edited or rejected by a waiver.
If its amount exceeds the reduced balance, existing confirmation rules reject it;
recipient can explicitly Reject with a reason. Already transferred money must not
be sent again. Refund/reversal is not inferred from this condition.

### Frontend and recovery

`WaiverForm` is available only to the recipient; amount starts blank, reason is
required, and the button explicitly previews the waived amount/new balance and
unchanged cash. Warn that waiver is not receipt or closure, cannot be reversed in
this version, and its reason follows group/legacy visibility. All authorized
viewers see waiver amount, author, reason, time and history.

`waiverDraft` scopes tab storage to actor/Share. An uncertain POST retains its
exact amount, reason and key through reload, including a zero balance after the
saved operation. The retry form remains accessible until recovery. Known success
clears the draft and a later intentional action uses a fresh key. If only the
post-success detail read fails, show that the waiver was recorded and ask for a
refresh; never offer an automatic repeat as a new concession. Existing selection,
draft preservation, focus/12-second refresh and Slice 2B payment return remain.

### Walkthrough and local migration boundary

Sam pays $100 / four, Alex originally owes $25 and has $18 confirmed. A $5
dispute at $7 remaining stays OPEN after Sam waives $5. The View returns cash
1800, waiver 500, remaining 200; Casey/Jordan each remain 2500 and the Expense
stays OPEN at 5200. No Payment or Decision is created by the waiver.

Development data is not migrated by the agent during this delivery. The owner
stops the web process, rebuilds the frontend and runs the existing setup command
with existing configuration to apply the additive migration before restarting.
Migration tests use isolated schemas of a dedicated temporary database.

## Slice 3: dispute lifecycle and historical threads

### Storage and migration

Migration `005_dispute_lifecycle.sql` leaves migrations 001-004 intact. It drops
only the lifetime `disputes.share_id` uniqueness constraint, adds nullable
`previous_dispute_id`, and uses a composite FK to keep predecessors on the same
Share. Existing IDs, claims, replies, allocations, payments, adjustments and
audit history are preserved. Old threads remain Open, without invented events.

`dispute_lifecycle_events` appends one terminal event per thread: `RESOLVED` or
`WITHDRAWN`, debtor actor, timestamp and recorded outcome. UPDATE/DELETE/TRUNCATE
are blocked. Authoritative status is the event kind, or OPEN when no event exists;
the original opening is never updated. Closed threads cannot reopen.

`open_disputes` is a constraint index with a Share primary key and unique thread
ID. Database history triggers add an index entry on opening and remove it on
closure; direct index mutation is blocked. This enforces at most one Open thread
without treating a mutable coordination row as historical truth. A new opening
links the most recent closed predecessor and must fit a positive latest balance.

### API, authorization and transactions

| Route | Request / behavior |
| --- | --- |
| POST /api/disputes/{id}/resolve | `{ "outcome_revision": "<64 lowercase hex characters>" }`; debtor accepts the current recorded outcome, even at a positive balance. |
| POST /api/disputes/{id}/withdraw | `{}`; debtor withdraws an Open thread without changing any financial amount. |
| GET /api/expenses/{id} | Each Share includes ordered `disputes`, `active_dispute_id`, `active_dispute_revision`; old `dispute` is a compatibility alias to the latest thread. |

Both writes require Session, canonical Origin and Idempotency-Key. Expense access
and debtor identity are checked before replay. Only a new operation checks Open
state after obtaining the same Share row lock used by payments/waivers. Responses
now obtain that lock and require Open too. Other group members can read; recipient
can respond to Open threads but cannot close them. Private legacy access stays
restricted to the original two participants. Financial settlement alone does not
close a thread or disable its authorized responses.

`http.resolve_dispute/withdraw_dispute` -> `disputes.authorize_closure` ->
`http.idempotent` -> `disputes.close_dispute` -> `ledger.locked_balance` ->
Open/revision checks -> terminal event/index trigger -> `ledger.audit` -> saved
idempotency result -> `db.connect` commit. Failure rolls everything back. Lifecycle
does not insert payments, adjustments or financial decisions.

Resolve compares a revision of the displayed outcome with the locked latest
outcome: original obligation, cash, waiver, remaining, latest response/waiver IDs
and ordered payment IDs/statuses. A changed outcome returns 409 for fresh review.
The revision lives on Share, separate from immutable original claim fields.
Withdraw records the latest outcome but does not require accepting its terms.
Exact-key retries replay success after closure; a fresh close/reply is rejected.

Reply first versus Resolve with an older revision: reply succeeds, Resolve
conflicts. Resolve first: new reply conflicts. Withdraw may follow a committed
reply and captures it, or precede it and reject the later reply. Concurrent new
openings use both the Share lock and the database Open-index uniqueness guard.

### Read assembly and UI recovery

`http.get_expense` retains REPEATABLE READ READ ONLY. `ledger.expense_detail`
calculates financial values from `share_balances`; `adjustments.attach_history`
batch-reads waivers. `disputes.attach_threads` then makes two batch reads: all
threads with their optional one-to-one terminal events, then all responses. ID
maps assemble history without joining discussion rows into any payment SUM.
The original one-receipt/two-responses example still counts the receipt once,
including when multiple historical threads are now present.

`DisputePanel` shows original claim/reason/replies, current balance, closure
actor/time and the outcome captured at closing. Only debtor sees Resolve/Withdraw;
native confirmation dialogs explain read-only permanence and unchanged balances.
Closed threads have no new response controls. A positive balance without an Open
thread permits another linked claim. Zero balance forbids new claims, while an
existing Open thread stays accessible and writable until explicitly closed.

`disputeLifecycle` stores an uncertain operation's exact key/action/revision in
actor/thread-scoped tab storage before POST. Reload can recover the saved result
even when the thread is already closed; this retry is not a new write on a closed
thread. Known success clears it before reading fresh detail. A subsequent read
failure reports success and requests refresh, never resubmission. Existing
expense URL selection, payment/statement drafts and 12-second refresh remain.

Core example: Sam pays $100 / four; Alex owes $25, cash $18, claim $5. A $3 waiver
leaves $4 and thread Open. Alex explicitly resolves at $4; cash and waiver remain
$18/$3. Alex can open another linked claim up to $4, then withdraw it. All original
claims, replies, waivers and both closing events remain visible. This does not
claim voting or redistribution is implemented.

### Proposal integration

The integrated implementation below cancels associated unexecuted proposals in
the same Resolve/Withdraw transaction, preserving all terms, votes and consents.
The Group lock coordinates with proposal execution and membership exit. Executed
adjustments remain unaffected.

## Deferred

T10's general correction workflow, original-expense amendment/deletion, confirmed
payment reversal, refunds, real payment providers, external notification channels,
cross-expense aggregation and additional split types remain outside the MVP.
The delivered lifecycle/waiver/proposal/date/history operations do not implement
those broader policies.

## Integrated Slice 3: proposals and exact financial adjustments

Migration 006 adds immutable `proposals`, `proposal_terms`,
`proposal_electorate`, `proposal_votes`, `proposal_consents`,
`proposal_acceptances` and `proposal_events`. Protected `active_proposals` is
only a current-state index, keyed by Dispute. Original financial records are
not rewritten. Terms contain signed nonzero cents, publication balances and
existing Share IDs within the same Expense/Recipient; they sum to zero.

`proposals.publish` validates party, active membership, Open thread, current
balances and one-active constraint. It freezes electorate and floor(N/2)+1.
Only latest votes count; approval is immediate at threshold, failure at
yes + not-yet-voted < required. Final vote results lock. No expiry exists.
`vote`, `consent` and `accept` append distinct facts. Explicit YES may also
consent only to a disclosed exact increase. Refusal ends the original proposal.
Only the original dispute debtor records author acceptance. There is no extra
recipient veto, and execution itself does not close the dispute.

Every command calls `evaluate`. Once all prerequisites exist, it locks affected
Shares in ID order and validates exact changes against latest balances. It
appends one `REDISTRIBUTION` parent/lines and EXECUTED event immediately. Invalid
latest balances cancel the proposal; no resizing or partial execution. Unique
proposal adjustment and terminal-event constraints prevent duplicate execution.
Deferred database checks enforce balanced lines, same recipient and exact
immutable terms. Waivers still require one negative line.

`share_balances` independently aggregates cash and adjustment histories:
remaining = original + net redistribution - confirmed cash - waiver. Waiver
history filters WAIVER; redistribution history is separate. Neither history joins
raw discussions or votes into SUM. The executor stored as `authorized_by` on a
redistribution is the actor of the final prerequisite command; authority derives
from all recorded approvals/consents, not unilateral authority of that actor.

### Coordination and replay

`coordination.lock_group` precedes Share locks in group writes. Locks use
FOR NO KEY UPDATE: they serialize competing writers while permitting FK key
references to immutable identities. Legacy writes use their Share lock. New
operations recheck roles/access after locking; route authorization still occurs
before idempotency replay. Cached success bypasses only new-state validation.
Pydantic JSON-mode serialization includes aware dates in fingerprints and
preserves the previous representation of primitive-only requests.

Waiver supersedes active proposals affecting its Share. Resolve/Withdraw cancel
the thread's unexecuted proposal; eligible-voter exit cancels unexecuted proposals
in the same group transaction. Executed adjustments remain untouched. Resolve
revision now includes redistribution and proposal/decision revisions as well as
cash, waiver and responses, preventing acceptance of unseen outcome changes.

API: POST `/api/disputes/{id}/proposals`, and POST
`/api/proposals/{id}/votes|consents|acceptance|withdraw`. Detail includes full
authorized proposal history. `ProposalsPanel` discloses exact increases/recipient,
vote result, consent and author decision separately. `ActionForm` preserves
account/resource-scoped fields and exact uncertain payload/key across reload,
even after execution. Known success clears recovery state before detail refresh.

## Slice 4: due dates, extensions and private persistent delivery

Migration 007 adds immutable `share_due_events`, `extension_requests`,
`extension_decisions`, `notifications` and `notification_reads`;
protected `pending_extensions` enforces one undecided request per Share.
`share_schedules` uses latest date event or original posting + seven days.
Only recipient sets a date or decides; only debtor requests an extension to a
later future date. Decision/date/audit/idempotency and job rescheduling commit
together. Rejection preserves dates. Neither route changes financial state.

POST `/api/shares/{id}/due-date|extensions`,
`/api/extensions/{id}/decision`, `/api/reminder-preferences`,
`/api/notifications/{id}/read`; GET `/api/notifications`. All commands use existing
Session, Origin, strict payload, role and idempotency checks. Notifications/read
receipts are private and are unrelated to cash receipt confirmation.

`reminder_jobs` stores action identity, target, next run and active projection.
`ensure_jobs` reconciles persistent collection jobs with positive balances,
membership and preferences; proposal electorate/terms encode durable pending
actions. Completed proposal actions disable their jobs. Immutable delivery
records carry a unique job/scheduled-slot pair. `run_due` discovers candidates;
each `deliver_one` uses its own Group/Share -> job lock transaction and rechecks
current eligibility and rolling 24-hour delivery history. Multiple workers/retries
cannot duplicate a notification or deliver stale terms after extension/exit.

Collection pauses for the whole Share during Open dispute, pending report or
extension, and while debtor is absent. Zero balance and opt-out deactivate
collection jobs; a later eligible balance/rejoin can reactivate them. Voting,
consent and author acceptance reminders are separate, each at most once per
24 hours. Dates, preferences and notifications never modify money.

The FastAPI lifespan runs a standard-library asyncio task, offloading psycopg2
work to a thread every 30 seconds; shutdown stops it before resource teardown.
Settings.from_env enables it by default. Explicit test settings disable it except
the browser server, which runs the same worker every second to verify delivery.
`python -m roomsync.reminders --once` is a local one-pass alternative; without
--once it watches. No external provider, queue or always-on service is needed.
The app/CLI must run for delivery; persistent jobs survive restarts and coalesce
missed intervals into one eligible delivery. Inbox GETs only read state.

## Slice 5: immediate exit, scoped history, rejoin and JSON

Migration 008 adds immutable `membership_events` and a `left` membership
projection. Existing active memberships are preserved without invented past
events. `groups.exit_group` locks the group, cancels relevant unexecuted proposals,
records EXITED, changes current status and privately notifies remaining active
members in one transaction. Unpaid/pending/disputed money never blocks exit.
POST `/api/groups/{id}/exit` has safe replay after departure; fresh repeat is a
state conflict. No financial fact is reassigned, cancelled or deleted.

`expense_viewers` UNIONs active group visibility, original private legacy
participants and direct allocations on pre-exit group expenses. UNION deduplicates
rejoined participants. Former observers lose unrelated old records; future
expenses cannot include absent members. Group roster/page requires active
membership, while `/history?expense=<id>` restores authorized old group records.
GET `/api/expenses` lists legacy plus directly involved absent-member history;
group list endpoints remain active-member-only. Detail, audit, proposals and
exports use the same resource view.

Original historical financial parties keep report/confirm/reject/waiver and
extension rights and can respond to/close existing Open threads. New group
expenses, disputes, proposals and votes require active membership. Rejoining
needs a new invitation and acceptance; direct join after leaving is denied.
An active creator controls invitations; active members may re-invite the departed
original creator only. No successor is assigned. No-active-member recovery is
deferred. Rejoin restores established active-member visibility, not copied facts.

Group listings include the current `invitation_id`, sourced from immutable
INVITED events. The UI submits it to `/api/groups/{id}/join`; rejoin requires the
current ID under the Group lock, so replaying an older acceptance cannot rejoin
after exit/re-invitation. Existing first-time joins may omit it for compatibility,
including pre-upgrade pending invitations; active-member retries append nothing.

GET `/api/expenses/{id}/export` and `/api/history/export` return versioned JSON
under a read-only repeatable snapshot. Include authorized financial, discussion,
proposal and date history; omit payment URLs, Session/credential and retry data.
No account deletion or export of unrelated group records exists. UI history,
notification links and API access checks share this scope.

See [DEMO_WALKTHROUGH](DEMO_WALKTHROUGH.md) for one integrated owner acceptance
path and [ENGINEERING_PROGRESS](ENGINEERING_PROGRESS.md) for slice-indexed changes.

Payment-return recovery keeps the original group/Expense/Share identity and retry
key, then uses the latest authorized Expense detail to choose the destination.
An active viewer returns to /groups/<id>?expense=<id>; a departed direct party
returns to /history?expense=<id>. Navigation never changes report permissions or
creates a report without explicit confirmation.


## Integrated UX: expense overview, share detail and Resolution Workspace

The owner's 2026-12-19 authorization reorganizes interaction within the existing
five slices. There is no new product stage, schema, command endpoint, financial state,
permission, reminder policy or dependency.

Navigation reuses the existing group/history HTML entry points:
- /groups/10?expense=50 is the compact expense overview: payer, total, total
  outstanding, original member allocations/remaining summaries and important actions.
- /groups/10?expense=50&share=70 is a single Share detail: payment reports and
  receipt decisions, waiver history, dates/extensions and a resolution entry.
- /groups/10?expense=50&share=70&view=resolution opens the linked workspace.
  Equivalent /history addresses preserve private legacy/former-member scope.

ledgerNavigation uses pushState/popstate for these pages and replaceState only
for canonical selection or the same address. No routing library is added. Missing
or malformed Share IDs never select another Share; Expense API access and the
Share's membership in that returned Expense are both required. Late reads of a
previously selected Expense do not overwrite the current URL's resource. Entering a detail/workspace also reads current data. The
existing focus/12-second polling remains. A dedicated composer replaces the
hidden group form; its actor/group draft survives a navigation round-trip.
The actor/group-scoped ExpenseForm draft also survives tab refresh.
Existing actor/resource-scoped sessionStorage keeps payment, statement, waiver,
closure and command drafts, original payloads and uncertain-operation keys.

ResolutionWorkspace is derived from the existing Share/disputes/proposals; no
server-side draft or financial fact is inserted merely by opening it. Opening a
Dispute enters this workspace automatically; it does not publish a Proposal,
choose redistribution, vote, consent, waive or change balances. The context shows
the original claim separately from current balance, next actions and two paths:
1. Recipient waiver: only the existing recipient authorizes a positive waiver.
   It stays Share-scoped, not retroactively attributed to one historical thread.
2. Group redistribution: the debtor or recipient explicitly chooses preparation,
   enters exact signed changes and reason, reviews a live recipient/member/amount
   preview, checks an acknowledgement and confirms publication. Draft terms start
   at zero; no allocation is guessed. Existing server validation remains final.

Published Proposals and all required voting/consent/acceptance controls live in
this same workspace, filtered to its Share's disputes. An approved group vote is
shown separately from pending personal consent and author acceptance. No extra
recipient veto is introduced. Discussion is supporting material and may be expanded independently; closing
controls remain visible outside it. Payment/date records start collapsed in the
workspace and remain available on Share detail. Historical
threads/proposals, original claims, responses and terminal decisions remain
accessible. Settlement does not hide an Open thread or stop authorized responses.
Full Expense Activity is in the secondary Expense records & export disclosure;
it never precedes the overview or next Share action.

Relevant components: ExpenseOverview, ResolutionWorkspace, ProposalsPanel,
ActionForm.preview, Ledger and ShareDetail. Existing API authorization, row locks,
transaction-bound idempotency and immutable financial histories are unchanged.

## Complete product experience implementation (2026-12-19)

This owner-approved presentation milestone completes all five checkpoints in
[the implementation brief](PRODUCT_EXPERIENCE_IMPLEMENTATION.md). It does not
introduce another financial slice. Shared AppShell, page/breadcrumb, Button and
ConfirmDialog, StatusBadge, TaskRow, reconciliation and Timeline patterns use
semantic CSS tokens and one system sans family. Existing stack/dependencies,
financial migrations 001-008, command schemas and permission policy are unchanged.

### Read projection and privacy

GET `/api/home` authenticates the Session and reads a repeatable read-only
snapshot. `presentation.home` calls `share_tasks`, `proposal_actions`, existing
`groups.list_groups` and an authorized unread count. Bounded queries use existing
`expense_viewers`, current memberships, authoritative `share_balances`, pending
reports/extensions and active proposals. They return personal action coordinates
and individual amounts, never global monetary netting. Share source rows and
proposal actions are capped at 200 each, with `tasks_truncated` identifying a
partial summary. Task counts describe the shown known actions, not all debts.

GET `/api/notifications` keeps its existing fields; a batch authorized projection
adds expense/group names, actual Share coordinates and a viewer-appropriate
label/href. Collection targets use the persisted reminder job's Share. Proposal
notices use that proposal's dispute Share and exact action. A historical update
without an unambiguous persisted Share identity remains Expense-scoped instead
of guessing. Current extension tasks include the actual pending request ID.
No schema/event backfill or financial write is performed by these projections.

Home and Inbox distinguish current To do from delivered/read Updates. Reading
an update does not complete its action. Exact route targets focus receipt,
extension, vote, consent or author acceptance; terminal targets explain their
current result and retain history. Unauthorized/invalid targets clear the old
record and offer recovery without exposing hidden attributes.

### Reconciliation and review

Expense Overview distinguishes Expense total and originally payable Shares.
Its labeled chart uses cash + waived + remaining; pending reports annotate the
remaining segment. At zero payable it uses a text zero state, without division.
Share Detail shows the existing original + redistribution - cash - waiver =
remaining values, authorized next action and actual event timeline. Only the
original payer gets the payer label; zero-allocation nonpayers have no amount due.

Resolution puts linked active decisions before alternatives/supporting discussion.
The independent checklist shows vote threshold, personal increase consents,
dispute-author acceptance and financial execution; a vote alone changes nothing.
Recipient waiver is unavailable at zero remaining, but an uncertain stored waiver
still recovers its original operation. Proposal review is tied to fields and the
current member/recipient/balance context. Changing either clears acknowledgement
and preserves draft amounts. Once attempted, fields are frozen and retry uses
exact original payload/key even after terms are superseded. The application
confirmation modal explains the consequence and returns focus on cancellation.

See the delivery map for verification, evidence, remaining accessibility checks
and the complete four-account walkthrough. No pilot, live transfer, correction,
refund, external notification or cross-expense aggregation is included.
