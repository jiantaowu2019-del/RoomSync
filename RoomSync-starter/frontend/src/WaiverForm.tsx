import { useState, type FormEvent } from "react";
import { money, parseCents, type Share } from "./api";
import { emptyWaiver, readWaiver, saveWaiver, type WaiverDraft } from "./waiverDraft";

export type SaveWaiver = (shareId: number, draft: WaiverDraft) => Promise<boolean>;

export function WaiverForm({ actorId, share, groupVisible, busy, save }: {
  actorId: number; share: Share; groupVisible: boolean; busy: boolean; save: SaveWaiver;
}) {
  const [draft, setDraft] = useState(() => readWaiver(actorId, share.id) ?? emptyWaiver());
  const amount = parseCents(draft.amount);
  const valid = amount !== null && amount <= share.outstanding_minor &&
    draft.reason.trim().length > 0 && draft.reason.trim().length <= 500;

  function edit(field: "amount" | "reason", value: string) {
    const next = { ...draft, [field]: value, key: crypto.randomUUID(), attempted: false };
    saveWaiver(actorId, share.id, next);
    setDraft(next);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (await save(share.id, draft)) setDraft(emptyWaiver());
    else setDraft(readWaiver(actorId, share.id) ?? emptyWaiver());
  }

  // Keep an uncertain operation recoverable even after it settled the share.
  if (share.outstanding_minor === 0 && !draft.attempted) return null;
  return <form className="waiver-entry" onSubmit={send}>
    <h4>Waive your receivable</h4>
    <p>A waiver gives up money owed to you. It is not a cash receipt and does not close the dispute. It cannot be reversed in this version.</p>
    <label>Waiver amount (USD)<input inputMode="decimal" required maxLength={20} value={draft.amount}
      disabled={busy || draft.attempted} onChange={event => edit("amount", event.currentTarget.value)} /></label>
    <label>Waiver reason<textarea required maxLength={500} value={draft.reason}
      disabled={busy || draft.attempted} onChange={event => edit("reason", event.currentTarget.value)} /></label>
    <p>{groupVisible ? "The reason is visible to active group members." : "Only the original two participants can see this reason."}</p>
    {draft.attempted ? <p>The previous waiver has an unknown result. Retry to recover that exact operation.</p>
      : valid ? <p>Waive {money(amount!)} for {share.debtor}. Remaining balance: {money(share.outstanding_minor)} → {money(share.outstanding_minor - amount!)}. Confirmed cash stays {money(share.confirmed_minor)}.</p>
      : <p>Enter a reason and a positive amount up to {money(share.outstanding_minor)}.</p>}
    <button disabled={busy || !draft.attempted && !valid}>
      {draft.attempted ? "Retry waiver" : `Confirm ${amount === null ? "waiver" : money(amount) + " waiver"}`}
    </button>
  </form>;
}
