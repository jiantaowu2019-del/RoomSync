import { money, parseCents, type Expense, type Proposal } from "./api";
import { useRoute } from "./routes";
import { ActionForm, type SaveCommand } from "./ActionForm";

function signed(value: string) {
  if (value.trim() === "" || /^[-+]?0(?:\.00?)?$/.test(value.trim())) return 0;
  const negative = value.trim().startsWith("-");
  const cents = parseCents(value.trim().replace(/^[-+]/, ""));
  if (cents === null) throw new Error("Enter exact USD cents for every change.");
  return negative ? -cents : cents;
}
const change = (amount: number) => amount === 0 ? money(0) : `${amount > 0 ? "+" : "−"}${money(Math.abs(amount))}`;

function ProposalView({ proposal, expense, actorId, busy, save }: {
  proposal: Proposal; expense: Expense; actorId: number; busy: boolean; save: SaveCommand;
}) {
  const route = useRoute();
  const active = proposal.status === "ACTIVE" && expense.viewer_active;
  const source = expense.shares.find(s => s.disputes.some(d => d.id === proposal.dispute_id))!;
  const increase = proposal.terms.filter(t => t.debtor_id === actorId && t.delta_minor > 0).reduce((sum, t) => sum + t.delta_minor, 0);
  const selfConsent = proposal.consents.filter(c => c.member_id === actorId).at(-1);
  const selfAcceptance = proposal.acceptances.find(a => a.actor_id === actorId);
  const preferred = route.proposalId === proposal.id && route.action ? route.action : proposal.vote_status === "PENDING" && proposal.electorate.some(v=>v.member_id===actorId) ? "vote" : increase>0 && !selfConsent?.accepted ? "consent" : "acceptance";
  const context = `${expense.description} · Proposal #${proposal.id}`;
  return <section className="proposal" aria-label={`Proposal #${proposal.id}`} id={`proposal-${proposal.id}`} tabIndex={-1}>
    <h4>Proposal #{proposal.id} · {proposal.status}</h4>
    <p>{proposal.author}: {proposal.reason}</p>
    <ol className="decision-checklist" aria-label={`Proposal #${proposal.id} decisions`}>
      <li><strong>Group vote</strong><span>{proposal.vote_status === "APPROVED" ? "Approved" : proposal.vote_status === "REJECTED" ? "Declined" : "Waiting"} · {proposal.required_yes_votes} of {proposal.electorate.length} affirmative votes required</span></li>
      <li><strong>Personal consent</strong><span>{new Set(proposal.terms.filter(t => t.delta_minor > 0 && proposal.consents.filter(c => c.member_id === t.debtor_id).at(-1)?.accepted).map(t => t.debtor_id)).size} of {new Set(proposal.terms.filter(t => t.delta_minor > 0).map(t => t.debtor_id)).size} required members accepted their exact increase</span></li>
      <li><strong>Dispute author</strong><span>{proposal.acceptances.length ? proposal.acceptances[0].accepted ? "Accepted the terms" : "Declined the terms" : "Decision needed"}</span></li>
      <li><strong>Financial execution</strong><span>{proposal.status === "EXECUTED" ? "Executed once · adjustment recorded" : proposal.status === "ACTIVE" ? "Not executed" : `Not executed · ${proposal.status.replaceAll("_", " ").toLowerCase()}`}</span></li>
    </ol>
    <p>Group vote: {proposal.vote_status}. Requires {proposal.required_yes_votes} yes votes from the fixed {proposal.electorate.length}-person electorate.</p>
    <p>Recipient: {source.recipient}. Passing a vote alone changes no balance. Original allocations and cash receipts remain unchanged.</p>
    <ul>{proposal.terms.map(term => <li key={term.share_id}>
      {term.debtor}: {change(term.delta_minor)}; remaining at publication {money(term.balance_at_publication_minor)} → {money(term.balance_at_publication_minor + term.delta_minor)}
    </li>)}</ul>
    {increase > 0 && <p>Your exact additional obligation is {money(increase)}, payable to {source.recipient}. Consent is voluntary.</p>}
    {proposal.electorate.some(v => v.member_id === actorId) && <ActionForm actorId={actorId} path={`/proposals/${proposal.id}/votes`} id={`action-vote-${proposal.id}`} primary={preferred === "vote"} context={context}
      available={active && proposal.vote_status === "PENDING"} busy={busy} save={save} label="Record vote"
      fields={[{ name: "choice", label: "Your public vote", type: "select", options: ["YES", "NO", "ABSTAIN"] },
        ...(increase > 0 ? [{ name: "consent", label: `My YES vote also explicitly consents to owing an additional ${money(increase)} to ${source.recipient}.`, type: "checkbox" as const, optional: true }] : [])]}
      build={v => ({ choice: v.choice, consent_to_increase: v.consent === "yes" })} />}
    {increase > 0 && <>
      <p>Your personal consent: {selfConsent ? selfConsent.accepted ? "Accepted" : "Refused" : "Not given"}. Changing a vote does not revoke a separately recorded consent.</p>
      <ActionForm actorId={actorId} path={`/proposals/${proposal.id}/consents`} id={`action-consent-${proposal.id}`} primary={preferred === "consent"} context={context} available={active} busy={busy} save={save} label="Record personal consent"
        fields={[{ name: "decision", label: `Consent to additional ${money(increase)} payable to ${source.recipient}`, type: "select", options: ["I accept this exact increase", "I refuse this increase"] }]}
        build={v => ({ accepted: v.decision === "I accept this exact increase" })}
        confirmation={`Record your decision about exactly ${money(increase)} additional debt to ${source.recipient}? If all required approvals are present, acceptance executes the disclosed terms immediately. Refusal ends this proposal.`} />
    </>}
    {source.debtor_id === actorId && <ActionForm actorId={actorId} path={`/proposals/${proposal.id}/acceptance`} id={`action-acceptance-${proposal.id}`} primary={preferred === "acceptance"} context={context}
      available={active && !selfAcceptance} busy={busy} save={save} label="Record resolution decision"
      fields={[{ name: "decision", label: "Accept these exact resolution terms", type: "select", options: ["I accept these terms", "I decline these terms"] }]}
      build={v => ({ accepted: v.decision === "I accept these terms" })}
      confirmation="Record your resolution decision? Acceptance may immediately execute these exact changes when all votes and individual consents are present. Execution does not close your dispute automatically." />}
    {proposal.author_id === actorId && <ActionForm actorId={actorId} path={`/proposals/${proposal.id}/withdraw`}
      available={active} primary={false} busy={busy} save={save} label="Withdraw proposal" build={() => ({})}
      confirmation="Withdraw this unexecuted proposal? All terms and decision history remain." />}
    <details><summary>Public vote and decision history</summary>
      <p>Electorate: {proposal.electorate.map(v => v.actor).join(", ")}</p>
      <ol>{proposal.votes.map(v => <li key={v.id}>{v.actor} voted {v.choice} <time>{new Date(v.created_at).toLocaleString()}</time></li>)}</ol>
      <ol>{proposal.consents.map(c => <li key={c.id}>{c.actor} {c.accepted ? "consented" : "refused"} <time>{new Date(c.created_at).toLocaleString()}</time></li>)}</ol>
      {proposal.acceptances.map(a => <p key={a.actor_id}>{a.actor} {a.accepted ? "accepted" : "declined"} the resolution terms.</p>)}
      <ol>{proposal.events.map(e => <li key={e.id}>{e.actor}: {e.kind} {e.details.reason ?? ""} <time>{new Date(e.created_at).toLocaleString()}</time></li>)}</ol>
    </details>
  </section>;
}

