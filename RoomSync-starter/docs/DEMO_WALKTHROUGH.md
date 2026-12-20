# RoomSync integrated local demo: Slices 1-5

> Navigation update (2026-12-19): use [the current connected product walkthrough](PRODUCT_EXPERIENCE_DELIVERY.md). The historical steps below retain business examples; combined-page forms and generic notification entry names have been superseded by dedicated Home/Groups/Inbox/History and Share/Resolution views.

Use synthetic expenses and the existing four accounts: Alex, Sam, Casey, Jordan.
This is a new acceptance group, separate from any existing food expense. IDs in
URLs are generated; never substitute a same-named bill. No real funds or provider
are involved. The automated equivalent creates fresh isolated data in
`frontend/tests/complete-mvp.spec.ts`; it never overwrites development records.

## Launch on Windows

Stop the existing Uvicorn process with Ctrl+C. Keep the existing PostgreSQL
container/volume/password. From the application directory containing AGENTS.md,
compose.yaml, .env and .venv, run in a fresh PowerShell terminal:

```powershell
if (-not (Test-Path .env)) { throw 'Use the existing configured RoomSync application directory.' }
Get-Content .env | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.*)$') {
    Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2]
  }
}
npm.cmd --prefix frontend run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
.\.venv\Scripts\python.exe -m roomsync.setup
if ($LASTEXITCODE -ne 0) { throw 'Setup failed; inspect the error before starting the server.' }
.\.venv\Scripts\python.exe -m uvicorn roomsync.http:create_app --factory --host 127.0.0.1 --port 8000
```

Setup appends migrations 006-008 and checks existing account credentials without
resetting them. All four configured passwords must be distinct non-example
values, 12-256 characters; view them in the corresponding local
ROOMSYNC_ALEX_PASSWORD / SAM_PASSWORD / CASEY_PASSWORD / JORDAN_PASSWORD variables.
Do not paste them into reports. If an initialized account does not match, stop
and diagnose it rather than resetting credentials. Existing actual DB port and
password remain in local configuration; do not recreate a database to fix a port.

Open http://127.0.0.1:8000 in four independent browser profiles/private sessions.
The notification worker runs with the web app, every 30 seconds; the normal page
poll remains 12 seconds. In a second configured terminal, the optional command
below performs one durable delivery pass without touching financial balances:

```powershell
.\.venv\Scripts\python.exe -m roomsync.reminders --once
```

Load the same environment in that second terminal first. No email, SMS or OS
push is sent. ROOMSYNC_REMINDER_WORKER=0 disables the web worker if deliberately
using a separate local CLI; it is enabled by default without changing .env.

## Navigation for the current interface

An Expense initially opens a compact overview. Select View <member>'s share to
open its payments, waiver/date history and settlement actions. Select Resolution
workspace to open/review an issue; submitting a Dispute automatically presents
this linked context. Select Choose recipient waiver for the waiver steps, or
Prepare redistribution proposal, enter the exact changes, review the preview,
check the acknowledgement and confirm Publish for voting. Proposals are in this
same workspace. Expand supporting discussion/history when needed.

Use Back to expense overview to switch members, create another Expense, invite
or exit. Full Expense activity is expandable in detail. Existing notification
links may open the overview; Important actions leads to the correct resolution.
Each group/history URL preserves Expense/Share identity across reload. These UI
steps do not change any expected amounts or permissions in the walkthrough below.

## 1. Identity, invitations and original expense

1. Sign in separately as alex/sam/casey/jordan. Alex creates a fresh group named
   `Integrated acceptance`. Alex invites each other account by username; each
   accepts from home. The group roster contains four active members.
2. Sam opens that group and posts `Integrated food $100`: total 100.00, select
   all four, Payer covers remainder. Preview and saved allocations are $25 each,
   including Sam. Sam is recipient; Alex, Casey and Jordan each owe $25.
   Expense is Open with $75 total outstanding.
3. Alex reports $10: still owes $25, total still $75. Sam confirms $10: Alex owes
   $15, total $65. Alex reports $8: still $15/$65. Sam confirms $8: Alex has
   $18 Confirmed cash, $7 remaining; Casey/Jordan each $25; total $57.
   Reports and decisions are separate history rows. Mock link clicks/returns do
   not reduce balances. If using Go to payment, choose Later on the return prompt
   once to verify no report is created, then explicitly report the simulated sum.

