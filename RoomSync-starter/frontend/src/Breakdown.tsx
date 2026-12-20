import { money, type Expense, type Share } from "./api";
export function ExpenseBreakdown({ expense }: {
    expense: Expense;
}) {
    const payable = expense.shares.reduce((n, s) => n + s.amount_minor, 0), cash = expense.shares.reduce((n, s) => n + s.confirmed_minor, 0), waiver = expense.shares.reduce((n, s) => n + s.waived_minor, 0);
    const pending = expense.shares.reduce((n, s) => n + s.pending_minor, 0);
    return <section className="reconciliation" aria-label="Expense settlement breakdown"><div className="section-heading"><h2>Where this bill stands</h2><span>Originally payable by others: <strong>{money(payable)}</strong></span></div>
    {payable > 0 ? <><div className="segmented-bar" role="img" aria-label={`${money(cash)} confirmed cash plus ${money(waiver)} waived plus ${money(expense.outstanding_minor)} remaining equals ${money(payable)} originally payable`}>
      <span className="cash-segment" style={{ width: `${cash / payable * 100}%` }}/><span className="waiver-segment" style={{ width: `${waiver / payable * 100}%` }}/><span className="remaining-segment" style={{ width: `${expense.outstanding_minor / payable * 100}%` }}/>
    </div><dl className="breakdown-legend"><div><dt><i className="legend-dot cash"/>Confirmed cash</dt><dd>{money(cash)}</dd></div><div><dt><i className="legend-dot waiver"/>Waived</dt><dd>{money(waiver)}</dd></div><div><dt><i className="legend-dot remaining"/>Remaining</dt><dd>{money(expense.outstanding_minor)}</dd></div></dl>
      {pending > 0 && <p className="muted">{money(pending)} reported and awaiting receipt confirmation — included in remaining.</p>}</> : <p>No payments are due. This bill has no payable shares.</p>}
  </section>;
}
export function ShareBreakdown({ share }: {
    share: Share;
}) {
    const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n))}`;
    return <section className="share-reconciliation" aria-label="Share reconciliation"><h3>How the balance is calculated</h3>
    <p>Original share: {money(share.amount_minor)} · Confirmed cash: {money(share.confirmed_minor)}</p>
    <p>Waiver: {money(share.waived_minor)}</p><p>Redistribution: {signed(share.redistributed_minor)}</p>
    <p className="equation">{money(share.amount_minor)} {share.redistributed_minor < 0 ? "−" : "+"} {money(Math.abs(share.redistributed_minor))} − {money(share.confirmed_minor)} − {money(share.waived_minor)} = <strong>{money(share.outstanding_minor)} remaining</strong></p>
  </section>;
}
