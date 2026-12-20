# RoomSync — Product Requirements v0.2

Status: Product baseline and future roadmap, **not** authorization to implement unapproved features or ship real payments.
Owner: Product owner (user). Updated: 2026-12-15.

| Requirement status | Meaning |
| --- | --- |
| Confirmed | A product rule explicitly agreed upon; not necessarily delivered or authorized for development in the current task. |
| Implemented | A capability delivered and tested through the named slice. Delegated MVP defaults are explicitly labelled as assumptions; future extensions are not included. |
| Proposed | A suggested workflow or policy requiring owner approval before implementation. |
| Open | An unresolved decision. Engineering must not invent an answer. |

Deferred means intentionally outside the current delivery, not another approval
status. Mixed topics identify implemented behavior and future decisions
separately. The roadmap uses five product slices. The integrated local MVP now covers Slices 1-5: discussion, waivers,
historical disputes, group proposals, explicit consent, redistribution, private
in-app reminders, extensions, immediate exit, bounded history and JSON export. Earlier A/B delivery labels below identify historical baselines;
they do not introduce additional product milestones.

## 1. Purpose and boundaries

RoomSync is a small-group shared-expense ledger and communication tool. It helps friends/roommates record expenses, calculate shares, discuss and vote on disputes, track voluntary settlement, and preserve trustworthy **operation history**. It aims to reduce awkwardness around asking for repayment. It does NOT adjudicate the truth of user claims, enforce debt collection, hold or transfer funds, or manage anyone's financial obligations. An unmodified record proves what was submitted to the service, **not** that an underlying real-world payment happened.

## 2. Product principles (agreed)

- Authorized participants may post expenses immediately, without every other person approving the post first.
- Affected people can contest an expense. Their dissent and the group's decision can coexist, with full relevant history preserved. Group approval alone is neither a judicial finding nor personal acceptance of additional debt; an informed vote can separately record the voter's explicit consent under the conditions below.
- Unresolved disputed obligations do not receive ordinary automated collection reminders or penalties. The MVP conservatively pauses collection reminders for the entire Share while an Open dispute exists.
- Users can exit immediately even with outstanding/disputed amounts. Exit doesn't erase historical participation, force debt reassignment or grant access to unrelated future group activity.
- Append corrections rather than silently overwriting original expense, dispute, vote or settlement history. Apply least-privilege access to sensitive information.
- External payment handoff only for the first production version (Level 2): RoomSync does not handle funds; opening or returning from a third-party link **never** proves payment.
- Users, not the platform, resolve real-world disagreement and choose whether to cooperate again.
- **Confirmed — Individual financial consent.** A group vote alone cannot impose additional debt. Every member assigned an increased obligation must explicitly accept their exact increase before execution. An affirmative vote may also serve as personal consent only if the additional amount, recipient, and consent meaning are clearly disclosed. Changed financial terms require renewed consent.
- **Confirmed — Recipient waiver.** Only the designated recipient can authorize giving up money owed to them. No group vote is required, and nobody else's debt may increase. Being group creator or expense author grants no waiver authority over money owed to another recipient. A waiver is an adjustment, never a cash receipt.
- **Confirmed — Original allocation versus adjustment.** Original Expense Allocations and financial history remain immutable. Later authorized waivers or redistributions append linked records. The original PAYER/EVEN rounding policies do not determine dispute-resolution adjustments.

## 3. Twelve tracked decisions (the source-of-truth checklist)

Each row is a requirement topic. Status uses the definitions above; a future
principle being Confirmed does not mean its workflow is Implemented.

