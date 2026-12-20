import { useId, useState, type FormEvent } from "react";
import { money, parseCents, type Dispute, type Share } from "./api";
import { emptyStatement, readStatement, saveStatement, type StatementDraft } from "./statementDraft";
import { useConfirm } from "./ui";
import { readClosure, type ClosureDraft } from "./disputeLifecycle";

export type SaveStatement = (path: string, draft: StatementDraft) => Promise<boolean>;

function StatementForm({ actorId, path, opening, available, remaining, busy, save }: {
  actorId: number; path: string; opening: boolean; available: boolean; remaining: number;
  busy: boolean; save: SaveStatement;
}) {
  const [draft, setDraft] = useState(() => readStatement(actorId, path) ?? emptyStatement());
  const inputId = useId();
  const amount = parseCents(draft.amount);
  const valid = draft.text.trim().length > 0 && draft.text.trim().length <= 2000 &&
    (!opening || amount !== null && amount <= remaining);

  function edit(field: "amount" | "text", value: string) {
    const next = { ...draft, [field]: value, key: crypto.randomUUID(), attempted: false };
    saveStatement(actorId, path, next);
    setDraft(next);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (await save(path, draft)) setDraft(emptyStatement());
    else setDraft(readStatement(actorId, path) ?? emptyStatement());
  }

  if (!available && !draft.attempted) return null;
  return <form className="statement-form" onSubmit={send}>
    {opening && <>
      <label htmlFor={inputId + "-amount"}>Disputed amount (USD)</label>
      <input id={inputId + "-amount"} inputMode="decimal" required maxLength={20} value={draft.amount}
        disabled={busy || draft.attempted} onChange={event => edit("amount", event.currentTarget.value)} />
    </>}
    <label htmlFor={inputId + "-text"}>{opening ? "Dispute reason" : "Response"}</label>
      <textarea id={inputId + "-text"} required maxLength={2000} value={draft.text} disabled={busy || draft.attempted}
        onChange={event => edit("text", event.currentTarget.value)} />
    {draft.attempted && <p>The previous submission has an unknown result. Retry to recover the saved response.</p>}
    {opening && !draft.attempted && <p>Use a positive amount up to the current balance of {money(remaining)}.</p>}
    <button disabled={busy || !draft.attempted && (!available || !valid)}>
      {draft.attempted ? opening ? "Retry dispute" : "Retry response" : opening ? "Open dispute" : "Add response"}
    </button>
  </form>;
}

type CloseDispute = (disputeId: number, draft: ClosureDraft) => Promise<boolean>;
const statusLabel = { OPEN: "Open", RESOLVED: "Resolved", WITHDRAWN: "Withdrawn" };

function TerminalActions({ actorId, share, thread, busy, close }: {
  actorId: number; share: Share; thread: Dispute; busy: boolean; close: CloseDispute;
}) {
  const confirm = useConfirm();
  const [pending, setPending] = useState(() => readClosure(actorId, thread.id));

  async function act(kind: "resolve" | "withdraw") {
    const draft: ClosureDraft = pending ?? {
      key: crypto.randomUUID(), kind, revision: share.active_dispute_revision ?? "", attempted: false,
    };
    if (!pending && !await confirm({ title: kind === "resolve" ? "Resolve this issue?" : "Withdraw this issue?", label: "Confirm action", message:
      `${kind === "resolve" ? "Accept the current recorded outcome and resolve" : "Withdraw"} dispute #${thread.id}?\n` +
      `Claim: ${money(thread.claimed_minor)}\nConfirmed cash: ${money(share.confirmed_minor)}\n` +
      `Waiver: ${money(share.waived_minor)}\nRemaining: ${money(share.outstanding_minor)}\n` +
      "This thread will become read-only and cannot reopen. Any unexecuted proposal will be cancelled. This action does not change the balance.",
    })) return;
    if (await close(thread.id, draft)) setPending(null);
    else setPending(readClosure(actorId, thread.id));
  }

  if (pending) return <div>
    <p>The previous {pending.kind} action has an unknown result. Recover the original operation.</p>
    <button disabled={busy} onClick={() => void act(pending.kind)}>Retry {pending.kind}</button>
  </div>;
  if (thread.status !== "OPEN") return null;
  return <div className="actions">
    <button disabled={busy} onClick={() => void act("resolve")}>Resolve dispute</button>
    <button className="quiet" disabled={busy} onClick={() => void act("withdraw")}>Withdraw dispute</button>
  </div>;
}