## 2. Discussion, waiver and historical threads

4. Alex opens a $5 dispute on the $7 remainder. Sam adds two explanations.
   Original claim is $5, opening balance $7, current balance $7. No money changes.
5. Sam waives $3 with a reason in Alex's Share panel. Alex now shows Original
   $25, Confirmed cash $18, Waiver $3, Remaining $4. Group total $54; other
   Shares remain $25. The original $5 claim stays Open with both responses.
6. Alex selects Resolve: Cancel once, verify unchanged Open; then confirm
   acceptance at $4. Reload: Resolved/read-only, actor/time, original $5 and
   responses retained. Alex opens a linked $4 thread and Withdraws it; reload
   shows both closed histories. Alex opens a third linked $4 thread, still Open.

## 3. Proposal, public vote and individual financial consent

7. Sam publishes a proposal on that third thread: Alex change `-2.00`, Casey
   `1.00`, Jordan `1.00`. Reason explains the exact transfer of obligation.
   Recipient is Sam. No allocation/cash/waiver changes. Electorate is the four
   active accounts, threshold three affirmative votes.
8. Alex, Sam and Casey vote YES. Leave any "YES also consents" checkbox unchecked
   for this demonstration. Vote result becomes APPROVED; proposal stays ACTIVE;
   balances remain Alex $4, Casey/Jordan $25, total $54. Jordan cannot change a
   now-final vote result but still decides their own required consent.
9. Alex separately accepts the exact resolution terms. Casey explicitly accepts
   $1 additional debt to Sam; still no execution until Jordan also accepts their
   own $1. Jordan's final consent executes immediately, once:

| Share | Original | Confirmed cash | Waiver | Net redistribution | Remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| Alex -> Sam | $25 | $18 | $3 | -$2 | $2 |
| Casey -> Sam | $25 | $0 | $0 | +$1 | $26 |
| Jordan -> Sam | $25 | $0 | $0 | +$1 | $26 |

Expense remains Open at $54. Original allocations remain $25 each. Proposal is
EXECUTED; votes/consents/author decision and financial adjustment history remain
visible. The third dispute stays Open until Alex explicitly closes it. An
informed affirmative vote can alternatively record the exact personal consent;
ordinary YES, missing consent and refusal must never impose debt.

## 4. Due date, suppression, delivered reminder and extension

10. While the third thread is Open, Sam sets Alex's due date to yesterday with a
    reason. A DUE_DATE_CHANGED operational notice is allowed, but no COLLECTION
    reminder is delivered for that disputed Share, even with a worker pass.
11. Alex Resolves the third thread at $2. Sam can save yesterday's date again
    with a new reason to schedule an immediate acceptance check. Within one web
    worker pass, or after the optional --once command, Alex's private Notifications
    page shows one COLLECTION notice linking the exact original group/expense.
    Inbox GET/Refresh itself creates nothing. Mark it read; another account
    cannot mark Alex's notice. No second collection notice within 24 hours.
12. Alex requests a date ten days in the future, with a reason. Balance stays
    $2; collection is paused while pending. Sam approves with a reason. Date
    history and extension decision are visible, next collection is rescheduled
    to that future date subject to the 24-hour cooldown. Cash remains $18.
    In a separate request for a date later than the newly approved date, Reject
    must retain the prior due date and refusal
    reason, allowing a corrected later request. No time change is a payment.

Defaults are MVP assumptions: seven days, recipient-owned dates, private in-app
opt-out collection, whole-Share dispute suppression and no collection while
absent. Delivery requires the app or CLI to run. Suppressed jobs retry within
about a minute, so after simply closing a thread allow a worker/poll interval;
the explicit date save above avoids waiting on that retry slot.

## 5. Pending actions, immediate exit, historical settlement and export

13. Alex opens a fourth $1 thread against the $2 remainder. Sam proposes Alex
    `-1.00`, Casey `0.50`, Jordan `0.50`. Alex and Sam vote YES only. It is still
    pending at two/three yes, with no new personal consents or money changes.
    Notifications shows distinct VOTE/CONSENT/ACCEPTANCE pending actions; worker
    reminders are private and bounded per action, separate from collection.
