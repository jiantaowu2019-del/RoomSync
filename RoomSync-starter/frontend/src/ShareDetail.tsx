import { useState } from "react";
import { money, type Expense, type Payment, type Share } from "./api";
import { PaymentReportForm } from "./PaymentReportForm";
import { type PaymentDraft } from "./paymentDraft";
import { ResolutionWorkspace } from "./ResolutionWorkspace";
import { WaiverForm, type SaveWaiver } from "./WaiverForm";
import { DuePanel } from "./DuePanel";
import { type SaveStatement } from "./DisputePanel";
import { type ClosureDraft } from "./disputeLifecycle";
import { type SaveCommand } from "./ActionForm";
import { readWaiver } from "./waiverDraft";
import { ShareBreakdown } from "./Breakdown";
import { Timeline } from "./Timeline";
import { Link, routeAddress, type Route } from "./routes";
import { PageHeader, StatusBadge } from "./ui";
type Mutate = (path: string, fields: object) => Promise<void>;
export function ShareDetail({ expense, share, actorId, busy, route, report, update, saveStatement, saveWaiver, closeDispute, saveCommand }: {
    expense: Expense;
    share: Share;
    actorId: number;
    busy: boolean;
    route: Route;
    report: (id: number, draft: PaymentDraft) => Promise<boolean>;
    update: Mutate;
    saveStatement: SaveStatement;
    saveWaiver: SaveWaiver;
    closeDispute: (id: number, draft: ClosureDraft) => Promise<boolean>;
    saveCommand: SaveCommand;
}) {
    const debtor = share.debtor_id === actorId, recipient = share.recipient_id === actorId, resolution = route.view === "resolution";
    const base = { ...route, action: null, proposalId: null, paymentId: null, extensionId: null };
    const recovery = recipient && Boolean(readWaiver(actorId, share.id)?.attempted);
    const pending = share.payments.filter(p => p.status === "REPORTED");
    return <section className="share" aria-label={`${share.debtor}'s share`}>
    {!resolution && <>
      <PageHeader title={debtor ? `You (${share.debtor})'s share` : `${share.debtor} → ${share.recipient}`} id="share-heading" eyebrow="Share detail" description={`${share.debtor} owes ${share.recipient} for ${expense.description}.`}/>
      <div className="share-hero"><div><p>Remaining: <strong>{money(share.outstanding_minor)}</strong></p><small>Due {new Date(share.due_at).toLocaleDateString()}</small></div><StatusBadge status={share.status}/></div>
      <section className="surface next-action" aria-label="Your next action"><p className="eyebrow">Your next action</p>
        {debtor && <div id={`action-payment-${share.id}`} tabIndex={-1}><PaymentReportForm actorId={actorId} expense={expense} share={share} busy={busy} report={report}/>
          {share.payment_pending && <p>Payment reported. Waiting for {share.recipient} to confirm receipt. Awaiting confirmation: {money(share.pending_minor)}.</p>}
          {share.outstanding_minor === 0 && !share.payment_pending && <p>This share is settled. You can still review its records and any existing Open issue.</p>}
        </div>}
        {recipient && pending.map(payment => <div className="payment" key={payment.id}><div className="row"><strong>{money(payment.amount_minor)} report</strong><StatusBadge status="PAYMENT_REPORTED"/></div><Decide payment={payment} groupVisible={expense.group_id !== null} busy={busy} update={update}/></div>)}
        {recipient && !pending.length && !recovery && <p>{share.outstanding_minor > 0 ? `Waiting for ${share.debtor} to report a transfer. You can review an extension or voluntarily waive your receivable below.` : "This share is settled. No new receipt or waiver is required."}</p>}
        {!debtor && !recipient && <p>You can read this household record. Only {share.debtor} can report a transfer and only {share.recipient} can confirm receipt.</p>}
        {share.payment_pending && !debtor && !recipient && <p>Payment reported: {money(share.pending_minor)} awaiting {share.recipient}'s receipt decision. Included in remaining.</p>}
        {recovery && <WaiverForm actorId={actorId} share={share} groupVisible={expense.group_id !== null} busy={busy} save={saveWaiver}/>}
      </section>
      <div className="record-shortcuts"><Link className="button secondary" href={routeAddress({ ...base, view: "resolution" })}>{share.active_dispute_id ? "Review open issue" : share.disputes.length ? "Review issue history" : "Question this share"}</Link><a href="#due-section">Due date & extensions</a></div>
      <ShareBreakdown share={share}/>
    </>}
    {resolution && <ResolutionWorkspace key={share.active_dispute_id ?? "new"} expense={expense} share={share} actorId={actorId} busy={busy} save={saveCommand} saveStatement={saveStatement} saveWaiver={saveWaiver} close={closeDispute}/>}
    <nav className="detail-navigation" aria-label="Expense navigation"><Link href={routeAddress({ ...base, shareId: null, view: "expenses" })}>Back to expense overview</Link><Link href={routeAddress({ ...base, view: "expenses" })}>Payments and share details</Link><Link href={routeAddress({ ...base, view: "resolution" })}>Resolution workspace</Link></nav>
    {resolution && <details className="payment-schedule"><summary>Payments and schedule</summary><ShareBreakdown share={share}/>
      {debtor && <PaymentReportForm actorId={actorId} expense={expense} share={share} busy={busy} report={report}/>}
      {recipient && pending.map(payment => <div className="payment" key={payment.id}><strong>{money(payment.amount_minor)} report</strong><Decide payment={payment} groupVisible={expense.group_id !== null} busy={busy} update={update}/></div>)}
      {share.payment_pending && <p>Awaiting confirmation: {money(share.pending_minor)}. Waiting for {share.recipient} to confirm receipt.</p>}
      <p>Remaining: {money(share.outstanding_minor)}</p><DuePanel share={share} actorId={actorId} busy={busy} save={saveCommand}/>
    </details>}
    {!resolution && <div id="due-section"><DuePanel share={share} actorId={actorId} busy={busy} save={saveCommand}/></div>}
    {!resolution && recipient && share.outstanding_minor > 0 && !recovery && <details className="secondary-action"><summary>Voluntarily waive your receivable</summary><WaiverForm actorId={actorId} share={share} groupVisible={expense.group_id !== null} busy={busy} save={saveWaiver}/></details>}
    <Timeline share={share}/>
    {share.waivers.length > 0 && <details className="waiver-records"><summary>Waiver history</summary><section aria-label={`${share.debtor}'s waiver history`}><ol>{share.waivers.map(w => <li key={w.id}><strong>{w.authorized_by_name} waived {money(w.amount_minor)}</strong><p>{w.reason}</p><time>{new Date(w.created_at).toLocaleString()}</time></li>)}</ol></section></details>}
    <footer className="expense-context"><div className="title"><span>{expense.description}</span><StatusBadge status={expense.status}/></div><div className="balance"><span>Total outstanding</span><strong>{money(expense.outstanding_minor)}</strong></div></footer>
  </section>;
}
export function Decide({ payment, groupVisible, busy, update }: {
    payment: Payment;
    groupVisible: boolean;
    busy: boolean;
    update: Mutate;
}) {
    const [showReject, setShowReject] = useState(false);
    const path = `/payments/${payment.id}`;
    return <section className="receipt-decision" id={`action-receipt-${payment.id}`} tabIndex={-1}>
    <p>Confirm only after receiving {money(payment.amount_minor)} outside RoomSync.</p>
    <div className="actions">
      <button disabled={busy} onClick={() => void update(path + "/confirm", { amount_minor: payment.amount_minor })}>
        Confirm {money(payment.amount_minor)} received
      </button>
      <button className="quiet" disabled={busy} aria-expanded={showReject} onClick={() => setShowReject(!showReject)}>
        Reject report
      </button>
    </div>
    {showReject && <form className="reject-form" onSubmit={event => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                void update(path + "/reject", { reason: String(fields.get("reason")).trim() });
            }}>
      <label>Rejection reason<textarea name="reason" required maxLength={500}/></label>
      {groupVisible && <p>Visible to group members.</p>}
      <button className="secondary" disabled={busy}>Submit rejection</button>
    </form>}
  </section>;
}
