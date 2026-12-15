# RoomSync — Product Requirements v0.2

Status: Product baseline and future roadmap, **not** authorization to implement unapproved features or ship real payments.
Owner: Product owner (user). Updated: 2026-12-15.

| Requirement status | Meaning |
| --- | --- |
| Confirmed | A product rule explicitly agreed upon; not necessarily delivered or authorized for development in the current task. |
| Implemented | A Confirmed rule delivered and tested through the named slice. Future extensions are not included. |
| Proposed | A suggested workflow or policy requiring owner approval before implementation. |
| Open | An unresolved decision. Engineering must not invent an answer. |

Deferred means intentionally outside the current delivery, not another approval
status. Mixed topics identify implemented behavior and future decisions
separately. The roadmap uses five product slices. Current Slice 3 delivery
includes discussion, recipient waiver, debtor-controlled dispute lifecycle and
historical threads. Proposals, group voting, redistribution and reminders remain
future work. Earlier A/B delivery labels below identify historical baselines;
they do not introduce additional product milestones.

## 1. Purpose and boundaries

RoomSync is a small-group shared-expense ledger and communication tool. It helps friends/roommates record expenses, calculate shares, discuss and vote on disputes, track voluntary settlement, and preserve trustworthy **operation history**. It aims to reduce awkwardness around asking for repayment. It does NOT adjudicate the truth of user claims, enforce debt collection, hold or transfer funds, or manage anyone's financial obligations. An unmodified record proves what was submitted to the service, **not** that an underlying real-world payment happened.

## 2. Product principles (agreed)

- Authorized participants may post expenses immediately, without every other person approving the post first.
- Affected people can contest an expense. Their dissent and the group's decision can coexist, with full relevant history preserved. Group approval alone is neither a judicial finding nor personal acceptance of additional debt; an informed vote can separately record the voter's explicit consent under the conditions below.
- Unresolved disputed obligations do not receive ordinary automated collection reminders or penalties. The treatment of partially disputed balances remains Open for Slice 4.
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
| R01 | Payment and settlement status | Each payable share has its own outstanding balance and settlement status. Reports and external clicks do not settle it. Settled means zero effective balance from confirmed receipts and authorized adjustments; an Expense is Settled only when every valid share is Settled. Cash, waivers and future redistribution remain distinct. Financial settlement never automatically closes an Open dispute. | Implemented receipts, waivers and independent dispute lifecycle; redistribution Confirmed, not Implemented | Slice 1 / 2 / 3 |
| R02 | Partial payments | A payable share supports sequential partial reports, with at most one pending report. Report amounts are positive integer cents no greater than the remaining balance. Reports and external-link returns leave the balance unchanged. The designated recipient confirms the exact reported amount or rejects with a reason. Each confirmed receipt reduces the remaining balance. Settled shares reject new reports. This applies to legacy and group expenses. | Implemented | Slice 2B |
| R03 | Amount changes | Preserve original expense, allocations and each amendment; notify affected members before paying where possible. Never mutate original financial facts in place; correction is a linked adjustment/version. Waivers do not implement the entire amendment or reversal workflow. | Implemented immutability; Confirmed correction principle; general correction rules Open | Existing slices / 3B / later refinement |
| R04 | Multiple payers and splits | Slice 1 uses one payer and a two-person equal split. Slice 2A supports one payer, group expenses, selected participants, and PAYER/EVEN equal-split remainder policies. These original rounding policies are unrelated to dispute adjustments. Multiple original payers and additional split types remain Open. | Implemented through 2A; additional split types Open | Slice 1 / 2A |
| R05 | Identity and authorization | Session authentication identifies the actor. Server-side membership, resource visibility and financial-role checks authorize operations. Only the intended recipient can attest receipt. No participant may impersonate another or modify another user's payment status. | Implemented for existing operations; future operations need separate authorization design | All slices |
| R06 | External payment links | Use a prevalidated receiver-configured Level 2 link. Opening it is not verification. No card/bank credentials stored, no real funds handled, and no merchant checkout assumed for consumer P2P. PayPal.Me is only a candidate, not an approved integration. | Implemented using mock links only; live provider and URL policy Open | Slice 1 onward |
| R07 | Duplicate/cancel/reversal | Don't double-count retries, confirmations or concurrent actions. Future adjustments and related proposal transitions must be atomic, auditable and idempotent. Refunds and reversal of incorrectly executed waivers are outside 3B. Preserve original facts; any later reversal needs a separate approved correction policy. | Implemented retries/concurrency for existing writes; Confirmed invariant and 3B exclusion | All slices |
| R08 | Acceptance criteria | Each slice requires functioning frontend, API and persistent database, audit history, and tests covering calculations, authorization, transitions, retries and concurrency. No live transfer required for test. | Confirmed acceptance bar; Implemented for delivered Slice 3 features | All slices |
| R09 | Disputed balances | Filing/responding/withdrawing does not change balance. Show current balance separately from original claim. Recipient waivers allow positive partial reductions within current outstanding, without closing a thread. Debtor-controlled Resolve/Withdraw is independent of settlement; closed threads are read-only, and positive-balance shares may open a linked successor with at most one Open thread. Reminder pause granularity/current coverage remain Open for Slice 4. | Implemented discussion, recipient waiver and lifecycle | Slice 3 / 4 |
| R10 | Appeal/voting | Only debtor or recipient publishes a proposal. First delivery redistributes only existing Shares of the same Expense and Recipient. Fix active voters/strict majority at publication; latest valid public vote counts. Final failure is yes_votes + not_yet_voted < required_yes_votes. Final results lock immediately; changes before then remain in history. Group approval, personal consent and author acceptance remain distinct. No automatic expiry or nonresponse-as-consent. | Confirmed future Slice 3 rules; not Implemented | Slice 3 |
| R11 | Due dates, reminders and extensions | Coordinate repayment with controlled, user-selectable reminders and extension requests. No ordinary automated collection reminders for unresolved disputed obligations, harassment or automatic penalties. Due-date defaults, partial-dispute handling and notification mechanics need approval. Earlier three-/seven-day timing ideas remain candidates. | Confirmed goal and safeguards; workflow Proposed; details Open; not Implemented | Slice 4 |
| R12 | Exit/history | Immediate exit; notify affected members of relevant membership changes; preserve relevant old records and enable export, but disallow unrelated post-exit content. No debt cancellation or reassignment. Historical read and write permissions must be defined separately. | Confirmed principle and goals; mechanics Proposed/Open; not Implemented | Slice 5 |