14. Before Casey exits, Sam also posts `Unrelated to Casey`, selecting only Sam,
    Alex and Jordan. Casey can initially view it as an active observer. Keep the
    URL for the access check. Then Casey clicks Exit group and confirms.
    Exit succeeds immediately despite the $26 owed. The unexecuted proposal is
    CANCELLED, retains both votes, and the first executed proposal is unchanged.
    Original food total stays $54. Other active members receive an exit notice.
15. Casey opens Historical expenses. The original food bill is readable;
    `Unrelated to Casey` is absent. Group page/roster and new expenses posted
    after departure are unavailable. Using a saved URL grants no extra rights.
    Casey may report $5 on their own original Share: still owes $26. Sam
    confirms: Casey cash $5, remaining $21; original food total is now $49.
    Casey cannot open new group disputes/proposals/votes while absent.
16. Casey downloads Export expense JSON or Export history JSON. Verify the
    original food allocations, payments, waiver, dispute and proposal histories.
    Unrelated old/new records, credentials, tokens, retry keys and payment URLs
    are absent. Other legitimately owned history may also be present.
17. Casey cannot rejoin just by opening the old address. Alex sends a new
    invitation; Casey accepts. Membership becomes active under the same account;
    the original Share ID and $21 remain. Group-wide active visibility resumes,
    including expenses posted while absent. The cancelled proposal never revives.

Final original-food balances: Alex $2, Casey $21, Jordan $26, total $49, Open.
Cash total is $23, waiver $3, net redistribution sums to zero. Optionally report
and confirm the remaining $2/$21/$26: all Shares and Expense become Settled at
$0. Cash then totals $72 and waiver $3 against the original $75 payable total.
Any still-Open dispute remains accessible until debtor explicitly closes it.

## Review index and limits

- Product/defaults: [PRD](PRD.md); data/locks/worker/access: [DESIGN](DESIGN.md).
- Concrete technical IDs/call chains: [CODE_REVIEW_MAP](CODE_REVIEW_MAP.md).
- Independent expected outcomes/tests: [TEST_PLAN](TEST_PLAN.md).
- Slice technology/decision/commit index: [ENGINEERING_PROGRESS](ENGINEERING_PROGRESS.md).

No real provider, refund/reversal, original expense rewrite, account deletion,
external notifications or empty-group recovery is claimed. A group with no
active member and no valid invitation has no automatic membership recovery;
original historical settlement rights remain. The creator
is not automatically replaced; an active member may invite the original creator
back. Rejoining needs authorization and never duplicates financial records.


## Focused UX acceptance with four independent profiles

1. Use four separate browser profiles, not four tabs sharing one Session. Jordan
   creates a fresh group and invites Alex, Sam and Casey; all accept. Sam posts a
   fresh $100 expense split four ways. Alex reports $18 and Sam confirms: Alex
   owes $7, Casey/Jordan $25 each, total $57.
2. On the overview, verify compact allocations/remaining/status and no expanded
   report/dispute/date/history forms. Select View Alex's share -> Resolution
   workspace. Alex opens a $5 dispute; context appears without any Proposal/vote.
3. As Alex, select Prepare redistribution proposal. Enter Alex -5.00, Casey
   +2.50, Jordan +2.50 and a reason. Preview, reload and navigate back/forward:
   draft survives and balances stay $7/$25/$25. Review affected members, check the
   acknowledgement and explicitly confirm Publish.
4. Sam votes NO; Alex, Casey and Jordan vote YES. Group approval is final but
   changes no money. Alex accepts the exact resolution; Casey and Jordan each
   explicitly consent. Execution gives $2/$27.50/$27.50, total $57; cash stays
   $18. Jordan's creator status grants no extra financial operation.
5. In another fresh expense with the same $18-confirmed/$7-remaining setup,
   open a $5 dispute and choose Recipient waiver as Sam. Waive $5 with a reason:
   Alex remaining $2, cash $18, waiver $5, original claim $5 and Open. A final $2
   report/confirmation settles only Alex (cash $20); reload the workspace and
   add an authorized response. Other unpaid Shares keep the Expense Open.
6. Repeat navigation on 390 x 844. Also open an existing old expense: its original
   IDs/history remain, and the workspace is derived without rebuilding records.
   A nonmember's deep link must reveal no content. Private legacy bills remain
   two-party and have no group redistribution option.