| ID | Topic | Decision / boundary | Status | Target |
|---|---|---|---|---|
| R01 | Payment and settlement status | Each payable share has its own outstanding balance and settlement status. Reports and external clicks do not settle it. Settled means zero effective balance from confirmed receipts and authorized adjustments; an Expense is Settled only when every valid share is Settled. Cash, waivers and redistribution remain distinct. Financial settlement never automatically closes an Open dispute. | Implemented receipts, waivers, redistribution and independent dispute lifecycle | Slice 1 / 2 / 3 |
| R02 | Partial payments | A payable share supports sequential partial reports, with at most one pending report. Report amounts are positive integer cents no greater than the remaining balance. Reports and external-link returns leave the balance unchanged. The designated recipient confirms the exact reported amount or rejects with a reason. Each confirmed receipt reduces the remaining balance. Settled shares reject new reports. This applies to legacy and group expenses. | Implemented | Slice 2B |
| R03 | Amount changes | Preserve original expense, allocations and each amendment; notify affected members before paying where possible. Never mutate original financial facts in place; correction is a linked adjustment/version. Waivers do not implement the entire amendment or reversal workflow. | Implemented immutability; Confirmed correction principle; general correction rules Open | Existing slices / 3B / later refinement |
| R04 | Multiple payers and splits | Slice 1 uses one payer and a two-person equal split. Slice 2A supports one payer, group expenses, selected participants, and PAYER/EVEN equal-split remainder policies. These original rounding policies are unrelated to dispute adjustments. Multiple original payers and additional split types remain Open. | Implemented through 2A; additional split types Open | Slice 1 / 2A |
| R05 | Identity and authorization | Session authentication identifies the actor. Server-side membership, resource visibility and financial-role checks authorize operations. Only the intended recipient can attest receipt. No participant may impersonate another or modify another user's payment status. | Implemented for existing operations; future operations need separate authorization design | All slices |
| R06 | External payment links | Use a prevalidated receiver-configured Level 2 link. Opening it is not verification. No card/bank credentials stored, no real funds handled, and no merchant checkout assumed for consumer P2P. PayPal.Me is only a candidate, not an approved integration. | Implemented using mock links only; live provider and URL policy Open | Slice 1 onward |
| R07 | Duplicate/cancel/reversal | Don't double-count retries, confirmations or concurrent actions. Future adjustments and related proposal transitions must be atomic, auditable and idempotent. Refunds and reversal of incorrectly executed waivers are outside 3B. Preserve original facts; any later reversal needs a separate approved correction policy. | Implemented retries/concurrency for existing writes; Confirmed invariant and 3B exclusion | All slices |
| R08 | Acceptance criteria | Each slice requires functioning frontend, API and persistent database, audit history, and tests covering calculations, authorization, transitions, retries and concurrency. No live transfer required for test. | Confirmed acceptance bar; Implemented for the delivered Slices 1-5 MVP | All slices |
| R09 | Disputed balances | Filing/responding/withdrawing does not change balance. Show current balance separately from original claim. Recipient waivers allow positive partial reductions within current outstanding, without closing a thread. Debtor-controlled Resolve/Withdraw is independent of settlement; closed threads are read-only, and positive-balance shares may open a linked successor with at most one Open thread. The MVP pauses collection for the whole Share while a thread is Open; no current disputed-coverage amount is calculated. | Implemented discussion, recipient waiver and lifecycle | Slice 3 / 4 |
| R10 | Appeal/voting | Only debtor or recipient publishes a proposal. First delivery redistributes only existing Shares of the same Expense and Recipient. Fix active voters/strict majority at publication; latest valid public vote counts. Final failure is yes_votes + not_yet_voted < required_yes_votes. Final results lock immediately; changes before then remain in history. Group approval, personal consent and author acceptance remain distinct. No automatic expiry or nonresponse-as-consent. | Implemented with separate vote, consent, acceptance and execution records | Slice 3 |
| R11 | Due dates, reminders and extensions | Coordinate repayment with controlled, user-selectable reminders and extension requests. No ordinary automated collection reminders for unresolved disputed obligations, harassment or automatic penalties. MVP uses recipient-owned dates, seven-day default, persistent private in-app delivery and whole-Share Open-dispute suppression under delegated assumptions; advanced channels/schedules remain Open. | Implemented in-app MVP; defaults below are delegated assumptions; external channels and advanced schedules remain Open | Slice 4 |
| R12 | Exit/history | Immediate exit; notify affected members of relevant membership changes; preserve relevant old records and enable export, but disallow unrelated post-exit content. No debt cancellation or reassignment. Historical read and write permissions must be defined separately. | Implemented conservative exit/history/rejoin/JSON MVP; broader retention, recovery and deletion policy remain Open | Slice 5 |

## 4. Development roadmap and slice requirements

