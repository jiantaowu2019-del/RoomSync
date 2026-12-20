import { useState } from "react";
import { StatusBadge } from "./ui";
import { money, type Expense, type Share } from "./api";
import { DisputePanel, type SaveStatement } from "./DisputePanel";
import { WaiverForm, type SaveWaiver } from "./WaiverForm";
import { ProposalsPanel } from "./ProposalsPanel";
import { type SaveCommand } from "./ActionForm";
import { readWaiver } from "./waiverDraft";
import { type ClosureDraft } from "./disputeLifecycle";

export function ResolutionWorkspace({ expense, share, actorId, busy, save, saveStatement, saveWaiver, close }: {
  expense: Expense; share: Share; actorId: number; busy: boolean; save: SaveCommand;
  saveStatement: SaveStatement; saveWaiver: SaveWaiver; close: (id: number, draft: ClosureDraft) => Promise<boolean>;
}) {
  const waiverRecovery = Boolean(readWaiver(actorId, share.id)?.attempted);
  const active = share.disputes.find(d => d.id === share.active_dispute_id);
  const proposal = expense.proposals.find(p => p.dispute_id === active?.id && p.status === "ACTIVE");
  const latestProposal = expense.proposals.filter(p => p.dispute_id === active?.id).at(-1);
  const party = actorId === share.debtor_id || actorId === share.recipient_id;
  const key = `roomsync:resolution:${actorId}:${expense.id}:${share.id}:${active?.id ?? "new"}`;
  const [choice, setChoice] = useState(() => sessionStorage.getItem(key) ?? "");
  function choose(value: string) { sessionStorage.setItem(key, value); setChoice(value); }
  const needsVote = proposal?.vote_status === "PENDING" && proposal.electorate.some(v => v.member_id === actorId) && !proposal.votes.some(v => v.voter_id === actorId);
  const needsConsent = proposal?.terms.some(t => t.debtor_id === actorId && t.delta_minor > 0) && !proposal?.consents.some(c => c.member_id === actorId && c.accepted);
  const needsAcceptance = proposal && share.debtor_id === actorId && !proposal.acceptances.length;
  return <section className="resolution-workspace" aria-label="Resolution workspace">
    <h1 id="resolution-heading" tabIndex={-1}>Resolution workspace · {share.debtor_id === actorId ? `You (${share.debtor})` : share.debtor} → {share.recipient}</h1>
    <div className="resolution-status"><StatusBadge status={share.status}/><span>Current balance: {money(share.outstanding_minor)}</span></div>
    <p>Review the issue, choose an explicit solution, then follow the required decisions. Discussion supports this process; it never changes balances.</p>
    <section className="resolution-progress" aria-label="Resolution progress">
      <h4>{active ? `Dispute #${active.id} · Open` : share.disputes.length ? "Historical disputes preserved" : "Start a resolution"}</h4>
      {active && <p className="statement-body"><strong>Reason:</strong> {active.reason}</p>}
      {active && <p>Original disputed amount: {money(active.claimed_minor)} · Current balance: {money(share.outstanding_minor)}</p>}
      <p>{!active ? "Only an eligible debtor can open a new dispute. Closed threads remain read-only."
        : proposal ? proposal.vote_status === "PENDING" ? "Next: fixed-electorate group vote. No balance changes yet."
          : "Group vote approved. Execution waits for every required personal consent and the dispute author's acceptance."
        : latestProposal?.status === "EXECUTED" ? "The latest proposal executed. This dispute stays Open until the debtor explicitly resolves or withdraws it."
        : latestProposal ? `Previous proposal: ${latestProposal.status}. You may choose another resolution path.`
        : "Next: choose recipient waiver or prepare an explicit redistribution proposal. No vote has been started automatically."}</p>
      {needsVote && <p>Your next action: record your public vote below.</p>}
      {needsConsent && <p>Your next action: decide whether to accept your exact additional obligation below.</p>}
      {needsAcceptance && <p>Your next action: accept or decline the exact resolution terms below.</p>}
      {active && !party && !proposal && <p>You can review the issue. {share.debtor} or {share.recipient} may publish a proposal.</p>}
      {active && !expense.viewer_active && expense.group_id !== null && <p>Historical discussion and original settlement rights remain; publishing or voting requires active membership.</p>}
    </section>
    {expense.group_id !== null && <ProposalsPanel expense={expense} actorId={actorId} shareId={share.id}
      showEditor={choice === "redistribution"} busy={busy} save={save} />}
    {active && <section className="resolution-paths" aria-label="Resolution paths">
      <h4>Choose a resolution path</h4>
      <div><h5>Recipient waiver</h5><p>{share.recipient} may voluntarily reduce their own receivable. Nobody else's debt increases. No group vote is needed; the dispute stays Open.</p>
        {actorId === share.recipient_id && (share.outstanding_minor > 0 || waiverRecovery) ? <button type="button" className="secondary" disabled={busy} onClick={() => choose("waiver")}>{waiverRecovery ? "Recover previous waiver" : "Choose recipient waiver"}</button>
          : share.outstanding_minor === 0 ? <p>Nothing remains to waive. The existing issue and authorized discussion remain available.</p> : <p>Only {share.recipient} can authorize a waiver. You may explain your requested reduction in the supporting discussion.</p>}</div>
      {expense.group_id !== null && <div><h5>Group redistribution</h5><p>Disclose exact changes and affected members. Publishing starts the fixed group vote; increased debt requires personal consent.</p>
        {party && expense.viewer_active && !proposal && <button type="button" className="secondary" disabled={busy} onClick={() => choose("redistribution")}>Prepare redistribution proposal</button>}
        {proposal && <p>An active proposal already exists. Review its terms and pending decisions below.</p>}</div>}
      {choice === "waiver" && actorId === share.recipient_id && <WaiverForm actorId={actorId} share={share} groupVisible={expense.group_id !== null} busy={busy} save={saveWaiver} />}
    </section>}
    <section className="supporting-discussion">
      <DisputePanel actorId={actorId} share={share} groupVisible={expense.group_id !== null} busy={busy} save={saveStatement} close={close} discussionCollapsed={Boolean(proposal)} />
    </section>
  </section>;
}
