import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, money, submit, type Expense, type ExpenseRow, type GroupDetail, type Payment, type Session, type Share } from "./api";
import { ExpenseForm, type ExpenseDraft } from "./ExpenseForm";
import { GroupHome } from "./GroupHome";
import { useAutoRefresh } from "./useAutoRefresh";
import { PaymentReportForm } from "./PaymentReportForm";
import { PaymentReturn } from "./PaymentReturn";
import { reportPayment, type PaymentDraft } from "./paymentDraft";
import { type SaveStatement } from "./DisputePanel";
import { submitStatement, type StatementDraft } from "./statementDraft";
import { WaiverForm, type SaveWaiver } from "./WaiverForm";
import { submitWaiver, type WaiverDraft } from "./waiverDraft";
import { submitClosure, type ClosureDraft } from "./disputeLifecycle";
import { ActionForm, submitCommand, type SaveCommand } from "./ActionForm";
import { ResolutionWorkspace } from "./ResolutionWorkspace";
import { ExpenseOverview } from "./ExpenseOverview";
import { detailAddress, followLedger, navigateLedger, useLedgerLocation } from "./ledgerNavigation";
import { DuePanel } from "./DuePanel";
import { NotificationsPage } from "./NotificationsPage";
import "./styles.css";

const activity: Record<string, string> = {
  EXPENSE_CREATED: "created the expense",
  PAYMENT_REPORTED: "reported a payment",
  PAYMENT_CONFIRMED: "confirmed receipt",
  PAYMENT_REJECTED: "rejected the report",
  SHARE_WAIVED: "recorded a waiver",
  DISPUTE_OPENED: "opened a dispute",
  DISPUTE_RESPONSE_ADDED: "responded to a dispute",
  DISPUTE_RESOLVED: "accepted the recorded outcome and resolved a dispute",
  DISPUTE_WITHDRAWN: "withdrew a dispute",
};

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Unable to reach RoomSync. Try again.";
}

function badge(status: string) {
  const labels: Record<string, string> = {
    OPEN: "Open", UNPAID: "Unpaid", PAYMENT_REPORTED: "Payment reported",
    REPORTED: "Payment reported", CONFIRMED: "Receipt confirmed", REJECTED: "Rejected", SETTLED: "Settled",
    PARTIALLY_SETTLED: "Partially settled",
  };
  return <span className={"badge " + status.toLowerCase()}>{labels[status]}</span>;
}