| Slice | Deliverable | Requirement status / delivery |
| --- | --- | --- |
| Slice 1 | Two-user equal split, external handoff, report/confirm/reject and audit | Implemented |
| Slice 2 | Groups, invitations, selected participants, equal splitting, partial payments and return-flow drafts/prompt | Implemented |
| Slice 3 | Disputes, responses, recipient waivers, debtor Resolve/Withdraw and historical threads, proposals, voting and individually consented redistribution | Implemented: discussion, waiver, lifecycle, proposals, fixed voting, consent, acceptance and redistribution |
| Slice 4 | Due dates, reminders and extensions | Implemented in-app due dates, reminders and recipient-decided extensions; assumed defaults below |
| Slice 5 | Immediate exit, historical access, rejoining and export | Implemented immediate exit, direct historical access, authorized rejoin and JSON export |

Cross-expense balance aggregation remains an independent candidate task.
Listing multiple expenses does not mean aggregation is implemented.

### Slice 1 (Implemented)

- Two Session-authenticated test users share a USD expense with one original payer. Total must be positive integer cents. The debtor owes floor(total / 2); the payer absorbs an odd extra cent. A $0.01 expense is valid, creates no zero-value Payable Share, and is financially Settled.
- A Payable Share records an obligation to another member, not every participant's consumption allocation. Both original participants can view the expense even when no share exists.
- Only the debtor reports payment and gets the eligible mock link. Only the recipient confirms or rejects. Reports/returns never reduce balance. Confirmation must match the report; rejection needs a reason and preserves history without reducing balance.
- Financial facts, audit events and idempotency result commit together. Same-key safe retries return the original result; conflicting reuse and duplicate/concurrent reports or decisions cannot double-count. Server authorization precedes replay; modifying requests require the configured Origin.
- Unsupported amendment, deletion, cancellation and reversal operations are rejected. The original full-balance report restriction is superseded by Slice 2B.

### Slice 2A — first delivery (Implemented)

- Any signed-in user can create a group. Only the creator invites existing accounts by username. Invitees become active members after accepting.
- An active member can post an expense as its sole original payer. The payer is selected by default and always participates. The payer can select active members individually or select all and deselect individual members. At least two people are required. The form previews the participant count and each allocation before posting. Posting fixes the participant list and allocations.
- Active members can read all expenses in their group, including those posted before they joined. They can see allocations, balances, settlement status, payment reports, rejection reasons, and activity. Pending invitees and outsiders have no group ledger access. Existing two-person expenses remain private to their original participants.
- Only the debtor reports a payment for a Payable Share. Only its designated recipient confirms or rejects it. Rejecting a report requires a reason visible to the group. Only the debtor gets the mock payment link. Reports originally covered the full outstanding balance in 2A; Slice 2B supersedes that restriction for current legacy and group shares.
- When an equal split leaves a remainder, the payer selects a policy. The default assigns all leftover cents to the original payer. The even distribution policy assigns at most one extra cent per person, starting with the original payer and then by ascending member ID. The server calculates and saves the policy and allocations. Zero-cent allocations create no Payable Share.
- Slice 2B covers partial payments. Multi-expense balance aggregation is scheduled separately.
- Preserve old expense IDs, allocations, balances, reports, decisions and audit history on upgrade; old pending reports remain processable. Group membership, Expense Allocation and Settlement Obligation remain distinct.
- Home lists groups, invitations and Historical expenses. `/groups/<groupId>` owns that group's actions and ledger; `/history` owns private legacy expenses. Direct links, reload and browser back preserve scope, never authorization by URL alone.
- Details distinguish payer, total paid, all allocations including payer, and outstanding total. Form states at least two people including payer. Group title identifies the New expense/View expenses shortcuts on desktop and narrow screens.
- Successful actions update the actor's view immediately. Foreground/focus restoration and the visible-page 12-second poll refresh other sessions while preserving selection and unfinished description, amount, participant and remainder choices.
- PAYER (default) assigns all remaining cents to the payer; EVEN assigns at most one extra cent each, payer first then ascending stable member ID. Only a nonzero remainder shows policy controls. Allocations sum exactly to total. These original rounding rules are unrelated to later dispute adjustments.

### Slice 2B (Implemented)

