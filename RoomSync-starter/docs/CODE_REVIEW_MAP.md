# RoomSync code review map — delivered Slice 3 features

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
| `share_balances.outstanding_minor`, `payment_pending` — View bigint / bool | `2000`, `false` after Payment 90; `1500` after Waiver 120 | Original amount minus confirmed cash and waivers; pending flag comes from undecided reports. Query results, not mutable balance columns. | migration `004_recipient_waivers.sql::share_balances` |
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

| Exact name / type | Example | Meaning; created -> stored -> consumed | Source and symbol |
| --- | --- | --- | --- |
| `groupId`, `requestedExpense` — number or null / number | `10`, `50` | App parses the path; Ledger captures initial `?expense=` once per mount. They choose API scope and first detail read. | `frontend/src/main.tsx::App/Ledger` |
| `selected`, `selectedId` — `Expense` or null / number | Expense `50`, `50` | React state holds current detail in memory; `openLedger` sets it after authorization/scope checking. Refresh reads this selected ID. | `Ledger.openLedger/refresh` |
| `?expense=`, `history.replaceState` — URL parameter / browser API | `/groups/10?expense=50` | Successful selection writes the same ID into the current URL without adding history entries; full reload can recover the bill. | `Ledger.openLedger`; `paymentDraft.ts::expenseAddress` |
| `StatementDraft.amount/text/attempted` — strings / bool | `5.00`, a reason, `true` while uncertain | Edits create a fresh key; sessionStorage preserves a draft and an uncertain operation through reload. Acknowledged success clears storage. | `DisputePanel.tsx::StatementForm`; `statementDraft.ts` |

## B. Object relationship map

These are actual PostgreSQL tables. `1 -- *` means one-to-many, not a class
inheritance relationship. Additional member role FKs are noted on the right.

```text
members 1 -- * sessions                       member_id
members 1 -- * group_memberships * -- 1 groups
groups  1 -- * expenses                       group_id is nullable for legacy
expenses 1 -- * expense_allocations * -- 1 members
expenses 1 -- * payable_shares                debtor_id, recipient_id -> members
payable_shares 1 -- * payments                reported_by -> members
payments 1 -- 0..1 payment_decisions           recipient_id -> members
payable_shares 1 -- * disputes                 opened_by -> members; previous_dispute_id -> earlier same-Share dispute
payable_shares 1 -- 0..1 open_disputes         protected current-Open constraint index
disputes 1 -- 0..1 dispute_lifecycle_events    actor_id -> members; immutable terminal event
disputes 1 -- * dispute_responses             author_id -> members
expenses 1 -- * audit_events                  actor_id -> members; payment_id optional
expenses 1 -- * financial_adjustments         authorized_by -> members
financial_adjustments 1 -- * share_adjustments * -- 1 payable_shares
members 1 -- * idempotency_records            PK: (actor_id, request_key)
```

`share_balances` independently aggregates Payments/Decisions and adjustment lines
before joining them to Shares; it never joins their raw histories together.
`expense_viewers` is a View over expenses plus active group membership, or
original allocations for legacy expenses. It grants reads, not payment roles.
`schema_migrations` is maintained by `db.migrate`, which applies SQL files 001,
002, 003, 004 and 005 once under an advisory transaction lock. Setup invokes migration;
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

Prerequisite: Alex created Group 10 (`GroupHome.createGroup` -> `http.add_group`
-> `groups.create_group`) and invited existing accounts via `groups.invite`.
Sam accepted via `GroupHome` -> POST `/api/groups/10/join` -> `groups.join`.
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
confirmed totals/status and returns history. `ShareView` formats cents with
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
Shares stay unchanged. Later receipts 1300/200 may settle Share 70, but neither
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

When proposals are introduced, terminal actions must cancel unexecuted proposals
in this same transaction while preserving all history. No proposal storage or
API exists in this delivery. Executed waivers remain unchanged by closing.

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
- **Selected versus URL:** `selected` disappears on document reload;
  `?expense=50` survives. `requestedExpense` is captured once initially;
  `openLedger` updates the URL after successful scope checking using replaceState.
  This prevents a same-named bill from reappearing under an old ID after refresh.
  Pages restore data through foreground/focus/pageshow events and a visible-page
  12-second poll. Other document navigation creates fresh React page state.
- **Report versus receipt:** REPORTED does not reduce balance; CONFIRMED does;
  REJECTED preserves the original report/reason and permits a corrected report.
  A click, browser return or return-dialog display creates no report or receipt.
  `PaymentReturn.confirmReport` creates a report only after the explicit button.
- **Cash, waiver, balance and claim:** after Payment 90, Sam owes 2000 and
  originally claimed 500. Waiver 120 reduces remaining to 1500 without changing
  1000 cash. A later 1300 receipt (Payment 91) leaves 200; a final 200 receipt
  (Payment 92) leaves zero: 2500 cash + 500 waived = original 3000. Dispute 100
  still records 500. Without explicit closure it stays Open and accepts authorized
  replies; following workflow 6, Disputes 100/140 stay Resolved/Withdrawn and
  read-only instead. Casey/Jordan keep Expense 50 OPEN at 6000. No current dispute
  coverage or voting is computed. Closure is independent of financial settlement.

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
| `selected`, `requestedExpense`, `?expense=` | `Ledger.openLedger` -> scope check -> replaceState -> initial Effect/refresh |
| `debtor_id`, `recipient_id` | Share row -> `authorize_share/authorize_payment` or dispute authorization helpers |
| `outstanding_minor`, `confirmed_minor` | `share_balances` -> `ledger.expense_detail/share_status` -> `ShareView` |
| `waived_minor`, `delta_minor`, `waivers` | migration 004 -> `adjustments.waive/attach_history` -> View / `ShareView`; never infer cash from remaining |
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
`frontend/tests/dispute-lifecycle.spec.ts`. Voting, redistribution, reminders and
exit are not implemented. The roadmap remains five product slices.
