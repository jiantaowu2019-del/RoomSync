import { money, type Expense, type Task } from "./api";
import { detailAddress } from "./ledgerNavigation";
import { ExpenseBreakdown } from "./Breakdown";
import { TaskRow } from "./TaskRow";
import { Link } from "./routes";
import { StatusBadge } from "./ui";
export function ExpenseOverview({ expense, actorId, tasks = [] }: {
    expense: Expense;
    actorId: number;
    tasks?: Task[];
}) {
    const own = expense.shares.find(s => s.debtor_id === actorId), allocation = expense.allocations.find(a => a.member_id === actorId);
    const payer = expense.original_payer_id === actorId;
    return <>
    <section className="expense-position" aria-label="Your position in this expense">
      <div><p className="eyebrow">{payer ? "You paid for this bill" : own ? "Your remaining share" : allocation ? "Your allocation" : "For your household"}</p>
        <strong className="position-amount">{money(payer ? expense.total_minor : own?.outstanding_minor ?? allocation?.amount_minor ?? 0)}</strong>
        <p>{payer ? `Your own allocation is ${money(allocation?.amount_minor ?? 0)}. Other participants originally owed ${money(expense.shares.reduce((n, s) => n + s.amount_minor, 0))}.` : own ? `${expense.original_payer} is the recipient. Only confirmed receipts and authorized adjustments reduce your balance.` : allocation ? "No amount due for your allocation." : "You were not included in this split. You can still read this household record."}</p>
      </div>{own && <Link id={`own-share-${own.id}`} className="button primary" href={detailAddress(expense.id, own.id)}>Review your share</Link>}
    </section>
    <div className="expense-facts"><span>Expense total <strong>{money(expense.total_minor)}</strong></span><span>Paid by <strong>{expense.original_payer}</strong></span><span className="balance">Total outstanding <strong>{money(expense.outstanding_minor)}</strong></span></div>
    <ExpenseBreakdown expense={expense}/>
    {tasks.length > 0 && <section className="surface" aria-label="Important actions"><div className="section-heading"><h2>Your next actions</h2><span className="count">{tasks.length}</span></div>{tasks.map(task => <TaskRow task={task} key={String(task.id)}/>)}</section>}
    <section className="surface" aria-label="Member share summaries"><div className="section-heading"><h2>Everyone's share</h2><span>Original allocation · remaining</span></div>
      <section aria-label="Amount per person"><ul className="share-summaries">{expense.allocations.map(allocation => {
            const share = expense.shares.find(s => s.debtor_id === allocation.member_id), self = allocation.member_id === actorId;
            return <li key={allocation.member_id} className={self ? "own-share" : undefined}><span className="member-avatar" aria-hidden="true">{allocation.display_name.slice(0, 1)}</span><div className="share-row-copy">
          <p className="allocation-values"><strong>{allocation.display_name}</strong><span>{money(allocation.amount_minor)}</span></p>{self && <span className="you-label">You</span>}
          {share ? <><p>Remaining: {money(share.outstanding_minor)}</p><StatusBadge status={share.status}/>{share.active_dispute_id && <span className="issue-label">Open issue</span>}</>
                    : allocation.member_id === expense.original_payer_id ? <p>Expense payer · no payable share</p> : <p>No amount due · zero allocation</p>}
        </div>{share && <Link id={`share-row-${share.id}`} className="row-link" href={detailAddress(expense.id, share.id)}>{self ? `You (${share.debtor})'s share` : `View ${share.debtor}'s share`}<span aria-hidden="true"> ↗</span></Link>}</li>;
        })}</ul></section>
    </section>
  </>;
}
