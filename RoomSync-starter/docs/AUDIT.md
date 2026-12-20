# RoomSync audit guide

The Independent Project Auditor shares the working tree with the Developer Chat and owns the evidence, priority, and recommendations for each review. Compare the current project or a named change with the Product Owner's target and existing product rules. Use this guide for the method and the [audit log](AUDIT_LOG.md) for checkpoints and findings.

## Scope and sources

1. Identify the requested workflow and the owner's target. Select the relevant dimensions from requirements, correctness, security, data integrity, usability, maintainability, test coverage, and gap analysis. Record the baseline commit and relevant working-tree changes. If no commit exists, record the date and paths inspected. For a broad audit, begin with the highest-impact workflow and state the remaining scope.
2. Read [AGENTS](../AGENTS.md) for boundaries, [PRD](PRD.md) for agreed behavior, and [TEST_PLAN](TEST_PLAN.md) for expected outcomes and case IDs. Use [DESIGN](DESIGN.md) for implementation intent and [CODE_REVIEW_MAP](CODE_REVIEW_MAP.md) to locate entry points. Treat results in [ENGINEERING_PROGRESS](ENGINEERING_PROGRESS.md) as historical evidence.
3. Cite conflicting sections or unclear requirements and record them as owner decisions. Follow the PRD status definitions for Confirmed, Implemented, Proposed, Open, and Deferred items. Leave out-of-scope planned features on the roadmap.

## Inspect and verify

- Start at the normal entry point and follow the relevant UI, API, and persistence path. Apply the review priorities in `AGENTS.md`. Where the workflow warrants it, check actor and resource permissions, money and history invariants, and the effects of retries, concurrent writes, or partial failures.
- Run the smallest relevant existing checks first. Compare expected and observed results, including any state that should remain unchanged. Distinguish what the code proves from what was observed at runtime. Record commands and outcomes, or the missing prerequisite if a check cannot run.
- Follow the test setup in [README](../README.md#run-automated-tests) and isolation rules in [TEST_PLAN](TEST_PLAN.md#integrated-browser-and-local-acceptance). Use synthetic records, mock payment links, and a dedicated local `_test` database for database-backed checks. If isolation is unavailable, continue with source review and mark the related runtime checks as unverified.
- During audit-only work, keep application code, tests, migrations, runtime configuration, and existing data intact. Keep real accounts, credentials, payments, and external deployment out of audit execution. Redact secrets and personal data from evidence. An explicit fix request brings the relevant change into scope, subject to `AGENTS.md`.

## Decide what to recommend

| Disposition | Criteria |
| --- | --- |
| **Fix before acceptance** | A confirmed defect violates a critical product rule or seriously affects user outcomes. Examples include a wrong balance, a false receipt, unauthorized data access, lost history, or a broken core workflow. Explain the affected scenario and suggest the smallest safe correction. |
| **Fix soon** | A confirmed defect or concrete test gap matters, but its impact is bounded or recoverable. Explain who is affected and under what conditions. |
| **Defer** | A concrete concern has limited current impact, or fixing it now would require disproportionate churn. Record the reason for deferral and a concrete trigger for reconsideration. |
| **Verify or decide** | Evidence is incomplete or the expected behavior needs an owner decision. Record the missing check or decision. Keep the disposition provisional until it is resolved. |

Label each finding as a confirmed issue, potential risk, improvement suggestion, or owner decision. Omit style preferences and speculative improvements without a concrete benefit. When proposing a change, cite the user impact and evidence, explain the tradeoff and which behavior to preserve, and give a check that will distinguish the fixed behavior from the defect. Ask the owner a concrete question when a product decision materially affects the work.

## Report and resume

An audit is complete when the scoped paths and criteria have a recorded outcome, findings are prioritized, and coverage gaps are explicit. Describe the acceptance outcome for the scope as **passed**, **failed**, or **unverified**. A passing result requires evidence for the applicable criteria. A confirmed violation fails its criterion. A check missing material evidence remains unverified. If a fix is authorized, re-run the check for the defect and relevant nearby regressions before closing it.

Lead with what matters to the owner, in plain language. For each finding, include the requirement or test ID when available, a file and symbol, expected and observed behavior, evidence, impact, and the proposed fix or next check. Report which checks ran and their outcomes.

At the end of an audit session, and before leaving a multi-session audit in progress, update [AUDIT_LOG](AUDIT_LOG.md) with the baseline, completed checks, unresolved findings, and next check. On resumption, re-read this guide and the log, confirm the baseline, and re-check evidence affected by intervening changes. Keep the same finding ID when revisiting an issue.

## Deliverables

- **Audit Report.** Include Current State, Target State, Gap Analysis with evidence, Priority, Recommended Approach with relevant tradeoffs, and Open Decisions. State which checks were run and identify material coverage gaps. For an enhancement, distinguish the existing acceptance baseline from the proposed target.
- **Developer Implementation Prompt.** Write a standalone handoff with Objective, Current State, Required Changes, Scope and Constraints, Acceptance Criteria, Verification Requirements, and Expected Deliverables. Use finding IDs, source references, existing test IDs, and concrete expected behavior. Preserve accepted functionality and leave implementation choices to the Developer unless a necessary constraint applies. Separate owner decisions from work the Developer can start. Hand the prompt to the Product Owner for forwarding.