function focusSection(id: string) {
  const heading = document.getElementById(id);
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

function Login({ onLogin }: { onLogin: (session: Session) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const fields = new FormData(event.currentTarget);
    try {
      await submit("/session", JSON.stringify({ username: fields.get("username"), password: fields.get("password") }));
      onLogin(await api<Session>("/session"));
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel login">
    <h1>Sign in to RoomSync</h1>
    <form onSubmit={login}>
      <label>Username<input name="username" autoComplete="username" required /></label>
      <label>Password<input name="password" autoComplete="current-password" type="password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={busy}>Sign in</button>
    </form>
  </section>;
}

function Ledger({ session, groupId, onLogout }: {
  session: Session; groupId: number | null; onLogout: () => void;
}) {
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [available, setAvailable] = useState(false);
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [selected, setSelected] = useState<Expense | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(true);
  const pending = useRef(new Map<string, string>());
  const selectedId = selected?.id;
  const location = useLedgerLocation();
  const requestedExpense = location.expenseId;
  const selectedShare = selected?.shares.find(share => share.id === location.shareId);
  const inDetail = location.shareId !== null || location.resolution;

  const openLedger = useCallback(async (id?: number, signal?: AbortSignal) => {
    const [detail, expenses] = await Promise.all([
      groupId === null ? Promise.resolve(null) : api<GroupDetail>(`/groups/${groupId}`, { signal }),
      api<ExpenseRow[]>(groupId === null ? "/expenses" : `/groups/${groupId}/expenses`, { signal }),
    ]);
    const nextId = id ?? expenses[0]?.id;
    const expense = nextId === undefined ? null : await api<Expense>("/expenses/" + nextId, { signal });
    if (signal?.aborted) return;
    if (expense && (groupId === null ? !expenses.some(row => row.id === expense.id) : expense.group_id !== groupId)) throw new ApiError(404, "Expense not found in this ledger.");
    const currentExpense = new URLSearchParams(window.location.search).get("expense");
    if (expense && currentExpense !== null && Number(currentExpense) !== expense.id) return expense;
    if (expense && currentExpense === null) {
      navigateLedger(detailAddress(expense.id), true);
    }
    setGroup(detail);
    setRows(expenses);
    setSelected(expense);
    setAvailable(true);
    setError("");
    return expense;
  }, [groupId]);

  const handleReadError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) onLogout();
    else if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      setAvailable(false);
      setGroup(null);
      setRows([]);
      setSelected(null);
      setError(groupId === null ? "Historical expenses are unavailable." : "This group is unavailable or you do not have access.");
    } else setError(errorMessage(error));
  }, [groupId, onLogout]);

  useEffect(() => {
    const initial = new AbortController();
    setBusy(true);
    if (requestedExpense === -1) { handleReadError(new ApiError(404, "Expense not found.")); setBusy(false); return; }
    openLedger(requestedExpense !== null && requestedExpense !== -1 ? requestedExpense : undefined, initial.signal)
      .catch(error => { if (!initial.signal.aborted) handleReadError(error); })
      .finally(() => { if (!initial.signal.aborted) setBusy(false); });
    return () => initial.abort();
  }, [openLedger, handleReadError, requestedExpense, location.shareId, location.resolution]);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      await openLedger(selectedId, signal);
    } catch (error) {
      if (!signal?.aborted) handleReadError(error);
      throw error;
    }
  }, [openLedger, selectedId, handleReadError]);
  const cancelRefresh = useAutoRefresh(refresh, !busy && available);

  async function run(action: () => Promise<void>) {
    cancelRefresh();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onLogout();
      else setError(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function write<T>(path: string, fields: object) {
    const body = JSON.stringify(fields);
    const fingerprint = path + "\n" + body;
    const key = pending.current.get(fingerprint) ?? crypto.randomUUID();
    pending.current.set(fingerprint, key);
    try {
      return await submit<T>(path, body, key);
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) pending.current.delete(fingerprint);
      throw error;
    }
  }

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!group) return;
    const form = event.currentTarget;
    const username = String(new FormData(form).get("username")).trim();
    void run(async () => {
      await submit(`/groups/${group.id}/invitations`, JSON.stringify({ username }));
      form.reset();
      setNotice("Invitation saved.");
    });
  }

  async function addExpense(draft: ExpenseDraft) {
    if (!group) return false;
    const path = `/groups/${group.id}/expenses`;
    return run(async () => {
      const body = JSON.stringify(draft);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path + "\n" + body));
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const storageKey = `roomsync:expense:${session.viewer.id}:${fingerprint}`;
      const key = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
      sessionStorage.setItem(storageKey, key);
      let result: { id: number };
      try {
        result = await submit<{ id: number }>(path, body, key);
      } catch (error) {
        if (error instanceof ApiError && error.status === 422) sessionStorage.removeItem(storageKey);
        throw error;
      }
      navigateLedger(detailAddress(result.id));
      await openLedger(result.id);
      sessionStorage.removeItem(storageKey);
    });
  }

  async function updatePayment(path: string, fields: object) {
    await run(async () => {
      await write(path, fields);
      await openLedger(selectedId);
      pending.current.delete(path + "\n" + JSON.stringify(fields));
    });
  }

  async function submitReport(shareId: number, draft: PaymentDraft) {
    if (!selected) return false;
    return run(async () => {
      await reportPayment(session.viewer.id, selected.id, shareId, draft);
      await openLedger(selected.id);
    });
  }

  async function saveStatement(path: string, draft: StatementDraft) {
    return run(async () => {
      await submitStatement(session.viewer.id, path, draft);
      const latest = await openLedger(selectedId);
      if (path.endsWith("/disputes") && latest && new URLSearchParams(window.location.search).get("expense") === String(latest.id)) {
        const shareId = Number(path.split("/")[2]);
        navigateLedger(detailAddress(latest.id, shareId, true));
      }
    });
  }

  async function saveWaiver(shareId: number, draft: WaiverDraft) {
    if (!selected) return false;
    return run(async () => {
      await submitWaiver(session.viewer.id, shareId, draft);
      try {
        await openLedger(selected.id);
      } catch (error) {
        // The POST succeeded. Do not turn a failed read into another waiver.
        handleReadError(error);
        setNotice("Waiver recorded. Unable to reload the ledger; refresh to see the latest balance. Do not submit it again.");
      }
    });
  }

  async function closeDispute(disputeId: number, draft: ClosureDraft) {
    return run(async () => {
      await submitClosure(session.viewer.id, disputeId, draft);
      try {
        await openLedger(selectedId);
      } catch (error) {
        handleReadError(error);
        setNotice("Dispute action recorded. Refresh to see its latest state; do not submit it again.");
      }
    });
  }

  const saveCommand: SaveCommand = (path, draft) => run(async () => {
    await submitCommand(session.viewer.id, path, draft);
    if (path.endsWith("/exit")) { window.location.assign("/"); return; }
    try { await openLedger(selectedId); }
    catch (error) {
      handleReadError(error);
      setNotice("Action recorded. Refresh to see its latest state; do not submit it again.");
    }
  });

  return <>
    <a className="back-link" href="/">Back to groups</a>
    <div className="page-heading">
      <div className="ledger-heading">
        <h1>{groupId === null ? "Historical expenses" : group?.name ?? (busy ? "Loading group…" : "Group unavailable")}</h1>
        <div className="group-heading">
          {group && !inDetail && <nav aria-label="Group shortcuts">
            <button type="button" className="quiet" onClick={() => focusSection("new-expense-heading")}>New expense</button>
            <button type="button" className="quiet" onClick={() => focusSection("expense-list-heading")}>View expenses</button>
          </nav>}
          {available && <button className="quiet" disabled={busy} onClick={() => void run(() => refresh())}>Refresh</button>}
        </div>
      </div>
      <div className="account">
        <span>{session.viewer.display_name}</span>
        <button className="quiet" disabled={busy} onClick={() => void run(async () => {
          await api("/session", { method: "DELETE" });
          onLogout();
        })}>Sign out</button>
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {groupId !== null && !inDetail && <ActionForm actorId={session.viewer.id} path={`/groups/${groupId}/exit`} available={group !== null}
      busy={busy} save={saveCommand} label="Exit group" build={() => ({})}
      confirmation="Exit immediately? Your outstanding debts and directly involved history remain. Any unexecuted proposal whose electorate includes you will be cancelled. You need a new invitation to rejoin." />}
    {groupId === null && <a className="secondary" href="/api/history/export" download>Export history JSON</a>}
    {!available && !error && <p>Loading expenses…</p>}
    {available && <div className={inDetail ? "workspace detail-page" : "workspace"}>
      <aside hidden={inDetail}>
        {group?.can_invite && <section className="panel">
          <h2>Invite a member</h2>
          {!group.creator_active && <p>The creator has left. Active members may invite the original creator back; other invitations require the active creator.</p>}
          <form onSubmit={invite}>
            <label>Invite username<input name="username" required maxLength={64} /></label>
            <button disabled={busy}>Send invitation</button>
          </form>
        </section>}
        {group && <ExpenseForm key={group.id} groupId={group.id} members={group.members} payer={session.viewer} busy={busy} save={addExpense} />}
        <section className="panel expense-list">
          <h2 id="expense-list-heading" tabIndex={-1}>{group ? "Group expenses" : "Historical expenses"}</h2>
          {rows.length === 0 && <p>{busy ? "Loading expenses…" : "No expenses yet."}</p>}
          {rows.map(row => <button type="button" key={row.id} className="expense-item"
            aria-current={selected?.id === row.id ? "true" : undefined} disabled={busy}
            onClick={() => navigateLedger(detailAddress(row.id))}>
            <span>{row.description}<small>Paid by {row.original_payer}{row.group_name ? ` · ${row.group_name}` : ""}</small></span>
            <span>{money(row.total_minor)}{badge(row.status)}</span>
          </button>)}
        </section>
      </aside>
      <div>
        {selected && (location.expenseId === null || selected.id === location.expenseId) ? <section className="panel detail">
          <div className="row title"><h2 id="detail-heading" tabIndex={-1}>{selected.description}</h2>{badge(selected.status)}</div>
          <a href={`/api/expenses/${selected.id}/export`} download>Export expense JSON</a>
          {selected.group_id !== null && !selected.viewer_active && <p>You are viewing directly involved pre-exit history. Original settlement roles remain; new group actions require an accepted invitation.</p>}
          <dl className="expense-summary">
            <div><dt>Paid by</dt><dd>{selected.original_payer}</dd></div>
            <div><dt>Total paid</dt><dd>{money(selected.total_minor)}</dd></div>
          </dl>
          <div className="balance">
            <span>Total outstanding</span>
            <strong>{money(selected.outstanding_minor)}</strong>
          </div>
          {selected.shares.length === 0 && <p>No payments are due for this expense.</p>}
          {selected.shares.length > 0 && !selected.allocations.some(allocation => allocation.member_id === session.viewer.id) &&
            <p>You have no allocation for this expense.</p>}
          {location.invalid || inDetail && !selectedShare ? <section role="alert"><p>This share is unavailable in this expense.</p><a href={detailAddress(selected.id)} onClick={followLedger}>Back to expense overview</a></section>
            : selectedShare ? <>
              <nav className="detail-navigation" aria-label="Expense navigation">
                <a href={detailAddress(selected.id)} onClick={followLedger}>Back to expense overview</a>
                <a href={detailAddress(selected.id, selectedShare.id)} onClick={followLedger}>Payments and share details</a>
                <a href={detailAddress(selected.id, selectedShare.id, true)} onClick={followLedger}>Resolution workspace</a>
              </nav>
              <ShareView key={selectedShare.id} share={selectedShare}
                actorId={session.viewer.id} expense={selected} report={submitReport}
                payer={selectedShare.debtor_id === session.viewer.id} recipient={selectedShare.recipient_id === session.viewer.id}
                resolution={location.resolution} groupVisible={selected.group_id !== null} busy={busy} update={updatePayment}
                saveStatement={saveStatement} saveWaiver={saveWaiver} closeDispute={closeDispute} saveCommand={saveCommand} />
              <details className="activity"><summary>Expense activity</summary><ol>{selected.audit.map(event => <li key={event.id}>
                <strong>{event.actor}</strong> {activity[event.kind] ?? event.kind}<time>{new Date(event.created_at).toLocaleString()}</time>
              </li>)}</ol></details>
            </> : <ExpenseOverview expense={selected} actorId={session.viewer.id} />}

        </section> : <section className="panel empty"><p>{busy ? "Loading expense details…" : "No expense selected."}</p></section>}
      </div>
    </div>}
  </>;
}

