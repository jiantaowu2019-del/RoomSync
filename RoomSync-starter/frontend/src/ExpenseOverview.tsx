import { money, type Expense } from "./api";
import { detailAddress, followLedger } from "./ledgerNavigation";

export function ExpenseOverview({ expense, actorId }: { expense: Expense; actorId: number }) {
  return <>
    <section aria-label="Member share summaries">
      <h3>Member shares</h3>
      <section aria-label="Amount per person"><ul className="share-summaries">{expense.allocations.map(allocation => {
        const share = expense.shares.find(s => s.debtor_id === allocation.member_id);
        return <li key={allocation.member_id} className={allocation.member_id === actorId ? "own-share" : undefined}>
          <div><p className="allocation-values"><strong>{allocation.display_name}</strong><span>{money(allocation.amount_minor)}</span></p><small>Original allocation</small>
            {share ? <><p>Remaining: {money(share.outstanding_minor)}</p><small>{share.outstanding_minor === 0 ? "Settled" : share.payment_pending ? "Payment reported" : "Open"}{share.active_dispute_id ? " · Open dispute" : ""}</small></>
              : <p>Expense payer · no payable share</p>}</div>
          {share && <a className="secondary" href={detailAddress(expense.id, share.id)} onClick={followLedger}>{share.debtor_id === actorId ? `You (${share.debtor})'s share` : `View ${share.debtor}'s share`}</a>}
        </li>;
      })}</ul></section>
    </section>
    <section className="important-actions" aria-label="Important actions">
      <h3>Important actions</h3>
      {expense.shares.every(s => !s.payment_pending && !s.active_dispute_id && !s.extensions.some(e => e.accepted === null)) && <p>No pending reports, extensions or Open disputes.</p>}
      <ul>{expense.shares.map(share => <li key={share.id} hidden={!share.payment_pending && !share.active_dispute_id && !share.extensions.some(e => e.accepted === null)}>
        {share.payment_pending && <p>{share.debtor}: {money(share.pending_minor)} awaiting {share.recipient}'s receipt decision. <a href={detailAddress(expense.id, share.id)} onClick={followLedger}>Review payment</a></p>}
        {share.extensions.some(e => e.accepted === null) && <p>{share.debtor}: extension awaiting {share.recipient}. <a href={detailAddress(expense.id, share.id)} onClick={followLedger}>Review extension</a></p>}
        {share.active_dispute_id && <p>{share.debtor}: Open dispute. <a href={detailAddress(expense.id, share.id, true)} onClick={followLedger}>Open {share.debtor}'s resolution</a></p>}
      </li>)}</ul>
      {expense.proposals.filter(p => p.status === "ACTIVE").map(p => {
        const source = expense.shares.find(s => s.disputes.some(d => d.id === p.dispute_id))!;
        const needsVote = p.vote_status === "PENDING" && p.electorate.some(v => v.member_id === actorId) && !p.votes.some(v => v.voter_id === actorId);
        const needsConsent = p.terms.some(t => t.debtor_id === actorId && t.delta_minor > 0) && !p.consents.some(c => c.member_id === actorId && c.accepted);
        const needsAcceptance = source.debtor_id === actorId && !p.acceptances.length;
        return <p key={p.id}>Proposal #{p.id}: {needsVote ? "Your vote is needed. " : ""}{needsConsent ? "Your personal consent is needed. " : ""}{needsAcceptance ? "Your resolution decision is needed. " : ""}
          <a href={detailAddress(expense.id, source.id, true)} onClick={followLedger}>Review proposal #{p.id}</a></p>;
      })}
    </section>
  </>;
}