export function DisputePanel({ actorId, share, groupVisible, busy, save, close, discussionCollapsed = false }: {
  actorId: number; share: Share; groupVisible: boolean; busy: boolean; save: SaveStatement; close: CloseDispute; discussionCollapsed?: boolean;
}) {
  const active = share.disputes.find(thread => thread.id === share.active_dispute_id);
  const latest = share.disputes.at(-1);
  const debtor = actorId === share.debtor_id;
  const party = debtor || actorId === share.recipient_id;
  if (share.disputes.length === 0 && !debtor) return null;
  return <section className="dispute-panel" aria-label={`${share.debtor}'s dispute`}>
    <h4>Dispute{latest ? " · " + statusLabel[active?.status ?? latest.status] : ""}</h4>
    <p>{groupVisible ? "The full dispute and responses are visible to active group members and directly involved former members."
      : "Only the original two participants can see this dispute."}</p>
    <p>Disputes and responses do not change the balance or stop payments.</p>
    {debtor && <>
      {!active && latest && share.outstanding_minor > 0 && <p>Open a new dispute linked to dispute #{latest.id}. Closed threads cannot reopen.</p>}
      <StatementForm key={`opening:${share.id}:${latest?.id ?? 0}`} actorId={actorId} path={`/shares/${share.id}/disputes`}
        opening available={!active && share.can_open_dispute} remaining={share.outstanding_minor} busy={busy} save={save} />
    </>}
    {!active && share.outstanding_minor === 0 && <p>Settled shares cannot accept a new dispute.</p>}
    {share.disputes.length > 0 && <h5>Dispute history</h5>}
    {share.disputes.map(thread => <section className="dispute-thread" aria-label={`Dispute #${thread.id}`} key={thread.id}>
      <h5>#{thread.id} · {statusLabel[thread.status]}{thread.status !== "OPEN" ? " · Read-only" : ""}</h5>
      {thread.previous_dispute_id !== null && <p>Linked to dispute #{thread.previous_dispute_id}</p>}
      <p>Current balance: {money(share.outstanding_minor)}</p>
      <p>Claimed when opened: {money(thread.claimed_minor)}</p>
      <p>Balance when opened: {money(thread.outstanding_at_open_minor)}</p>
      <p>Opened by {thread.opened_by_name} <time dateTime={thread.created_at}>{new Date(thread.created_at).toLocaleString()}</time></p>
      <p className="statement-body">{thread.reason}</p>
      <details className="discussion-records" open={!discussionCollapsed && thread.status === "OPEN"}>
        <summary>Supporting discussion ({thread.responses.length} responses)</summary>
      <ol className="dispute-responses">{thread.responses.map(response => <li className="dispute-response" key={response.id}>
        <strong>{response.author}</strong><time dateTime={response.created_at}>{new Date(response.created_at).toLocaleString()}</time>
        <p className="statement-body">{response.body}</p>
      </li>)}</ol>
      {thread.lifecycle_event && <p>
        {statusLabel[thread.status]} by {thread.lifecycle_event.actor}
        <time dateTime={thread.lifecycle_event.created_at}>{new Date(thread.lifecycle_event.created_at).toLocaleString()}</time>.
        Recorded outcome: cash {money(thread.lifecycle_event.outcome.confirmed_minor)}, waiver {money(thread.lifecycle_event.outcome.waived_minor)}, remaining {money(thread.lifecycle_event.outcome.outstanding_minor)}.
      </p>}
      {party && <StatementForm actorId={actorId} path={`/disputes/${thread.id}/responses`}
        opening={false} available={thread.status === "OPEN"} remaining={share.outstanding_minor} busy={busy} save={save} />}
      </details>
      {debtor && <TerminalActions actorId={actorId} share={share} thread={thread} busy={busy} close={close} />}
    </section>)}
  </section>;
}