type Mutate = (path: string, body: object) => Promise<void>;

function ShareView({ share, payer, recipient, resolution, groupVisible, busy, update, actorId, expense, report, saveStatement, saveWaiver, closeDispute, saveCommand }: {
  share: Share; payer: boolean; recipient: boolean; resolution: boolean; groupVisible: boolean; busy: boolean; update: Mutate;
  actorId: number; expense: Expense; report: (shareId: number, draft: PaymentDraft) => Promise<boolean>;
  saveStatement: SaveStatement;
  saveWaiver: SaveWaiver;
  closeDispute: (disputeId: number, draft: ClosureDraft) => Promise<boolean>;
  saveCommand: SaveCommand;
}) {
  const progress = share.outstanding_minor === 0 ? "SETTLED" : share.confirmed_minor + share.waived_minor > 0 || share.outstanding_minor < share.amount_minor ? "PARTIALLY_SETTLED" : "UNPAID";
  return <section className="share" aria-label={`${share.debtor}'s share`}>
    <div className="row"><h3>{payer ? `You (${share.debtor})'s share` : `${share.debtor} → ${share.recipient}`}</h3>{badge(progress)}</div>
    {payer && <p>{share.debtor} → {share.recipient}</p>}
    {share.payment_pending && badge("PAYMENT_REPORTED")}
    <p>Original share: {money(share.amount_minor)} · Confirmed cash: {money(share.confirmed_minor)}</p>
    <p>Waiver: {money(share.waived_minor)}</p>
    <p>Redistribution: {share.redistributed_minor < 0 ? "−" : share.redistributed_minor > 0 ? "+" : ""}{money(Math.abs(share.redistributed_minor))}</p>
    {share.redistributions.length > 0 && <details><summary>Redistribution history</summary><ol>{share.redistributions.map(a => <li key={a.id}>
      Proposal #{a.proposal_id}: {a.delta_minor < 0 ? "−" : "+"}{money(Math.abs(a.delta_minor))}, recorded by {a.actor}. {a.reason}
      <time>{new Date(a.created_at).toLocaleString()}</time>
    </li>)}</ol></details>}
    {share.payment_pending && <p>Awaiting confirmation: {money(share.pending_minor)}</p>}
    <p>Remaining: {money(share.outstanding_minor)}</p>
    {share.waivers.length > 0 && <section className="waiver-history" aria-label={`${share.debtor}'s waiver history`}>
      <h4>Waiver history</h4>
      <ol>{share.waivers.map(waiver => <li key={waiver.id}>
        <strong>{waiver.authorized_by_name} waived {money(waiver.amount_minor)}</strong>
        <time dateTime={waiver.created_at}>{new Date(waiver.created_at).toLocaleString()}</time>
        <p className="statement-body">{waiver.reason}</p>
      </li>)}</ol>
    </section>}
    {resolution && <ResolutionWorkspace key={share.active_dispute_id ?? "new"} expense={expense} share={share} actorId={actorId} busy={busy} save={saveCommand}
      saveStatement={saveStatement} saveWaiver={saveWaiver} close={closeDispute} />}
    <details className="payment-schedule" open={!resolution}>
    <summary>Payments and schedule</summary>
    {payer && <PaymentReportForm key={`${share.id}:${share.outstanding_minor}:${share.payment_pending}`}
      actorId={actorId} expense={expense} share={share} busy={busy} report={report} />}
    {recipient && !resolution && <WaiverForm actorId={actorId} share={share} groupVisible={groupVisible} busy={busy} save={saveWaiver} />}
    {share.payments.map(payment => <div className="payment" key={payment.id}>
      <div className="row"><strong>{money(payment.amount_minor)} report</strong>{badge(payment.status)}</div>
      <p>Reported <time dateTime={payment.created_at}>{new Date(payment.created_at).toLocaleString()}</time></p>
      {payment.confirmed_minor !== null && <p>Confirmed receipt: {money(payment.confirmed_minor)}</p>}
      {payment.decided_at && <p>Decided <time dateTime={payment.decided_at}>{new Date(payment.decided_at).toLocaleString()}</time></p>}
      {payment.reason && <p>Reason: {payment.reason}</p>}
      {payment.status === "REPORTED" && (recipient
        ? <Decide payment={payment} groupVisible={groupVisible} busy={busy} update={update} />
        : <p>Waiting for {share.recipient} to confirm receipt.</p>)}
    </div>)}
    {!resolution && <section className="resolution-entry" aria-label="Resolution summary">
      <h4>Disputes and resolution</h4>
      <p>{share.active_dispute_id ? `Dispute #${share.active_dispute_id} is Open. Review its resolution paths and next actions.` : share.disputes.length ? "View preserved dispute and proposal history, or open a linked new dispute when eligible." : "Question this share? Open a dispute to start a guided resolution."}</p>
      <a className="secondary" href={detailAddress(expense.id, share.id, true)} onClick={followLedger}>Open resolution workspace</a>
    </section>}
    <DuePanel share={share} actorId={actorId} busy={busy} save={saveCommand} />
    </details>
  </section>;
}