## 4. Development roadmap and slice requirements

| Slice | Deliverable | Requirement status / delivery |
| --- | --- | --- |
| Slice 1 | Two-user equal split, external handoff, report/confirm/reject and audit | Implemented |
| Slice 2 | Groups, invitations, selected participants, equal splitting, partial payments and return-flow drafts/prompt | Implemented |
| Slice 3 | Disputes, responses, recipient waivers, debtor Resolve/Withdraw and historical threads; later proposals, voting and individually consented redistribution | Discussion, waiver and lifecycle Implemented; voting/redistribution/pending actions remain Confirmed future work |
| Slice 4 | Due dates, reminders and extensions | Confirmed goal; workflow Proposed/Open; not Implemented |
| Slice 5 | Immediate exit, historical access, rejoining and export | Confirmed exit/history/export goals; workflow Proposed/Open; not Implemented |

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
- Proposals, voting, adjustments, closure and reminder policies remain future work. The reminder pause granularity in R09/R11 must be settled before Slice 4, not inferred in 3A.
- A pending report does not prevent opening a dispute. Statement, audit and idempotency result commit together; authorization precedes replay. Uncertain keys and drafts survive reload without duplicate writes.
- After settlement and full reload, existing threads and all responses remain visible and writable by the authorized parties. Selecting an expense synchronizes `?expense=<id>` so reload restores that exact record, including among same-named expenses. One receipt with two responses must still count the receipt once.

These describe the delivered 3A baseline. The current Slice 3 lifecycle below replaces
its one-thread-per-share lifetime restriction with one Open thread at a time and
adds explicit debtor closure. Financial settlement alone still does not close an
Open thread or stop authorized responses. The always-Open and lifetime-one-thread
restrictions are superseded by explicit debtor closure and linked history.

### Slice 3 — resolution and financial adjustments

**Confirmed product rules. Waiver and dispute lifecycle are Implemented;
proposals, voting and redistribution remain future work.** Waiver and redistribution are separate paths.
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
Waiver does not itself close a dispute. Proposal storage, voting and reminders
are not added. Proposal superseding will be integrated when proposals arrive.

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
- Resolving a thread also atomically cancels its associated unexecuted proposals, preserving all history. This integration is Confirmed future work when proposals exist; no proposal schema or API is delivered now.
- Resolve explicitly confirms the current recorded outcome, including positive remaining balance. A changed outcome requires fresh review. Record the closing actor, time and outcome immutably. Neither closure action is a payment, waiver or reversal.

#### Remaining Slice 3 work — group proposal, vote and individual consent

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
- If any electorate member exits while a proposal remains unexecuted, cancel it and preserve history. This is a required integration rule for the future Slice 5 exit transaction, not implementation of exit in this task.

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
- Proposal-voting reminders are conceptually separate from debt-collection reminders. Reuse future Slice 4 notification infrastructure where practical, without inventing unapproved external delivery channels. The notification rules above belong to remaining Slice 3 proposal work; they are not deferred wholesale to Slice 4.