- Each report belongs to one expense's Payable Share. Default its amount to the full remaining balance and allow a smaller positive amount. Keep at most one pending report per share. Rejecting it preserves the original and permits a corrected report. Explain that money already sent does not need to be sent again.
- Before opening a mock payment link, preserve the account, group, expense, share, amount and operation key. On return, read the current authorized expense state, then ask whether that exact amount was sent. Only an explicit confirmation creates a report. Later retains the draft. Each external jump prompts automatically at most once.
- A pending report, a settled share, or an amount above the latest balance requires reviewing the current state before reporting. Returning or retrying never duplicates a receipt. A lost response uses the original request key, while a subsequent intentional payment gets a new key.
- Existing records and pending full-payment reports remain valid. History shows each report's amount, time and confirmation/rejection; financial progress and pending-report state remain distinguishable. Refunds, reversals, live providers and aggregation remain separate work; discussion was added in 3A.

### Slice 3A (Implemented)

- A dispute belongs to one Payable Share. Only its debtor can open it, with positive integer cents no greater than the outstanding balance read under the same Share lock used by payments. There is at most one thread per share. Preserve the original amount, reason, author, timestamp and outstanding balance at opening.
- The full thread is visible to the expense's authorized viewers: active group members for a group expense, or only the original two participants for a legacy expense. Tell the author about this visibility before submission. Only the share's debtor and recipient can append responses, and both still require expense access.
- Threads remain OPEN in this delivery. A settled share rejects new disputes, but an existing thread remains readable and accepts authorized responses. Original statements and responses cannot be overwritten or deleted.
- Opening or responding does not reduce the ledger balance, block payment operations, or resolve dissent. Show the current balance separately from the original claimed amount. After a $5 claim at a $20 balance and another confirmed $18 receipt, show a $2 current balance and a $5 claim at opening. Do not calculate a current disputed coverage amount in 3A.
- Historical 3A boundary: proposals, voting, adjustments, closure and reminders were not delivered by 3A itself. The integrated Slice 3/4 sections below now define their delivered behavior; 3A did not infer those policies.
- A pending report does not prevent opening a dispute. Statement, audit and idempotency result commit together; authorization precedes replay. Uncertain keys and drafts survive reload without duplicate writes.
- After settlement and full reload, existing threads and all responses remain visible and writable by the authorized parties. Selecting an expense synchronizes `?expense=<id>` so reload restores that exact record, including among same-named expenses. One receipt with two responses must still count the receipt once.

These describe the delivered 3A baseline. The current Slice 3 lifecycle below replaces
its one-thread-per-share lifetime restriction with one Open thread at a time and
adds explicit debtor closure. Financial settlement alone still does not close an
Open thread or stop authorized responses. The always-Open and lifetime-one-thread
restrictions are superseded by explicit debtor closure and linked history.

### Slice 3 — resolution and financial adjustments

**Confirmed product rules; the local MVP implements waiver, lifecycle,
proposals, voting, explicit consent, author acceptance and redistribution.** Waiver and redistribution are separate paths.
Neither establishes the factual truth of a claim or erases individual dissent.

Shared example: Sam paid $100 for four people, originally $25 each. Alex has
$18 confirmed, $7 outstanding and an original $5 claim. All original allocations,
receipts, claims and discussion remain immutable in both alternative paths below.

#### Recipient-authorized waiver — Implemented in Slice 3

**Confirmed**

- Only the designated recipient authorizes waiving a positive amount of their own outstanding receivable. Partial waivers are allowed. No waiver may exceed the current outstanding balance; zero-balance shares cannot be waived. No group vote is required and nobody else's obligation may increase. Group creator/author status does not substitute for recipient authority.
- A waiver is never a confirmed cash payment. Preserve a linked adjustment identifying author, share, amount, reason and time, separately from receipts. Original expense, allocations, payment, dispute and adjustment history remain immutable. No negative effective balance or silent historical edit is permitted.
- Example: Sam waives $5; Alex's $7 becomes $2, confirmed cash stays $18, and Casey/Jordan's obligations do not change. An authorized adjustment may eventually bring effective balance to zero under R01 without fabricating a receipt or erasing dissent.
- A partial waiver never automatically resolves an Open dispute. Only the debtor may explicitly accept the recorded resolution and close it, whether or not the share is fully Settled. Settlement and resolution are independent.
- If an associated unexecuted group proposal is active when the recipient executes a waiver, atomically mark it `Superseded` with the waiver and preserve all votes/consents. It cannot later execute stale terms.
- Refunds and reversal of incorrectly executed waivers are excluded from Slice 3B.

