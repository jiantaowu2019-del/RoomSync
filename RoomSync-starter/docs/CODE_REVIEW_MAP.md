# RoomSync code review map — integrated five-slice local MVP

Use this as a reading guide to the code, not a new source of product rules.
[PRD](PRD.md) defines approved behavior, [DESIGN](DESIGN.md) describes the
implementation, [TEST_PLAN](TEST_PLAN.md) defines acceptance, and
[README](../README.md) covers local operation. Paths below are relative to the
application directory containing `AGENTS.md`. Search for the named symbol;
function names are more durable than copied line numbers.

Jump to [dictionary](#a-important-data-dictionary), [relationships](#b-object-relationship-map),
[workflows](#c-end-to-end-workflows), [lifecycles](#d-key-lifecycles),
or [lookup index](#e-quick-lookup-index).

All values in this document are one **fictional dataset**, never a dump of local
application data. IDs are illustrative, not instructions to insert fixed IDs.
Credentials, cookies and connection secrets are omitted.

| Example record | Fictional values |
| --- | --- |
| Members | Alex = 1, Sam = 2, Casey = 3, Jordan = 4; usernames `alex`, `sam`, `casey`, `jordan` |
| Group | 10, `Study Flat`, created by Alex; all four have accepted invitations |
| Expense | 50, `Groceries`, Alex paid 12000 USD cents; all four allocated 3000 |
| Shares | 70: Sam -> Alex; 71: Casey -> Alex; 72: Jordan -> Alex; each originally 3000 |
| Receipt | Payment 90: Sam reports 1000 on Share 70; Alex confirms 1000 |
| Dispute | 100: Sam claims 500 on Share 70 while its balance is 2000 |
| Responses | 110 and 111: two explanations by Alex on Dispute 100 |
| Waiver continuation | Adjustment 120: Alex waives 500 on Share 70 after the two responses; cash stays 1000 and remaining becomes 1500 |

## A. Important data dictionary

Python uses `int` and PostgreSQL uses `bigint` for IDs and money; TypeScript uses
`number`. `Money` rejects non-integers, zero and values beyond JavaScript's safe
integer range. IDs of different resource types are unrelated even if their
numbers happen to match. Timestamps are PostgreSQL `timestamptz`, returned as
JSON strings. API/TypeScript objects below are not ORM models.

### Sign in and identify the caller

| Exact name / type | Example | Meaning; created -> stored -> consumed | Source and symbol |
| --- | --- | --- | --- |
| `members.id`; `Member.id` — bigint / number | `2` | Account identity; `seed_member` inserts it, PostgreSQL generates it, Session and resource role checks use it. | `roomsync/setup.py::seed_member`; `frontend/src/api.ts::Member` |
| `username`, `display_name` — text / string | `sam`, `Sam` | Login/invitation lookup versus display label; setup saves both, authentication/invitation code looks up username, UI displays the name. | `roomsync/auth.py::authenticate`; `roomsync/groups.py::invite` |
| `password_hash` — text | `<salt_hex>:<digest_hex>` | Salted PBKDF2-HMAC-SHA256 result; setup stores it in `members`, login compares it. Never a plaintext password. | `roomsync/auth.py::password_hash/password_matches` |
| `COOKIE`; `roomsync_session` — constant / cookie string | `<opaque token omitted>` | Login creates a random browser token; HttpOnly cookie carries it; subsequent requests send it automatically. | `roomsync/auth.py::COOKIE`; `roomsync/http.py::login` |
| `sessions.token_hash` — text PK | `<SHA-256 omitted>` | SHA-256 of the token; login stores it, `viewer` hashes the received cookie to find a live session. | `roomsync/auth.py::session_token_hash/viewer` |
| `sessions.member_id`, `expires_at` — bigint FK / timestamp | `2`, login time + 8 hours | Link and expiry created by login; `viewer` requires `expires_at > now()`. | `roomsync/http.py::login`; `roomsync/auth.py::SESSION_LIFETIME` |
| `Session.viewer`; local `actor` / parameter `actor_id` — object / int | viewer `{id:2, display_name:"Sam"}`; actor `2` | GET session supplies the browser identity. Server routes independently derive the actor through `viewer`; write payloads do not choose an actor. | `frontend/src/api.ts::Session`; `roomsync/http.py::get_session` |
| `Settings.origin` — string | `http://127.0.0.1:8000` | Configuration validates the canonical origin; middleware compares modifying requests against it. This is an example development origin. | `roomsync/config.py::Settings/validate_origin`; `http.api_security` |

`viewer()` also returns `username`; the frontend `Member` type uses just `id`
and `display_name`. Setup creates demo accounts; there is no registration flow.
The application reads process environment variables, while README's PowerShell
commands load `.env` into that environment. Do not paste local values into reviews.

### Join a group and record an expense

| Exact name / type | Example | Meaning; created -> stored -> consumed | Source and symbol |
| --- | --- | --- | --- |
| `groups.id`, `name`, `creator_id` — bigint / text / FK | `10`, `Study Flat`, `1` | Group creation inserts these; roster and invitation authorization use them. Creator status does not grant another person's payment permissions. | `roomsync/groups.py::create_group/invite` |
| `group_memberships.(group_id,member_id)`, `status` — composite PK / text | `(10,2)`, `active` | Creator inserts itself as active; invitation inserts `invited`; accepting changes that member to `active`. Group listing exposes this as `Group.status`. | `roomsync/groups.py::list_groups/invite/join/require_group` |
| `GroupDetail.members` — `Member[]` | IDs `[1,2,3,4]` | Server selects active members; ExpenseForm uses this roster to offer participants. Pending invitees are excluded. | `groups.group_detail`; `frontend/src/ExpenseForm.tsx::ExpenseForm` |
| `ExpenseDraft`; `NewGroupExpense` — TS object / Pydantic model | `{description:"Groceries",total_minor:12000,participant_ids:[1,2,3,4],remainder_policy:"PAYER"}` | Form builds a draft; the API validates the JSON. Extra fields are forbidden. This draft is not a database row. | `ExpenseForm.submitExpense`; `roomsync/http.py::Payload/NewGroupExpense` |
| `expenses.id`, `group_id`, `original_payer_id` — bigint / nullable FK / FK | `50`, `10`, `1` | Expense creation generates the ID and takes payer from the authenticated caller. Detail reads and Shares reference this record. | `roomsync/ledger.py::create_group_expense` |
| `expenses.total_minor`, `currency` — bigint / char(3) | `12000`, `USD` | Immutable original total; server splits it and UI formats it. Amount is cents, not floating-point dollars. | `http.Money/NewExpense`; `ledger.create_group_expense` |
| `participant_ids`; `remainder_policy` — int array / `PAYER` or `EVEN` | `[1,2,3,4]`, `PAYER` | API verifies active membership, distinct IDs and inclusion of caller. Saves policy and actual allocations; later members do not alter them. | `ledger.validate_group_participants`; `roomsync/allocation.py::equal_allocations` |
| `expense_allocations.(expense_id,member_id)`, `amount_minor` — composite PK / bigint | `(50,2)`, `3000` | Creation saves each participant's consumption allocation, including payer and zero amounts. The UI shows it; positive non-payer allocations create obligations. | `ledger.add_allocations`; migration `002_group_expenses.sql` |
| `expenses.other_member_id` — nullable member FK | `NULL` for Expense 50 | Legacy two-person scope uses this field with `group_id=NULL`. Group expenses instead have `group_id` and no other-member field. | `ledger.create_expense`; migration `002_group_expenses.sql` |

### Report and confirm receipts

| Exact name / type | Example | Meaning; created -> stored -> consumed | Source and symbol |
| --- | --- | --- | --- |
| `payable_shares.id`, `expense_id` — bigint / FK | `70`, `50` | Creation records one obligation; payments and disputes bind to this Share, not every group member or the whole Expense. | `ledger.add_allocations` |
| `debtor_id`, `recipient_id`, `amount_minor` — member FKs / bigint | `2`, `1`, `3000` | Sam owes Alex an original 3000. Authorization uses the IDs; the original amount is not changed by receipts. | `ledger.authorize_share/authorize_payment` |
| `payments.id`, `share_id`, `reported_by`, `amount_minor` — bigint / FKs / bigint | `90`, `70`, `2`, `1000` | Debtor reports an external transfer; server inserts an immutable report. A report alone changes no balance. | `ledger.report_payment` |
| `payment_decisions.payment_id`, `recipient_id`, `kind` — PK/FK / FK / text | `90`, `1`, `CONFIRMED` | Recipient appends one final decision per report. The PK prevents two decisions for Payment 90. | `ledger.decide_payment`; migration `001_slice_one.sql` |
| `payment_decisions.amount_minor`, `reason` — nullable bigint / text | `1000`, `NULL` | Confirmation must match the report. Rejection instead has no confirmed amount and requires a reason. | `ledger.decide_payment`; `http.Amount/Rejection` |
| `share_balances.outstanding_minor`, `payment_pending` — View bigint / bool | `2000`, `false` after Payment 90; `1500` after Waiver 120 | Original + net redistribution - confirmed cash - waivers; pending flag comes from undecided reports. Query results, not mutable balance columns. | migration `006_group_proposals.sql::share_balances` |
| `Share.confirmed_minor`, `pending_minor`, `status`; `Payment.status` — derived API fields | `1000`, `0`, `PARTIALLY_SETTLED`; `CONFIRMED` | Detail code derives totals/status from the View and decisions. `payments` has no stored `status` column. | `ledger.expense_detail/share_status`; `frontend/src/api.ts::Share/Payment` |
| `Expense.outstanding_minor`, `status` — derived API fields | `8000`, `OPEN` | Sum of all Share balances: Sam 2000 + Casey 3000 + Jordan 3000. One settled Share does not settle the Expense. | `ledger.list_expenses/expense_detail` |
| `payment_url` — nullable API string | `https://pay.example.test/u/alex` | Configured mock link returned only to the debtor with positive balance and no pending report. Browser opens it; no provider verification occurs. | `roomsync/config.py::PaymentLinks`; `ledger.expense_detail` |
| `Share.waived_minor`, `waivers` — bigint / array | `500`, history ID `120` | View independently sums waiver lines; a separate authorized batch read attaches history. Cash comes from confirmed decisions, never original minus remaining. | `adjustments.attach_history`; `ledger.expense_detail`; migration 004 |
| `financial_adjustments.id/expense_id/kind/authorized_by/reason` — bigint / FK / text / FK / text | `120`, `50`, `WAIVER`, Alex `1`, `Recipient waives this charge.` | Recipient inserts the immutable operation; history displays author, reason and timestamp. It is not a Payment. | `roomsync/adjustments.py::waive`; migration 004 |
| `share_adjustments.adjustment_id/share_id/expense_id/delta_minor` — FKs / bigint | `(120,70,50,-500)` | Immutable line decreases effective debt. Composite FKs keep adjustment and Share in the same Expense; View aggregates separately from payments. | `adjustments.waive`; migration 004 |
| `WaiverDraft.key/amount/reason/attempted` — strings / bool | `example-waiver-120`, `5.00`, reason, `true` while uncertain | Actor/Share-scoped sessionStorage retains the exact operation after lost response/reload, even at zero balance. Known success clears it. | `frontend/src/waiverDraft.ts::readWaiver/saveWaiver/submitWaiver` |

### Retry writes and append discussion

| Exact name / type | Example | Meaning; created -> stored -> consumed | Source and symbol |
| --- | --- | --- | --- |
| `PaymentDraft.key`, `StatementDraft.key`; `PaymentJump.requestKey` — strings | `example-report-90` | Frontend creates operation keys (normally UUIDs), retains uncertain keys in actor/resource-scoped sessionStorage, passes one as HTTP header. Jump preserves the original report key. | `paymentDraft.ts::reportPayment/rememberPaymentJump`; `statementDraft.ts::submitStatement` |
| `RequestKey`; `request_key` — validated header / DB text | `example-report-90` | Header `Idempotency-Key` enters the route; `(actor_id,request_key)` identifies one saved operation. No secret or authentication authority is carried by the key. | `http.RequestKey/idempotent`; `idempotency_records` |
| `fingerprint` (local to `idempotent`), `idempotency_records.response` — SHA-256 text / JSONB | hash of `report:70` and validated `{amount_minor:1000}`; `{id:90,status:"REPORTED"}` | Server computes fingerprint, inserts key, performs operation and stores response together. Same request replays JSON; conflicting reuse is 409. HTTP status comes from the route declaration. | `roomsync/http.py::idempotent` |
| `audit_events.actor_id`, `expense_id`, `payment_id`, `kind`, `details` — FKs / nullable FK / text / JSONB | actor `1`, expense `50`, payment `90`, `PAYMENT_CONFIRMED`, `{amount_minor:1000}` | Domain operation appends actor/action/facts in the same transaction. Dispute events place dispute/response IDs in `details`; these JSON references are not foreign keys. | `ledger.audit`; `disputes.create_dispute/add_response` |
| `disputes.id`, `share_id`, `opened_by` — bigint / FK / member FK | `100`, `70`, `2` | Debtor opens an immutable thread; one Open per Share, with closed history retained. Detail assembly and response authorization use its stable ID. | `roomsync/disputes.py::authorize_creation/create_dispute` |
| `claimed_minor`, `outstanding_at_open_minor`, `reason` — bigint / bigint / text | `500`, `2000`, `Please explain the delivery fee.` | Save original claim and locked balance snapshot. Later receipts never overwrite either amount or original text. | `disputes.create_dispute`; migration `003_share_disputes.sql` |
| `dispute_responses.id`, `dispute_id`, `author_id`, `body` — bigint / FKs / text | `110`, `100`, `1`, `The fee is on the receipt.` | An authorized party appends text; batch query attaches it to Dispute 100. Response 111 is a separate explanation, not a replacement. | `disputes.authorize_response/add_response/attach_threads` |
| `Share.disputes`, `dispute`; `Dispute.status`, `responses` — array / nullable alias / enum / array | thread `100`, `OPEN`, IDs `[110,111]` | `attach_threads` assembles all history; `dispute` aliases the latest thread. Status derives from a terminal event, otherwise OPEN; responses remain separate immutable facts. | `disputes.attach_threads`; `frontend/src/api.ts::Dispute` |

### Locate and refresh the current bill

| Identifier | Example | Source and use | Owner |
| --- | --- | --- | --- |
| `Route` | group 10, expense 50, share 70 | Strict URL parser and centralized address generator; resource identity is never selected by description. | `routes.readRoute/routeAddress` |
| resource scope | `/expenses/50` + route key | Fresh entry read, stale-response guard, no cross-parent display; foreground polling updates facts without replacing drafts. | `resources.useResource`, `Ledger` |
| action coordinates | proposal 90, `action=consent` | Server-authorized target and focus ID; old/closed target falls back to its actual permitted record. | `presentation`, `routes.useRouteFocus`, `Ledger.ActionStatus` |
| form draft | actor + group or command path | Session-local fields and exact attempted payload/key survive navigation and reload. | `ExpenseForm`, `ActionForm`, existing payment/statement/waiver/closure draft modules |

## B. Object relationship map

These are actual PostgreSQL tables. `1 -- *` means one-to-many, not a class
inheritance relationship. Additional member role FKs are noted on the right.

```text
members 1 -- * sessions                       member_id
members 1 -- * group_memberships * -- 1 groups
groups  1 -- * membership_events               member_id, actor_id -> members
groups  1 -- * expenses                       group_id is nullable for legacy
expenses 1 -- * expense_allocations * -- 1 members
expenses 1 -- * payable_shares                debtor_id, recipient_id -> members
payable_shares 1 -- * payments                reported_by -> members
payments 1 -- 0..1 payment_decisions           recipient_id -> members
payable_shares 1 -- * disputes                 opened_by -> members; previous_dispute_id -> earlier same-Share dispute
payable_shares 1 -- 0..1 open_disputes         protected current-Open constraint index
disputes 1 -- 0..1 dispute_lifecycle_events    actor_id -> members; immutable terminal event
disputes 1 -- * dispute_responses             author_id -> members
disputes 1 -- * proposals                     author_id, recipient_id -> members
proposals 1 -- * proposal_terms * -- 1 payable_shares
proposals 1 -- * proposal_electorate * -- 1 members
proposals 1 -- * proposal_votes/consents/events
proposals 1 -- 0..1 proposal_acceptances
disputes 1 -- 0..1 active_proposals            protected current-state index
expenses 1 -- * audit_events                  actor_id -> members; payment_id optional
expenses 1 -- * financial_adjustments         authorized_by -> members
financial_adjustments 1 -- * share_adjustments * -- 1 payable_shares
proposals 1 -- 0..1 financial_adjustments      unique proposal_id for redistribution
payable_shares 1 -- * share_due_events
payable_shares 1 -- * extension_requests 1 -- 0..1 extension_decisions
payable_shares 1 -- 0..1 pending_extensions    protected pending index
members 1 -- * reminder_jobs 1 -- * notifications
notifications 1 -- 0..1 notification_reads    owner-only read receipt
members 1 -- * idempotency_records            PK: (actor_id, request_key)
```

`share_balances` independently aggregates Payments/Decisions and adjustment lines
before joining them to Shares; it never joins their raw histories together.
`expense_viewers` grants active group access, original private legacy scope,
or direct pre-exit allocations backed by immutable membership events. It grants
reads, not payment/proposal roles. Rejoined users are deduplicated by UNION.
`schema_migrations` is maintained by `db.migrate`, which applies SQL files 001,
002, 003, 004, 005, 006, 007 and 008 once under an advisory transaction lock. Setup invokes migration;
starting Uvicorn does not automatically migrate.

## C. End-to-end workflows

The HTTP snippets use the fictional IDs above. All modifying API requests need
the configured `Origin`; authenticated requests carry the browser's cookie.
The `Idempotency-Key` is required for group creation, expenses, payments,
waivers, disputes and responses; login, logout, invitations and acceptance do not require
it. `<omitted>` below is explanatory text, never a usable credential or token.
All payload models inherit `Payload` (`extra="forbid"`).

### 1. Login and session authentication

`Login.login` -> `submit` -> `POST /api/session` -> `Credentials` and Origin
validation -> `auth.authenticate` -> SQL lookup/password check -> insert Session
in `db.connect` transaction -> commit -> set cookie -> `GET /api/session` ->
`auth.viewer` -> `App.session` selects the appropriate home/group/history page.

```http
POST /api/session
Origin: http://127.0.0.1:8000
Content-Type: application/json

{"username":"sam","password":"<omitted>"}

HTTP/1.1 204 No Content
Set-Cookie: roomsync_session=<omitted>; HttpOnly; SameSite=lax; Max-Age=28800; Path=/
```

GET session returns `{ "viewer": { "id": 2, "username": "sam", "display_name": "Sam" } }`.
Cookie `Secure` is enabled for HTTPS origins. The app shell is public; each
private API operation rechecks the Session and resource relationships.

### 2. Create an expense

Prerequisite: Alex created Group 10 (`HomePages.create` -> `http.add_group`
-> `groups.create_group`) and invited existing accounts via `groups.invite`.
Sam accepted via `HomePages.accept` -> POST `/api/groups/10/join` -> `groups.join`.
The creator can invite; any active member can post as the expense's payer.

`ExpenseForm.submitExpense` previews integer allocations -> `Ledger.addExpense`
stores a retry key -> `submit` -> `http.add_group_expense` validates
`NewGroupExpense`, calls `viewer` and `groups.require_group`, sorts participant
IDs -> `idempotent` -> `ledger.create_group_expense` validates the participants
and calls `equal_allocations` -> insert Expense 50, four Allocations, Shares
70/71/72 and audit -> store idempotency response -> commit -> `openLedger(50)`.

```http
POST /api/groups/10/expenses
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-expense-50
Cookie: roomsync_session=<omitted; Alex's session>

{"description":"Groceries","total_minor":12000,"currency":"USD","participant_ids":[1,2,3,4],"remainder_policy":"PAYER"}

HTTP/1.1 201 Created
{"id":50}
```

Alex's allocation creates no debt to himself. The posted allocations are fixed.
`openLedger` fetches the group, list and detail; after scope validation it sets
`selected` and `/groups/10?expense=50`. See `ledger.add_allocations` and migrations
001/002 for the exact SQL tables and constraints.

### 3. Report and confirm a payment

Sam's `PaymentReportForm.send` -> `Ledger.submitReport` ->
`paymentDraft.reportPayment` preserves the operation -> `submit` -> `http.report`
validates `Amount`, calls `viewer` and `ledger.authorize_share` -> `idempotent`
-> `ledger.report_payment` locks Share 70, reads its latest balance, rejects a
second pending report or an excessive amount -> insert Payment 90 and audit ->
persist response and commit -> `openLedger`. Remaining balance is still 3000.

```http
POST /api/shares/70/payments
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-report-90
Cookie: roomsync_session=<omitted; Sam's session>

{"amount_minor":1000}

HTTP/1.1 201 Created
{"id":90,"status":"REPORTED"}
```

Alex's `Decide` button -> `Ledger.updatePayment/write` -> `http.confirm` validates
`Amount`, calls `viewer` and `authorize_payment` (recipient ID must be 1) ->
`idempotent` -> `decide_payment` locks Share 70, requires no prior decision and
an exact amount matching the report that fits the balance -> append Decision
and audit -> persist response and commit -> `openLedger`.

```http
POST /api/payments/90/confirm
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-confirm-90
Cookie: roomsync_session=<omitted; Alex's session>

{"amount_minor":1000}

HTTP/1.1 200 OK
{"id":90,"status":"CONFIRMED"}
```

GET `/api/expenses/50` uses `REPEATABLE READ READ ONLY`:
`ledger.expense_detail` reads `share_balances` (3000 - 1000 = 2000), derives
confirmed totals/status and returns history. `ShareDetail` formats cents with
`money`; it does not optimistically subtract them. Expense 50 remains OPEN at
8000 because Casey and Jordan still owe 3000 each.

### 4. Open a dispute and append responses

Sam's `StatementForm.send` -> `Ledger.saveStatement` -> `submitStatement` preserves
the draft/key -> `submit` -> `http.open_dispute` validates `NewDispute`, calls
`viewer` and `disputes.authorize_creation` -> `idempotent` -> `create_dispute`
takes the same Share lock, reads 2000 outstanding, checks no existing thread and
0 < 500 <= 2000 -> insert Dispute 100 and audit -> persist response and commit ->
`openLedger`. A pending payment report does not prevent an opening.

```http
POST /api/shares/70/disputes
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-dispute-100
Cookie: roomsync_session=<omitted; Sam's session>

{"amount_minor":500,"reason":"Please explain the delivery fee."}

HTTP/1.1 201 Created
{"id":100,"status":"OPEN"}
```

Alex's response form follows the same frontend path -> `http.respond_to_dispute`
validates `DisputeResponse` -> `authorize_response` checks expense access and
debtor/recipient membership (IDs 2/1) -> `idempotent` -> `add_response` inserts
Response 110 and audit -> persist response and commit -> `openLedger`.

```http
POST /api/disputes/100/responses
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-response-110
Cookie: roomsync_session=<omitted; Alex's session>

{"body":"The fee is on the receipt."}

HTTP/1.1 201 Created
{"id":110}
```

A second intentional response uses a new key and ID 111. The read chain is
`http.get_expense` -> `ledger.expense_detail` -> `disputes.attach_threads`:
the first discussion query reads all threads for the authorized Share IDs;
the second reads their responses. `shares_by_id` and `threads_by_id` attach
objects without changing the financial totals. `DisputePanel` shows 500 claimed
at opening, 2000 balance at opening and 2000 current balance, plus both responses.
Active group observers can read but cannot respond. Legacy expense threads stay
private to the original two members.

Do not join raw response rows into the payment SUM: Payment 90 joined to Responses
110 and 111 appears twice and incorrectly totals 2000 received. The independent
balance View counts it once. `SUM(DISTINCT amount)` would incorrectly collapse
two genuine same-amount receipts, so it is not a substitute for separate reads.

### 5. Recipient waiver continuation

After the two responses, Alex voluntarily waives 500 of Sam's 2000 remaining.
`WaiverForm.send` -> `Ledger.saveWaiver` -> `waiverDraft.submitWaiver` retains
actor/Share draft and key -> `http.waive_share` validates `NewWaiver` and Session/
Origin -> `adjustments.authorize_waiver` checks expense access and recipient ID 1
-> `idempotent` -> `adjustments.waive` takes the same Share lock and reads latest
balance -> insert Adjustment 120 and its negative line -> audit -> save result ->
commit -> `openLedger` reads the new financial totals and independent histories.

```http
POST /api/shares/70/waivers
Origin: http://127.0.0.1:8000
Content-Type: application/json
Idempotency-Key: example-waiver-120
Cookie: roomsync_session=<omitted; Alex's session>

{"amount_minor":500,"reason":"Recipient waives this charge."}

HTTP/1.1 201 Created
{"id":120,"kind":"WAIVER","share_id":70,"amount_minor":500,"outstanding_minor":1500}
```

`share_balances` still returns 1000 confirmed cash, adds 500 waived, and returns
1500 remaining. Expense 50 now has 7500 outstanding; original allocations remain
unchanged. `adjustments.attach_history` adds one batch read after authorized
`ledger.expense_detail`; `disputes.attach_threads` still appends the same original
claim and both responses. The dispute stays OPEN. No Payment/Decision is inserted.
Only recipient can submit; all existing expense viewers can read the reason.

A lost POST response keeps the exact key and frozen draft for retry, even after
reload reads zero balance. New state checks run only for a new key. A successful
POST followed by a failed detail read shows recorded success and clears the
acknowledged draft; it does not invite another waiver. See `Ledger.saveWaiver`.

### 6. Resolve, withdraw and preserve historical threads

Continue the same example: Expense 50, Sam's Share 70, Dispute 100, Responses
110/111, cash 1000 and Waiver 120 of 500 leave 1500 remaining. Sam (debtor 2),
not Alex (recipient 1), may resolve Dispute 100 at this positive balance.

`DisputePanel.TerminalActions` previews cash/waiver/remaining in a confirmation
dialog -> `Ledger.closeDispute` -> `disputeLifecycle.submitClosure` preserves
actor/thread/action/revision/key -> `http.resolve_dispute` validates
`DisputeResolution` -> `viewer` / `disputes.authorize_closure` require expense
access and debtor 2 -> `idempotent` -> `disputes.close_dispute` obtains Share 70
lock, checks Open and compares the displayed outcome revision -> inserts event
130 `{dispute_id:100, actor_id:2, kind:RESOLVED, outcome:{...}}` -> database trigger
removes its Open-index entry -> audit and cached response -> transaction commit.

```http
POST /api/disputes/100/resolve
Origin: http://127.0.0.1:8000
Idempotency-Key: example-resolve-100
Cookie: roomsync_session=<opaque-token>
Content-Type: application/json

{"outcome_revision":"<Share.active_dispute_revision from the latest detail>"}
```

The server response is `{id:100,status:RESOLVED,event_id:130}`. The revision is a
64-character lowercase SHA-256 string over original obligation, current cash,
waiver/remaining, latest response/waiver IDs and ordered payment IDs/statuses.
It is not an authorization token or a disputed-coverage calculation. A reply or
financial change since review causes 409; a fresh review gets a new revision.

Sam can then open Dispute 140 against up to 1500, with
`previous_dispute_id:100`, and withdraw it via `POST /api/disputes/140/withdraw`
with `{}` and a fresh key. Event 150 records WITHDRAWN. Neither terminal event
changes Share 70's 1000 cash / 500 waiver / 1500 remaining. Other Expense 50
Shares stay unchanged. After the redistribution in workflow 7, later receipts 800/200 may settle
Share 70, but neither
rewrite terminal outcomes nor remove either historical thread.

| Identifier / relationship | Read or write responsibility |
| --- | --- |
| `disputes.previous_dispute_id` | Latest prior closed thread; composite FK keeps it on the same Share. Original IDs and openings remain immutable. |
| `dispute_lifecycle_events.dispute_id` UNIQUE | One immutable terminal event per thread; kind is authoritative RESOLVED/WITHDRAWN state, absence means OPEN. Actor/time/outcome remain recorded. |
| `open_disputes.share_id` PK, `dispute_id` UNIQUE | Trigger-maintained constraint index guards at most one Open thread, not historical truth. Direct mutation is blocked. |
| `Share.disputes`, `active_dispute_id`, `active_dispute_revision` | Ordered history, optional Open ID and volatile outcome revision; old `Share.dispute` aliases the latest thread. |
| `Dispute.lifecycle_event` | Optional actor, time, kind and closing snapshot; original claim and current balance stay separate. |

After `ledger.expense_detail` calculates balance and `adjustments.attach_history`
reads waivers, `disputes.attach_threads` batch-reads all threads with a zero/one
terminal-event join, then all responses. It maps by Share/Dispute ID, computes
the active revision on Share, and never adds discussion rows to a payment SUM.
One 1000 receipt joined directly to two replies would wrongly sum to 2000; the
separate reads keep cash 1000, including across multiple historical threads.

New responses and closing actions lock the same Share row. Close first rejects
new replies; reply first invalidates a stale Resolve, or may precede Withdraw.
Exact-key replay occurs after authorization but before Open/state checks, so a
saved close/reply can be recovered after closure. A fresh key cannot write to a
closed thread. `disputeLifecycle` preserves uncertain closing requests through
reload, while acknowledged success clears the draft before any detail refresh.
Neither error recovery nor background refresh changes the selected expense URL.

The integrated implementation cancels unexecuted proposals in this same
transaction, preserving all history. Executed waivers/redistributions remain
unchanged. Resolve revision includes proposal decisions and net redistribution
so unseen votes/adjustments require fresh review.

### 7. Group proposal, public vote, personal consent and execution

Continue the same fictional dataset, before optional later receipts.
Disputes 100/140 are closed; Sam opens linked Dispute 160 on Share 70 at 1500.
Alex publishes Proposal 170: Share 70 -500, Share 71 +250, Share 72 +250.
Recipient stays Alex, electorate [1,2,3,4], required yes 3. Original allocations
are still 3000 each; PAYER/EVEN is not rerun.

~~~http
POST /api/disputes/160/proposals
Origin: http://127.0.0.1:8000
Idempotency-Key: example-proposal-170
Content-Type: application/json

{"reason":"Redistribute the fee with individual consent.","terms":[
 {"share_id":70,"delta_minor":-500},
 {"share_id":71,"delta_minor":250},
 {"share_id":72,"delta_minor":250}]}
~~~

**ProposalsPanel -> ActionForm -> Ledger.saveCommand -> submitCommand** preserves
actor/path/payload/key -> **http.publish_proposal** validates Session/Origin/party
-> **idempotent -> proposals.publish** -> Group lock, Open/active checks,
ascending Share locks, latest balance/scope validation -> immutable terms and
electorate, audit/cache -> commit -> independent detail reads.

Alex, Sam and Casey post votes with choice YES. Group vote is APPROVED and
locked; proposal is still ACTIVE and amounts remain 1500/3000/3000. Casey and
Jordan separately POST /api/proposals/170/consents with accepted:true for exactly
+250 to Alex. An informed YES may additionally do this only with the explicit
consent_to_increase flag. Sam separately POSTs /api/proposals/170/acceptance
with accepted:true. Nobody else can supply Sam's decision or another consent.

Each command -> **authorize_action** before replay -> **locked** checks membership/
active state under Group coordination -> append vote/consent/author decision ->
**evaluate** -> final voting result if determined -> all required consent and
author acceptance -> ascending Share locks/latest balances -> Adjustment 180,
lines (180,70,-500)/(180,71,+250)/(180,72,+250), EXECUTED event/audit/cache -> commit.
The final prerequisite executes automatically; no separate Execute button.

After execution: Sam cash 1000, waiver 500, redistribution -500, remaining 1000.
Casey/Jordan owe 3250 each; Expense total remains 7500. Adjustment.authorized_by
identifies the last-command actor (for example Jordan), not unilateral power to
impose debt. Authority is the retained complete decision set. Dispute 160 stays
Open; original claim/discussion and earlier terminal history remain.

| Table or field | Meaning / consumer |
| --- | --- |
| proposal_terms.delta_minor / balance_at_publication_minor | Immutable exact signed change and preview snapshot; same Expense/Recipient, net zero. |
| proposal_electorate / required_yes_votes | Fixed voters/threshold; new joins do not change either. |
| proposal_votes | Named immutable revisions; latest voter record counts only until final result. |
| proposal_consents / proposal_acceptances | Distinct exact personal increase and dispute-author resolution authorization. |
| proposal_events / active_proposals | Immutable result/terminal events and protected one-active-per-Dispute index. |
| financial_adjustments.proposal_id | Unique executed parent with exact terms; cash and waiver remain distinct. |
| Share.redistributed_minor / redistributions | Independent net sum and actual executed line history, never a receipt. |
| Share.proposal_revision | Ordered proposal/vote/consent/event/acceptance references used for fresh Resolve review. |

A balance that cannot support exact terms cancels instead of resizing.
Waiver supersedes affected unexecuted proposals; Resolve/Withdraw cancels its
thread's active proposal. Group/Share locks and uniqueness prevent duplicate
execution. Test both orders against receipt and electorate exit; injected errors
roll back all prerequisite/event/adjustment/audit/retry writes.

### 8. Date, extension, pending action and private delivery

Share 70 defaults to Expense 50 posting + seven days. Alex POSTs
/api/shares/70/due-date with an aware due_at/reason; Sam requests a later date via
/api/shares/70/extensions. Alex decides through /api/extensions/<id>/decision
with accepted/reason. **DuePanel -> ActionForm/submitCommand -> role/idempotent ->
reminders.set_due/request_extension/decide_extension -> Group/Share lock ->
request/decision/date event, job schedule, audit/cache -> commit**.
Approval changes timing only; rejection keeps the date.

| Table or field | Responsibility |
| --- | --- |
| share_due_events / share_schedules | Immutable changes; latest due instant or seven-day default. |
| extension_requests / extension_decisions / pending_extensions | Immutable request/decision and protected one-pending index. |
| reminder_preferences.collection_enabled | Private collection opt-out. |
| reminder_jobs.job_key / next_run_at / active | Persistent per-Share/action schedule and coordination projection. |
| notifications.job_key / scheduled_for | Immutable delivery with unique slot; visible only to owner with resource access. |
| notification_reads | Inbox read receipt, unrelated to financial receipt confirmation. |

FastAPI lifespan -> **reminders.worker_loop** every 30 seconds -> **run_due /
ensure_jobs** -> candidate -> **deliver_one** in its own transaction ->
Group/Share -> job FOR UPDATE SKIP LOCKED -> current suppression/access and
rolling 24-hour check -> immutable notice -> advance schedule -> commit.
Delivery slots advance beyond the last actual delivery even after exit/rejoin.
Failed insertion does not consume a delivery; the CLI follows the same path.
Inbox GET only reads, not delivers.

Open Dispute 160 pauses the entire Share's collection; so do pending report/
extension, opt-out, zero balance and debtor absence. Vote/consent/acceptance jobs
remain separate; completed actions and ended proposals deactivate them. No
expiry, penalty or implicit consent exists. Reconciliation can reactivate an
eligible collection job on rejoin or a newly increased previously settled Share.

**NotificationsPage** reads /api/notifications for the actor only. Links restore
/groups/10?expense=50 while active or /history?expense=50 for an authorized
former party. Mark-read checks the notification owner. Navigation always rereads
resource authorization. No notification action changes money.

### 9. Immediate exit, historical settlement, rejoin and JSON

Suppose later unexecuted Proposal 190 on Dispute 160 includes Casey in its fixed
electorate. Casey exits Group 10 while owing 3250. **ActionForm** confirms
retained obligations -> POST /api/groups/10/exit -> **authorize_exit -> idempotent ->
groups.exit_group** -> Group lock/current membership -> **cancel_for_exit** ->
CANCELLED event/audit for 190 -> membership left + immutable EXITED event ->
private notices to current members, cached response -> commit. Executed
Adjustment 180 and all financial balances stay unchanged.

**expense_viewers** UNIONs active group access, original private legacy scope and
direct allocations on pre-exit group expenses backed by membership exit events.
Casey can read Expense 50 and settle their own original Share through /history;
unrelated later Expense 60 and current roster/group page are denied. A new 500
self-report still leaves 3250 until Alex confirms. No new dispute/proposal/vote
while absent; existing Open discussion and original settlement roles remain.

**HomePages** lists left membership as History. An active creator re-invites
Casey; acceptance appends JOINED and restores the same identity/Share IDs.
Group.invitation_id identifies the latest immutable INVITED event. The UI
includes it in the join body; missing/stale IDs cannot rejoin after an exit.
First-time legacy join requests remain compatible; active retries write nothing.
An active member may re-invite the departed original creator only. No automatic
successor, money transfer or resurrection of Proposal 190 occurs. Rejoined
active access includes the established group-wide history, including absence.

GET /api/expenses/50/export -> authorized repeatable-read detail and independently
attached financial/discussion/proposal/date histories -> JSON without payment
links, credentials or retry records. GET /api/history/export enumerates only the
historical ledger under the same authorization view. Export cannot change money
or reveal unrelated future group expenses.

| Identifier or object | Scope |
| --- | --- |
| membership_events.kind / created_at | Immutable CREATED/INVITED/JOINED/EXITED facts; no fabricated prior events. |
| group_memberships.status | invited/active/left projection; exit never deletes identity or financial records. |
| Expense.viewer_active / Share.can_open_dispute | UI eligibility only; server independently checks each operation. |
| CommandDraft | Account/path-scoped fields plus exact uncertain payload/key; recover even after a terminal result. |
| Export format roomsync-history-v1 | Authorized JSON snapshot; no credential, bank verification or new write right. |

## D. Key lifecycles

- **Session cookie:** random token at login -> hashed Session row -> browser sends
  cookie -> `viewer` checks hash/expiry -> logout removes the row and cookie.
  Passwords and tokens are not stored in sessionStorage. A Session identifies a
  person; each operation still checks that person's resource role.
- **Operation key and fingerprint:** generate key -> preserve while uncertain ->
  HTTP header -> `RequestKey` -> `idempotent` -> `(actor_id,request_key)` plus server
  fingerprint/response. Authorization runs before replay; only a new operation
  checks current business state. Success clears payment/statement/waiver drafts; a later
  intentional operation uses a fresh key. The expense form clears its key after
  the refreshed result is visible. There is no key-expiry cleanup implemented.
- **Three meanings of fingerprint:** `Ledger.addExpense` hashes path/body for its
  sessionStorage lookup; `Ledger.write` uses the plain path/body string as an
  in-memory map key; backend `idempotent` independently hashes the route and
  validated model. They are not interchangeable, and the server trusts neither
  a client fingerprint nor a client-supplied actor.
- **Resource IDs:** PostgreSQL generates independent IDs, which may have gaps
  after rollback. Expense 50 owns Share 70; Share 70 owns Payment 90 and Dispute
  100; Dispute 100 owns Responses 110/111 and may have one terminal event. A successor owns a different ID and links its predecessor. A URL, name or numeric ID is not access
  permission. `expense_viewers` plus explicit role checks decide access.
- **Selected record and URL:** `Route.expenseId/shareId` is the durable selected
  identity, re-parsed on navigation. Link pushes a history entry; scope validation
  precedes rendering. Typed IDs prevent a same-named bill from replacing the
  selection. Foreground/focus/pageshow and visible-page 12-second polling refresh
  facts; resource-scoped drafts survive navigation and reload.
- **Report versus receipt:** REPORTED does not reduce balance; CONFIRMED does;
  REJECTED preserves the original report/reason and permits a corrected report.
  A click, browser return or return-dialog display creates no report or receipt.
  `PaymentReturn.confirmReport` creates a report only after the explicit button.
- **Cash, waiver, balance and claim:** after Payment 90, Sam owes 2000 and
  originally claimed 500. Waiver 120 reduces remaining to 1500 without changing
  1000 cash. Workflow 7 additionally redistributes -500 to Sam, leaving 1000. A later 800
  receipt (Payment 91) leaves 200; a final 200 receipt (Payment 92) leaves zero:
  2000 cash + 500 waiver + 500 debt reduction = original 3000. Disputes 100/140
  stay closed/read-only; the later thread 160 stays Open until explicit closure.
  Casey/Jordan each retain 3250, keeping Expense 50 Open at 6500. No current
  disputed-coverage amount is computed. Closure is independent of settlement.

All financial/discussion writes use one `db.connect` transaction for the fact,
audit and idempotency result. Exceptions roll all three back. Share row locks
serialize competing balance-sensitive writes; the decision PK and `open_disputes.share_id` primary key protect different
invariants: one receipt decision per Payment versus one Open thread per Share. Append-only triggers reject
UPDATE/DELETE/TRUNCATE on financial and discussion facts. A new dispute competing
with a receipt validates against the balance after obtaining the Share lock.
An invisible resource is 404, an authenticated wrong role 403, no Session 401,
invalid payload 422, and a state/key conflict 409.

## E. Quick lookup index

| When reviewing this name | Follow next |
| --- | --- |
| `viewer`, `actor`, `actor_id` | `auth.viewer` -> `sessions` -> route's authorization helper |
| `roomsync_session` | `http.login` -> `session_token_hash` -> `auth.viewer` -> `http.logout` |
| `groupId`, `creator_id` | `App` -> `groups.require_group/invite`; check payment roles separately |
| `participant_ids`, `remainder_policy` | `ExpenseForm` -> `NewGroupExpense` -> `validate_group_participants` -> `equal_allocations/add_allocations` |
| `selected`, `requestedExpense`, `?expense=`, `share`, `view=resolution` | `routes` -> `Ledger` resource/parent checks -> `ShareDetail`/Resolution; pushState/popstate with fresh reads |
| `debtor_id`, `recipient_id` | Share row -> `authorize_share/authorize_payment` or dispute authorization helpers |
| `outstanding_minor`, `confirmed_minor` | `share_balances` -> `ledger.expense_detail/share_status` -> `ShareDetail` |
| `waived_minor`, `delta_minor`, `waivers` | migration 004 -> `adjustments.waive/attach_history` -> View / `ShareDetail`; never infer cash from remaining |
| `WaiverDraft`, `saveWaiver` | `WaiverForm` -> sessionStorage -> `waive_share` -> recipient check -> idempotent Share-locked operation |
| `key`, `requestKey`, `RequestKey` | draft/sessionStorage -> `submit` header -> `http.idempotent` -> `idempotency_records` |
| `claimed_minor`, `outstanding_at_open_minor` | `disputes.create_dispute` -> immutable `disputes` row -> `DisputePanel` |
| `previous_dispute_id`, `open_disputes` | migration 005 -> latest predecessor / trigger-maintained one-Open constraint -> `disputes.create_dispute` |
| `outcome_revision`, `lifecycle_event` | `attach_threads` builds review revision -> `authorize_closure/idempotent/close_dispute` -> immutable terminal event and audit |
| `ClosureDraft`, `closeDispute` | `TerminalActions` confirmation -> `disputeLifecycle` actor/thread recovery -> POST -> fresh authorized detail |
| `shares_by_id`, `threads_by_id` | `disputes.attach_threads` -> two separate batch reads -> Share.disputes[].responses; latest-thread compatibility alias |
| `audit`, `details` | `ledger.audit` -> `audit_events`; discussion IDs live in JSON details |
| `migrate`, `schema_migrations` | `roomsync.setup.main` -> `db.migrate` -> SQL files; never assume Uvicorn ran setup |

For executable evidence, start with
`tests/test_slice_three_a.py::test_two_responses_do_not_multiply_receipts_and_claim_never_changes`,
`test_dispute_and_receipt_observe_both_share_lock_orders`,
`test_statement_audit_and_idempotency_roll_back_together`, then the browser tests
in `frontend/tests/slice-three-a.spec.ts` (including last receipt -> reload ->
continued responses). See TEST_PLAN for the full acceptance matrix and README
for isolated test commands. Waiver regressions live in `tests/test_recipient_waivers.py`
and `frontend/tests/recipient-waivers.spec.ts`. Lifecycle regressions live in `tests/test_dispute_lifecycle.py` and
`frontend/tests/dispute-lifecycle.spec.ts`. Integrated voting, redistribution, reminders and exit are indexed in the
workflow and data sections above.
See ENGINEERING_PROGRESS and DEMO_WALKTHROUGH for verification and owner steps.

Payment-return walkthrough: PaymentReportForm -> rememberPaymentJump -> mock
external page -> PaymentReturn -> readJumpExpense (verify original identities
and latest resource access) -> visibleExpenseAddress (group when viewer_active,
otherwise history) -> explicit report using the original durable operation key.
The former-member browser case in complete-mvp.spec.ts follows this whole path.


## F. Current product experience walkthrough

The approved brief is [PRODUCT_EXPERIENCE_IMPLEMENTATION](PRODUCT_EXPERIENCE_IMPLEMENTATION.md).
The capability/test/evidence matrix is [PRODUCT_EXPERIENCE_DELIVERY](PRODUCT_EXPERIENCE_DELIVERY.md).

1. `main.App` -> Session read -> AppShell and `routes.useRoute`. HomePages reads
   `GET /api/home`; `/groups` directory and `?view=new` group creation share the
   existing invitation/group commands. Group `view=people` contains invite/exit.
2. `routes.Link` -> pushState/custom navigation -> `Ledger` -> separate scoped
   Group/ExpenseRows/Expense reads. Parent IDs are checked before rendering.
   `?view=new` mounts ExpenseForm; known successful posting opens the returned
   Expense ID. `useResource` aborts obsolete reads and polls visible pages at 12s.
3. `ExpenseOverview` -> ExpenseBreakdown + original allocations -> own/member
   Share Link -> ShareDetail -> existing PaymentReportForm/Decide/DuePanel.
   Authoritative money is still `ledger.expense_detail` and `share_balances`;
   charts only reconcile this one expense's supplied figures.
4. Share Resolution Link or successful StatementForm -> ResolutionWorkspace ->
   active linked ProposalsPanel decisions -> eligible waiver/proposal preparation
   -> supporting DisputePanel and preserved history. No workspace persistence,
   implied vote or inferred financial allocation is created by navigation.
5. `ActionForm` clears nonattempted review acknowledgement when fields or
   `reviewContext` change. Attempted draft payload/key is frozen. ConfirmationProvider
   presents an accessible product modal; submitCommand uses the original API's
   authorization -> idempotent -> command/audit/result transaction unchanged.
6. `presentation.home` -> bounded share_tasks/proposal_actions -> TaskRow -> exact
   Share/action/proposal URL -> useRouteFocus. NotificationsPage keeps To do apart
   from Updates. `reminders.inbox` -> attach_notice_targets resolves owned notices
   in a batch. A legacy ambiguous extension update stays Expense-scoped.
7. Exit remains the original command. HomePages' previous-group shortcut ->
   `/history?history_group=10` -> authorized retained Expense -> Share/Resolution.
   Current invitations restore group access. Per-expense vs all authorized history
   exports keep distinct labels and unchanged payload scopes.

Important new identifiers: `Route.action`, `proposalId/paymentId/extensionId`,
`Task.kind/id/href`, `HomeData.tasks_truncated`, `CommandDraft.reviewContext`.
Task IDs are presentation keys, not new ledger IDs. Focus IDs use separate
extension-share and extension-request namespaces. Existing financial IDs, tables,
locks, audit events, migrations and replay records are unchanged.

Review order: `routes.tsx` -> `main.tsx::Ledger` -> `resources.ts` ->
`ExpenseOverview/Breakdown` -> `ShareDetail` -> `ResolutionWorkspace/ProposalsPanel`
-> `ActionForm` -> `presentation.py` -> new backend/browser experience cases.