#### Technical design proposals and approved boundaries

**Proposed engineering approach:** Immutable proposal terms and append-only vote,
consent and transition events; mutable coordination projections may index current
state without replacing historical facts. Revalidate current permissions and
balances in the execution transaction and retain retry identity. Concrete schema,
API and UI choices are design proposals, not implemented capabilities.

The three former product gaps were Confirmed on 2026-12-14: existing Shares
within the same Expense/Recipient only; the explicit early-failure formula above;
and atomic cancellation of unexecuted proposals on debtor Resolve. Do not add
an extra recipient veto, broaden legacy visibility or execute a closed thread's
proposal. These future proposal rules are not implemented by waiver or lifecycle.
Pending actions/reminders do not select an external delivery channel. Delivery
details remain subject to review; no external channel is approved here.

#### Remaining acceptance — Confirmed future product outcomes

Waiver and lifecycle acceptance is delivered in TEST_PLAN W/L cases. Future
proposal acceptance must verify exact electorate/majority, public vote revisions,
individual consent and author acceptance, immediate all-or-nothing execution,
atomic supersede/cancel, no negative balance/duplicate execution, retained audit
and decision history, and 24-hour action-specific reminder suppression.
Use payment/waiver/vote/withdrawal/exit races and failure injection. Preserve old
expense IDs, allocations, receipts and 3A discussion on migration. These proposal/voting/reminder tests are not claimed delivered.

### Slice 4 — due dates, reminders and extensions

**Confirmed goals and safeguards; workflow Proposed/Open; not Implemented.**

**Due dates — Proposed:** Payer can provide a due date when publishing an expense
or obligation. Distinguish upcoming, due, overdue, disputed and settled information
without equating lateness with wrongdoing. A three-day default is a candidate
only. **Open:** optional/mandatory dates, expense/share scope, who sets or
negotiates dates, later changes and time zones.

**Reminders — Confirmed:** User-selectable communication aids with bounded
frequency and consent, not enforcement or automatic penalties. Unresolved
disputed obligations do not receive ordinary automated collection reminders.
No debt-shaming or automatic group-wide lock.

**Proposed:** Private nonjudgmental notices, an approaching-due-date notice,
controls to disable/reduce optional notices, and suppression of repeated debtor
notices while a payment report awaits review. Keep settings/delivery history
separate from financial facts. Earlier three-day timing, explanations for longer
extensions and enhanced notices after seven days remain unapproved candidates.
**Open:** channels, exact schedule/caps, opt-in/opt-out defaults, quiet hours,
personalized schedules and pending-report treatment. Reminder deep links must
check authorization to the exact group/expense; a link never grants access.

**Extensions — Confirmed goal; Proposed interaction:** Debtor requests more time
for a specific share with a proposed date and optional explanation; designated
recipient reviews; append request/decision history. A timing change must not
masquerade as a receipt or waiver. **Open:** who approves, automatic/explicit
approval, explanation rules, response deadlines, repeat requests and reminders
while pending.

**Partial disputes — Open:** Pause whole share or only a defined disputed portion;
calculate current coverage when receipts/waivers leave balance below original
claim; define pause/resume and relation to unresolved individual dissent versus
group outcome. 3A deliberately computes no current coverage. Do not treat the
unchanged original claim as current coverage or infer automatic closure.

### Slice 5 — immediate exit, historical access and export

**Confirmed principles and goals; mechanics Proposed/Open; not Implemented.**

**Exit — Confirmed:** Unpaid, pending or disputed records cannot block immediate
exit. Preserve participation and history; do not cancel/reassign debt, require
payment first or give the group a veto. Notify affected members of relevant
membership changes; channel/content remain Open.

**Proposed:** Explain retained obligations and historical access before confirming
departure without requiring settlement; record membership events. **Open:**
pending invitations/reminders/extensions and creator departure,
including subsequent invitation authority. Do not invent a successor or transfer
financial rights.

**Confirmed proposal integration:** If a departing member belongs to the fixed
electorate of an unexecuted proposal, cancel that proposal in the same exit
transaction, preserving votes and consent. Exit does not reassign its obligations.
Rejoining cannot revive that cancelled proposal.

**History — Confirmed:** Preserve relevant past access while denying unrelated
post-exit activity; legacy two-person privacy does not expand. Saved URLs are
not authorization. Retention does not itself grant write permission.
**Open:** which past expenses/later events are relevant; previously visible but
nonparticipated expenses; whether departed debtors can report, recipients can
decide pending reports, or parties can continue discussion. Define remaining-
and former-member read/write permissions before enabling exit, without weakening
current checks prematurely.