**Recipient waiver delivery:** Waiver supports group and private legacy shares,
with or without a dispute. Show Confirmed cash, Waiver and Remaining separately.
Waiver does not itself close a dispute. It atomically supersedes unexecuted
proposals affecting that Share. Already executed adjustments remain immutable.

**Proposed interaction, subject to the Confirmed rules above**

Recipient reviews the thread, previews the precise reduction/result and explicitly
confirms. Server rechecks authorization/latest balance and records adjustment,
audit and retry result atomically. If financial state changes after preview,
require fresh review rather than silently execute stale terms. A recorded
resolution action is separate and belongs to the debtor; do not combine recipient
waiver authorization with debtor acceptance.

#### Dispute lifecycle — Implemented in Slice 3

- A thread is `Open`, `Resolved` or `Withdrawn`. Only its debtor may explicitly accept a recorded outcome and resolve it, or withdraw it. A withdrawal changes no financial balance.
- Resolved and Withdrawn threads are read-only, cannot reopen, and retain original claims, replies, decisions, timestamps and adjustments under the approved access rules.
- At most one Open thread per Payable Share. After closure, a share with positive outstanding balance may receive another thread linked to the previous one. Closing and creating a new thread must not overwrite the earlier thread.
- Withdrawing an Open thread atomically cancels any associated unexecuted proposal and preserves its complete voting/consent history.
- Neither withdrawal nor resolution undoes an already executed adjustment. A zero balance still prevents a new dispute, but does not automatically close an existing Open thread.
- Resolving a thread also atomically cancels its associated unexecuted proposals, preserving all history. This cancellation is implemented in the same transaction as Resolve/Withdraw.
- Resolve explicitly confirms the current recorded outcome, including positive remaining balance. A changed outcome requires fresh review. Record the closing actor, time and outcome immutably. Neither closure action is a payment, waiver or reversal.

#### Group proposal, vote and individual consent — Implemented

**Confirmed**

- Only the dispute's debtor or designated recipient may create a formal financial redistribution proposal. It identifies exact financial changes, affected shares, recipients and all proposed additional obligations. Every authorized group member can view it and the named voting history.
- Redistribution requires group approval, explicit consent from every person assigned an increased obligation, and acceptance of the final resolution by the dispute author. Passing a vote with missing consent/acceptance changes no balances and is recorded separately from execution.
- Disclose exact amounts and actual debtor/recipient relationships, not only abstract allocation changes. An informed yes may also be personal consent only when the voter is explicitly told it accepts their disclosed increase. A general yes without disclosure or someone else's vote cannot supply that consent.
- Changed financial terms require renewed consent. A vote from someone without an increase creates no new personal obligation. Original allocations and all prior financial/discussion history remain preserved.
- The first redistribution delivery is limited to already-existing Payable Shares under the same Expense and the same Recipient. It does not create obligations for previously unrepresented members or move amounts across expenses/recipients.

Alternative to the waiver above, all obligation changes payable to Sam:

| Member | Proposed change | Result if authorized and executed |
| --- | --- | --- |
| Alex | -$5.00 | $7 becomes $2 |
| Casey | +$2.50 | $25 becomes $27.50 |
| Jordan | +$2.50 | $25 becomes $27.50 |
| Sam | $0.00 owed; remains recipient | No new debtor obligation |

Casey and Jordan must each consent to their own exact increase. The original
PAYER/EVEN policy does not select these amounts or authorize their execution.

#### Fixed electorate and voting — Confirmed