function Decide({ payment, groupVisible, busy, update }: {
  payment: Payment; groupVisible: boolean; busy: boolean; update: Mutate;
}) {
  const [showReject, setShowReject] = useState(false);
  const path = `/payments/${payment.id}`;
  return <>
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
      <label>Rejection reason<textarea name="reason" required maxLength={500} /></label>
      {groupVisible && <p>Visible to group members.</p>}
      <button className="secondary" disabled={busy}>Submit rejection</button>
    </form>}
  </>;
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState("");
  const logout = useCallback(() => setSession(null), []);
  const path = window.location.pathname;
  const groupMatch = /^\/groups\/([1-9][0-9]*)\/?$/.exec(path);
  const groupId = groupMatch ? Number(groupMatch[1]) : null;
  const isGroup = groupId !== null && Number.isSafeInteger(groupId);
  useEffect(() => {
    api<Session>("/session").then(setSession).catch(error => {
      if (!(error instanceof ApiError && error.status === 401)) setError(errorMessage(error));
      setSession(null);
    });
  }, []);
  return <>
    <header className="masthead"><div><span className="mark" aria-hidden="true">R</span>RoomSync{session && <a className="inbox-link" href="/notifications">Notifications</a>}</div></header>
    <main>
      {error && <p className="error" role="alert">{error}</p>}
      {session === undefined ? <p>Loading RoomSync…</p> : session
        ? path === "/"
          ? <GroupHome session={session} onLogout={logout} />
          : path === "/notifications" ? <NotificationsPage session={session} onLogout={logout} />
          : isGroup || path === "/history"
            ? <Ledger session={session} groupId={groupId} onLogout={logout} />
            : <><h1>Page not found</h1><a className="back-link" href="/">Back to groups</a></>
        : <Login onLogin={next => { setError(""); setSession(next); }} />}
      {session && <PaymentReturn key={session.viewer.id} actorId={session.viewer.id} />}
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