**Rejoining — Proposed:** Explicit membership flow with continuous account
identity and preserved historical links. **Open:** invitation/acceptance rules,
access to activity while absent versus today's active-member history rule, and
whether roles/notification settings resume.

**Export — Confirmed goal:** Export relevant preserved records without exposing
another group or unrelated future content. **Proposed:** Export only records the
requester is authorized to access. **Open:** format (for example CSV/JSON),
financial/discussion/audit fields, permissions, retention, redaction, delivery
and account-deletion interaction. No format or retention default is chosen.

These are incremental releases of an integrated product, not permission to defer foundational protections needed in Slice 1.

## 5. Explicitly excluded from initial release

- Holding, routing, initiating, or verifying real P2P money movement from private accounts.
- Reading private WhatsApp groups or phone contacts automatically; a normal share link is enough initially.
- Automatically adjudicating claims, scoring morality, publishing shaming messages, compulsory repayment or transferring an ex-member's obligation to others.
- AI agents, complex credit limits and group-wide locking by default.

## 6. Things requiring an explicit product decision before associated coding

- Waiver and lifecycle rules are Confirmed and Implemented: positive partial waiver up to current outstanding; debtor-controlled closure/withdrawal; terminal threads read-only and never reopened; positive-balance shares may receive a linked new thread. Refunds and mistaken-waiver reversals are excluded, not decisions to invent for this slice.
- The three former proposal boundaries are Confirmed on 2026-12-14: same Expense/Recipient and existing Shares only; failure when yes_votes + not_yet_voted < required_yes_votes; Resolve cancels associated unexecuted proposals. They are no longer Open; proposal integration remains outside the current waiver/lifecycle implementation.
- Slice 4: due-date ownership/defaults, channels/consent/schedules/caps, extension approval, current dispute coverage and pause/resume behavior.
- Slice 5: relevant historical scope, post-exit write permissions, creator departure, rejoining, export and retention.
- Who may correct settled or disputed expense and what acknowledgment is required.
- Payment reversal, mistaken confirmation, and allocation of payments across multiple payable shares or expenses.
- First payment-link provider and exact validation/locale/currency behavior.
- Multi-expense aggregation, multiple original payers and additional split types remain independent candidates, not implicit additions to this roadmap delivery.

## 7. Nonfunctional requirements

- Amounts represented in integer cents; preserve exact sums with deterministic remainder allocation.
- All money-state transitions server-side, authorized and atomic; append immutable audit events.
- Private group records require active group membership in the first Slice 2 delivery. Legacy two-person expenses require original participation. Access after exit is limited to relevant history.
- No unbounded reminders or imposed additional debt. Recipient-authorized waiver is an explicit adjustment, not permission to forge another person's payment, erase their dissent or mutate their history.
- Testable with synthetic data and mock payment links; initial version does not require live funds.

## 8. Consistency with the current repository

- [AGENTS](../AGENTS.md): PRD remains the product authority; financial, permission,
  resolution and scope changes still need approval. This document does not
  authorize additional scope; CODE_REVIEW_MAP describes delivered runtime flows.
- [DESIGN](DESIGN.md) includes the waiver foundation and explicit dispute lifecycle. Current
  `share_balances` independently aggregates confirmed receipts and waivers.
  Threads remain OPEN until debtor explicitly Resolves/Withdraws; closed history
  and linked successors are implemented. Redistribution needs later implementation.
  No direct historical edits are authorized.
- [TEST_PLAN](TEST_PLAN.md): T01-T15, S2-01-S2-11, B01-B06 and A01-A10 remain the
  acceptance baseline, including continued settled-share discussion and exact-ID
  refresh. T10's full correction/reversal flow stays Deferred; a narrow recipient
  waiver does not implement all of it. Future acceptance is not evidence of
  delivered voting, reminders or exit. W-series covers waivers; L-series covers
  closure/history, including migration, rollback, concurrency and browser recovery.
- The 2026-12-13 decisions supersede earlier Open/Proposed partial-waiver,
  closure, one-lifetime-thread, electorate, majority and expiration ideas.
  There is no fixed 72-hour expiry. The three dispute states are Open, Resolved
  and Withdrawn; resolution method belongs in retained outcome history, not in
  replacement states that discard dissent. Migration 005 replaces the 3A
  lifetime-one-thread rule with a protected one-Open index and immutable terminal
  events; it preserves originals and migration 004's independent waiver history.
- Proposal reminders now have a Confirmed 24-hour minimum interval and action
  completion/termination rules. They are separate from still-planned Slice 4
  collection reminders, channels and partial-dispute coverage policy.
- Earlier reminder wording alternates between disputed shares and portions;
  pause granularity remains Open for Slice 4. Current active-member access does
  not implement bounded former-member access; Slice 5 must resolve it explicitly.