- Eligible voters are the active group members at publication, including any debtor, recipient or proposal author who is active. Fix that electorate and its majority threshold for this proposal. New members may view under existing access rules but cannot vote or change its threshold.
- Approval requires more than 50% of the fixed electorate: floor(N / 2) + 1 affirmative votes, hence three of four. Abstentions and nonresponses do not reduce the denominator or required yes count.
- Votes are public and attributed. Append every vote/change with identity and time; only the latest valid vote counts. Voters may change votes before the result becomes final.
- Reaching the approval threshold makes group approval final. Final failure is `yes_votes + not_yet_voted < required_yes_votes`. Lock either final result immediately; votes can change only beforehand, with every change retained. Ended/executed proposals accept no new votes; an approved vote cannot change while execution awaits consent.
- There is no automatic voting or proposal expiration, including no fixed 72-hour deadline. A proposal remains pending while its vote decision or required consent/acceptance is outstanding. Nonresponse is never acceptance or authorization.
- Only one active proposal per Open thread. Its author may withdraw an unexecuted proposal. Failed, withdrawn, cancelled and superseded proposals remain in history; a replacement may be published.
- If any electorate member exits while a proposal remains unexecuted, cancel it and preserve history. This is implemented in the Slice 5 exit transaction.

#### Consent, acceptance and execution — Confirmed

- Group approval alone never imposes additional debt. Each increased debtor must explicitly consent to the exact additional amount and recipient. An affirmative vote can also record this consent only with clear individual-impact disclosure and explicit acceptance meaning.
- The dispute author must accept final resolution terms. This acceptance is distinct from public group approval and cannot be supplied by other voters.
- Explicit refusal of a required individual consent prevents execution of the original proposal. Missing consent keeps it unexecuted, without treating silence as consent.
- Once group approval, all required personal consents, dispute-author acceptance, authorization and latest-balance checks succeed, execute immediately and atomically. Preserve a distinct executed adjustment and all decision/consent history. Do not leave a discretionary execution button after every requirement is satisfied.
- Never generate a negative outstanding balance, silently alter exact proposal amounts, rerun PAYER/EVEN or change original allocations. If changed financial state prevents approved execution, require a new proposal or a separately designed correction workflow; do not partially execute or silently resize it.
- Waiver Superseded and dispute-withdrawal Cancelled transitions occur in the same transaction as their triggering action. Already executed financial adjustments cannot be cancelled by later thread/proposal actions.

#### Proposal pending actions and reminders — Confirmed

- Publication creates a pending action for each eligible voter. Members with an incomplete vote or required consent action receive reminders no more frequently than once per 24 hours.
- Completing an action stops that action's reminders; an ended proposal stops all its reminders. Pending action, vote result, personal consent and financial execution remain distinguishable.
- Nonresponse never authorizes execution. Reminders create no automatic expiration or consent.
- Proposal-voting reminders are conceptually separate from debt-collection reminders. The integrated MVP uses the Slice 4 persistent in-app notification infrastructure without external delivery channels. The proposal reminder rules are delivered alongside Slice 3 pending actions and remain separate from collection.

#### Implementation and delegated MVP details

Migration 006 adds immutable proposal terms, fixed electorate, public votes,
personal consents, author acceptance and terminal events. A protected active
index enforces one active proposal per Open dispute. Group coordination and
ordered Share locks serialize execution, receipts, waiver, closure and exit.
The executed adjustment preserves exact terms; no negative balance or silent
resizing is permitted. New members never join an existing electorate.

**MVP assumptions under delegated implementation authority:** Include the
disputed Share in redistribution terms; all affected debtors must currently be
active members. Private legacy expenses retain waiver/discussion but have no
group electorate. A separately recorded consent survives a vote change; an
explicit refusal ends the original proposal. Author acceptance may be recorded
before group approval; execution waits for every condition. Execution does not
itself close the thread; the debtor separately Resolves/Withdraws. These details
were chosen for this MVP, not misrepresented as earlier product confirmations.

The three boundaries confirmed on 2026-12-14 remain unchanged: existing Shares
within one Expense/Recipient, the exact early-failure formula, and atomic
cancellation on Resolve. No additional recipient veto, expiry or imposition of
debt is introduced. Voting, consent and acceptance pending actions/reminders are
delivered privately in-app; no external delivery provider is authorized.

Acceptance evidence: TEST_PLAN P/N/E cases and the complete four-account browser
walkthrough. Cash, waiver and net redistribution are separately displayed and
exported; original allocations and individual discussion remain unchanged.

### Slice 4 — due dates, reminders and extensions