export function ProposalsPanel({ expense, actorId, shareId, showEditor, busy, save }: {
  expense: Expense; actorId: number; shareId: number; showEditor: boolean; busy: boolean; save: SaveCommand;
}) {
  if (expense.group_id === null) return null;
  const linked=expense.proposals.filter(p=>expense.shares.find(s=>s.id===shareId)?.disputes.some(d=>d.id===p.dispute_id));
  if(!linked.length && !showEditor) return null;
  return <section className="proposal-panel" aria-label="Group proposals">
    <h4>Linked group proposals</h4>
    <p>Only the dispute's debtor or recipient can publish. New obligations require each increased debtor's explicit consent and the dispute author's separate acceptance.</p>
    {expense.proposals.filter(p => expense.shares.find(s => s.id === shareId)?.disputes.some(d => d.id === p.dispute_id)).sort((a,b) => Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") || b.id-a.id).map(proposal => <ProposalView key={proposal.id} proposal={proposal} expense={expense} actorId={actorId} busy={busy} save={save} />)}
    {expense.shares.filter(s => s.id === shareId && (s.debtor_id === actorId || s.recipient_id === actorId)).map(share => share.disputes.map(thread => {
      const targets = expense.shares.filter(s => s.recipient_id === share.recipient_id);
      return <ActionForm key={thread.id} actorId={actorId} path={`/disputes/${thread.id}/proposals`}
        available={showEditor && expense.viewer_active && thread.status === "OPEN" && !expense.proposals.some(p => p.dispute_id === thread.id && p.status === "ACTIVE")}
        reviewContext={JSON.stringify(targets.map(s => [s.id,s.recipient_id,s.debtor_id,s.debtor,s.recipient,s.outstanding_minor]))} acknowledgementFields={["reviewed"]}
        busy={busy} save={save} label={`Publish proposal for dispute #${thread.id}`}
        fields={[{ name: "reason", label: "Proposal reason (visible to authorized members)", type: "textarea" },
          ...targets.map(s => ({ name: String(s.id), label: `${s.debtor} change (USD)`, initial: "0.00" })),
          { name: "reviewed", label: "I reviewed the exact changes, recipient and affected members above.", type: "checkbox" }]}
        preview={values => {
          try {
            const changes = targets.map(s => ({ share: s, delta: signed(values[String(s.id)] ?? "0") })).filter(t => t.delta !== 0);
            if (changes.some(t => t.share.outstanding_minor + t.delta < 0)) return <p role="alert">These draft terms would create a negative remaining balance. Check the exact amounts.</p>;
            return <section aria-label="Proposal preview"><h5>Exact proposed changes</h5><p>Recipient: {share.recipient}. Nothing is published until you explicitly confirm.</p>
              <ul>{changes.map(t => <li key={t.share.id}>{t.share.debtor}: {change(t.delta)}; {money(t.share.outstanding_minor)} → {money(t.share.outstanding_minor + t.delta)} remaining</li>)}</ul>
              <p>Net change: {change(changes.reduce((total, t) => total + t.delta, 0))}. Required: $0.00. Each increased debtor must personally consent.</p></section>;
          } catch { return <p>Enter exact USD amounts to preview the proposal.</p>; }
        }}
        confirmation="Publish these exact financial changes for group voting? No consent or vote is submitted on anyone else's behalf."
        build={values => {
          if (values.reviewed !== "yes") throw new Error("Review the exact terms before publishing.");
          const terms = targets.map(s => ({ share_id: s.id, delta_minor: signed(values[String(s.id)]) })).filter(t => t.delta_minor !== 0);
          if (terms.length < 2 || terms.reduce((sum, t) => sum + t.delta_minor, 0) !== 0) throw new Error("At least two nonzero changes must sum to zero; use a minus sign for debt reduction.");
          return { reason: values.reason.trim(), terms };
        }} />;
    }))}

  </section>;
}
