# RoomSync audit log

Use this log to resume work across sessions and track findings through review, deferral, and verification. Follow the [audit guide](AUDIT.md) when adding or updating entries. This record tracks project reviews. RoomSync's in-app Audit Log records application events.

## Audits

For each audit, record the date, baseline, scope, checks and results, remaining gaps, related finding IDs, and the next check if work is in progress.

### 2026-12-19 — Integrated UX follow-up

- **Scope.** The [integrated UX design](DESIGN.md#integrated-ux-expense-overview-share-detail-and-resolution-workspace) was selected as the first follow-up because it is the latest workflow documented in this checkout. Reviewed payer labels, eligibility cues for waiver, and exact-term review before proposal publication against [acceptance cases](TEST_PLAN.md#integrated-navigation-and-resolution-ux-regression-2026-12-19). Reviewed usability, functional correctness, and relevant test coverage.
- **Baseline.** The shared working tree had no resolvable `HEAD`. Recorded SHA-256 prefixes for the reviewed source in `frontend/src/`: `ActionForm.tsx` `da8d996c3808`, `ProposalsPanel.tsx` `fe0a05f77938`, `ExpenseOverview.tsx` `b00169ff2951`, `ResolutionWorkspace.tsx` `0e11ba8821bf`, and `WaiverForm.tsx` `438e2fa2be86`. `roomsync/ledger.py` was `17520492433d`. Read `frontend/tests/resolution-workspace.spec.ts` and `frontend/tests/slice-two.spec.ts`.
- **Checks.** `npm.cmd --prefix frontend run typecheck` and `npm.cmd --prefix frontend run build -- --outDir <temporary-directory>` passed. An isolated `node -` component check compiled current source, rendered synthetic examples, and exercised existing click and edit handlers in memory. It reproduced AUD-001, AUD-002, and AUD-003 without any network calls or database access.
- **Coverage gap.** The isolated Playwright attempt stopped while launching Edge. Browser-level verification and the integrated database-backed suites remain unverified in this audit.
- **Outcome.** The three scoped behaviors have confirmed UI gaps. Hand off AUD-003 first, then AUD-002 and AUD-001. After a patch, verify the exact repro cases in browser coverage, including recovery of a prior waiver or proposal request with an unknown result.

### 2026-12-19 — Full-product experience audit

- **Scope and baseline.** Reviewed the entire local MVP from sign-in, Home and group onboarding through Expense, Share, Resolution, Inbox, and post-exit History. Used the current working tree with no resolvable `HEAD` and a fresh production build. See the [Product Experience Audit](PRODUCT_EXPERIENCE_AUDIT.md) for evidence, decisions, priorities, and phase gates.
- **Observed.** Ran the actual FastAPI/PostgreSQL application on loopback with a fresh synthetic database and Chrome. Captured desktop and mobile screenshots and sampled 320 px reflow and keyboard focus. Confirmed the ledger sits below management controls on mobile and that notification links land at the expense rather than the pending decision.
- **Checks.** Frontend production build with type checking passed. The existing `complete-mvp.spec.ts`, `resolution-workspace.spec.ts`, and `slice-two.spec.ts` passed **19/19** using one worker against a separate synthetic schema. Full assistive-technology and live-user usability verification remain open.
- **Next step and handoff revision.** The owner set integrated product completion as the milestone. The [Developer Implementation Prompt](PRODUCT_EXPERIENCE_IMPLEMENTATION.md) directs the Developer to complete all checkpoints through the integrated browser gate. AUD-001 remains open for the Expense/Share checkpoint, and AUD-002 and AUD-003 remain open for the Resolution checkpoint. The showcase proceeds under current rules, with real-user pilot policy, cross-expense aggregation and committed-record corrections reserved separately.

## Findings

Assign each retained finding a stable ID such as `AUD-001`. Record the affected audit and requirement, file and symbol, evidence, impact, disposition, and status. For a deferred item, include the reason and revisit trigger. For an unverified item, name the missing evidence or decision. When resolving or reopening a finding, keep its ID and append the date, decision, and verification result.

### AUD-001 — Zero-allocation participant is shown as a payer

**Confirmed issue · Fix soon · Open.** Cases S2-03 and U01. `roomsync/ledger.py::add_allocations` keeps zero allocations without creating a Payable Share. `frontend/src/ExpenseOverview.tsx::ExpenseOverview` labels every allocation without a Share as the payer. A $0.01 bill paid by Alex shows both Alex and Sam as payer when Sam has a $0.00 allocation. The header and financial records retain the correct payer. Use the existing payer identity and verify both labels in the existing one-cent browser scenario.

### AUD-002 — Waiver action has no result on a settled Share

**Confirmed issue · Fix soon · Open.** Case U04. On an Open dispute with a $0 remaining Share balance, `frontend/src/ResolutionWorkspace.tsx::ResolutionWorkspace` still offers the recipient a fresh waiver. `frontend/src/WaiverForm.tsx::WaiverForm` renders no form for that state unless an attempted request can be recovered. Explain why a new waiver is unavailable and preserve recovery of a pending waiver result, along with access to the existing dispute history and authorized discussion.

### AUD-003 — Exact-terms acknowledgment survives changes to the terms

**Confirmed issue · Fix soon · Open.** Case U05. `frontend/src/ProposalsPanel.tsx::ProposalsPanel` checks `reviewed` when building a publication payload, and `frontend/src/ActionForm.tsx::ActionForm` retains that checkbox when changing the amounts. Reviewing −$5 and +$5, then editing the preview to −$6 and +$6, leaves the acknowledgment checked and creates the updated payload. The separate Publish confirmation still runs. Bind the acknowledgment to the displayed exact terms, require fresh review when they change, preserve draft inputs, and keep recovery of an already submitted payload and key intact.

## 2026-12-20 developer handoff: complete product experience

This is developer verification, not independent Auditor sign-off. The original
finding evidence and audit history above are preserved. Baseline reconciled to
`codex/complete-mvp` / `4a93d27519284ed8dbfb2fff96cda26376e228b4`; source and `.env`
integrity are checked before promotion. No financial migration or development
record is changed. See [delivery evidence](PRODUCT_EXPERIENCE_DELIVERY.md).

| Finding | Developer change and actual regression | Latest disposition |
| --- | --- | --- |
| AUD-001 | ExpenseOverview compares original payer ID; one-cent browser case proves Sam's zero allocation is not a payer or obligation | Ready for independent re-verification |
| AUD-002 | Zero remaining removes fresh waiver, explains why, retains Open issue/history and original uncertain waiver recovery; lost-response browser case reuses the exact key | Ready for independent re-verification |
| AUD-003 | ActionForm field/context review invalidation preserves drafts; attempted publication freezes exact payload/key even after balance/context changes; browser case covers reload/replay | Ready for independent re-verification |

The complete four-session UI journey passed, along with targeted money/privacy,
role, exact target, 320/390/768/1440, keyboard and contrast checks. Final integrated
suite results: 189 backend passed; 48 browser passed with the opt-in screenshot
case intentionally skipped in that routine run. Screenshot capture is verified
separately and linked in the delivery matrix.
A run interrupted by overnight host suspension is not counted as acceptance.
Remaining independent work: live screen-reader smoke, real-user usability and
non-Chromium browser checks. No blanket accessibility-conformance claim is made.