**Implemented local MVP. Confirmed safeguards remain unchanged; operational
defaults below are MVP assumptions authorized by the integrated-delivery request.**

- Each Share has a due instant, defaulting to seven days after original expense
  publication. The recipient may set another date with a reason. Store aware
  timestamps and append date history; display dates in the browser's local zone.
  Existing Shares retain their facts and receive the same derived default.
- The debtor requests a later future date with a reason. At most one request
  is pending per Share. Only the designated recipient approves/rejects, with a
  reason. Approval appends a decision and date event and reschedules the job in
  one transaction. Rejection preserves the due date and allows another request.
  No automatic acceptance or expiry. Settled Shares reject new requests.
- Private in-app collection reminders default on, with a per-user opt-out.
  Send at most once per Share per 24 hours, only when due and outstanding.
  Suppress the entire Share while any Open dispute, pending report or pending
  extension exists; do not calculate partial disputed coverage or freeze money.
  Suppress collection while its debtor is absent from the group.
- Vote, personal consent and author acceptance are separate pending actions.
  Each applicable incomplete action receives at most one reminder per 24 hours.
  Completed actions and ended proposals stop their jobs. No response is ever
  treated as consent, expiry or permission to impose debt.
- Persistent PostgreSQL jobs, immutable delivery records and read receipts power
  reminders. The app worker scans every 30 seconds; an optional local CLI can
  run once or continuously. Startup catches up once rather than sending a
  backlog of missed daily notices. Multiple workers cannot duplicate delivery.
  The server/CLI must be running for delivery; ordinary page GETs create no
  notifications. Existing 12-second page refresh displays delivered records.
- Due-date changes, extensions and notifications never change financial balance.
  Neutral wording, bounded frequency and resource-authorized deep links remain
  mandatory. No email/SMS, OS push, shaming, penalties or automatic global freeze.

**Still Open outside this MVP:** external channels, quiet hours, advanced
per-user schedules/caps, a defined current disputed-coverage calculation,
repeated-extension policy refinements and wider retention rules. A closing
dispute only removes the Open suppression; financial eligibility and the
24-hour cooldown still apply.

### Slice 5 — immediate exit, historical access and export

**Implemented conservative MVP. Exit/debt/history principles are Confirmed;
the detailed access and recovery defaults below are delegated MVP assumptions.**

- Active members may exit immediately, including the creator, with unpaid,
  pending or disputed amounts. Preserve membership events and identity, and
  change only the current membership projection. Do not cancel/reassign debt.
  Notify the remaining active members privately in-app.
- In the exit transaction, cancel every unexecuted proposal whose fixed
  electorate includes the departing user. Preserve terms, public votes and
  consents. Executed adjustments are unaffected; rejoining revives nothing.
- While absent, read only pre-exit expenses in which the user directly
  participated, including later settlement/discussion history relevant to those
  expenses. Deny previously visible but nonparticipated expenses and unrelated
  future content. Private legacy scope remains the original two accounts.
- Historical parties retain their original debtor/recipient permissions:
  report actual payments, confirm/reject receipts, waive their own receivables,
  request/decide extensions, and respond to or explicitly close existing Open
  threads. No new group expense, dispute, proposal or vote while absent.
  Resource-level API checks also apply to lists, activity, deep links and export.
- Rejoin only after a new authorized invitation and acceptance bound to that
  invitation's immutable event ID; stale acceptance cannot reactivate membership.
  Retain the same
  account, original records and Share IDs. Active membership restores the
  established group-wide visibility, including expenses posted during absence.
- Invitation authority remains with the active original creator. Any active
  member may invite the departed original creator back; this grants no
  unilateral financial powers or automatic ownership transfer. A group with
  no active members and no outstanding invitation has no automatic membership
  recovery; original historical settlement rights remain. Administrative
  recovery is a future product decision.
- Export authorized financial/discussion/date/proposal history as versioned
  JSON, per Expense or across the current historical ledger. No credentials,
  sessions, operation keys, payment URLs or unrelated group records are exported.
  Reading/exporting history creates no financial event.

**Still Open outside this MVP:** CSV and other formats, administrative recovery,
retention/redaction, account deletion and a broader former-member access policy.
No automatic deletion, successor or reassignment is introduced.

These are incremental releases of an integrated product, not permission to defer foundational protections needed in Slice 1.

## 5. Explicitly excluded from initial release

- Holding, routing, initiating, or verifying real P2P money movement from private accounts.
- Reading private WhatsApp groups or phone contacts automatically; a normal share link is enough initially.
- Automatically adjudicating claims, scoring morality, publishing shaming messages, compulsory repayment or transferring an ex-member's obligation to others.
- AI agents, complex credit limits and group-wide locking by default.

## 6. Post-MVP product decisions

The owner authorized completing the five-slice integrated MVP without routine
subfeature approvals. The documented due-date, scheduling, extension, historical
access and rejoin assumptions above are implemented under that delegation.
They are not retroactively labelled earlier Confirmed decisions.

Still require separate product work: real payment provider/URL policy, general
amendment/reversal/refund and mistaken-waiver correction, external notifications,
partial disputed coverage, account deletion/retention, empty-group recovery,
broader post-exit access, multiple original payers, additional split types and
cross-expense aggregation. None is silently included in this delivery.

## 7. Nonfunctional requirements

- Amounts represented in integer cents; preserve exact sums with deterministic remainder allocation.
- All money-state transitions server-side, authorized and atomic; append immutable audit events.
- Private group records require active group membership in the first Slice 2 delivery. Legacy two-person expenses require original participation. Access after exit is limited to relevant history.
- No unbounded reminders or imposed additional debt. Recipient-authorized waiver is an explicit adjustment, not permission to forge another person's payment, erase their dissent or mutate their history.
- Testable with synthetic data and mock payment links; initial version does not require live funds.

## 8. Consistency with the current repository

- [AGENTS](../AGENTS.md) remains the safety and code-review baseline. The owner's
  integrated-delivery instruction supersedes routine per-milestone approval
  pauses for this assignment; real payments and publication are not authorized.
- [DESIGN](DESIGN.md) describes additive migrations 001-008, independent cash/
  waiver/redistribution aggregates, group/Share coordination, persisted reminder
  delivery and direct-participation historical access. Earlier baseline sections
  are superseded explicitly by current integrated behavior.
- [TEST_PLAN](TEST_PLAN.md) preserves T/S2/B/A/W/L regressions and adds proposal,
  reminder, extension, exit, export, race and migration cases. T10 general
  correction remains Deferred; this does not exclude the implemented waivers
  or individually consented redistributions.
- [CODE_REVIEW_MAP](CODE_REVIEW_MAP.md) uses coherent fictional IDs and actual
  call chains. [ENGINEERING_PROGRESS](ENGINEERING_PROGRESS.md) indexes each slice,
  technical choices, assumptions, limitations, verification and local commits.
- There is no automatic proposal expiry, extra recipient veto, forced personal
  consent, current disputed-coverage field, live payment integration, or silent
  rewrite of original expense, payment, adjustment or discussion history.

## 9. Complete product experience (owner approved, 2026-12-19)

**Confirmed scope; implemented presentation, verification tracked separately in
[PRODUCT_EXPERIENCE_DELIVERY](PRODUCT_EXPERIENCE_DELIVERY.md).** This milestone
reorganizes the existing five slices; all financial and visibility requirements
above remain in force. Persistent Home, Groups, Inbox and History destinations
support invitation-first onboarding, a ledger-first group workspace, a dedicated
reviewable composer, and Expense Overview -> Share Detail -> Resolution hierarchy.
Personal position, exact reconciliation and role-specific next actions lead;
supporting history, preferences, exports and destructive membership settings are
secondary. Own shares retain the `You (Name)` identity cue.

Inbox separates open personal actions from read/unread updates and links to the
exact authorized Share/proposal decision. History filters do not expand access;
the full-history export is clearly labeled as all authorized history, even while
viewing one group. Resource IDs, old bookmarks, uncertain-operation recovery,
immutable history and current foreground refresh behavior remain supported.

**Reserved/Open:** live-user pilot and account operating policy, real providers,
cross-expense aggregation/netting, and general committed-record correction. The
UX milestone silently chooses none of these. It does not change original
allocation rounding, settlement, waiver, voting, individual consent, reminder
suppression or former-member rights.
