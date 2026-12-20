import { useEffect, useState, type FormEvent } from "react";
import { money, parseCents, type Member, type RemainderPolicy } from "./api";

export type ExpenseDraft = {
  description: string;
  total_minor: number;
  participant_ids: number[];
  remainder_policy: RemainderPolicy;
};

export function ExpenseForm({ members, payer, groupId, busy, save }: {
  members: Member[];
  payer: Member;
  groupId: number;
  busy: boolean;
  save: (draft: ExpenseDraft) => Promise<boolean>;
}) {
  const storageKey = `roomsync:expense-draft:${payer.id}:${groupId}`;
  const [initial] = useState(() => {
    try {
      const draft = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      if (draft && typeof draft.description === "string" && typeof draft.amount === "string" &&
          ["PAYER", "EVEN"].includes(draft.policy) && Array.isArray(draft.selected) &&
          draft.selected.every((id: unknown) => typeof id === "number" && Number.isSafeInteger(id) && id > 0)) return draft as {
            description: string; amount: string; policy: RemainderPolicy; selected: number[];
          };
    } catch { /* Ignore malformed tab-local drafts. */ }
    return { description: "", amount: "", policy: "PAYER" as RemainderPolicy, selected: [payer.id] };
  });
  const [description, setDescription] = useState(initial.description);
  const [selected, setSelected] = useState(() => Array.from(new Set([payer.id, ...initial.selected])));
  const [amount, setAmount] = useState(initial.amount);
  const [policy, setPolicy] = useState<RemainderPolicy>(initial.policy);
  useEffect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify({ description, selected, amount, policy }));
  }, [storageKey, description, selected, amount, policy]);
  const [submitting, setSubmitting] = useState(false);
  const blocked = busy || submitting;
  const participants = members.filter(member => selected.includes(member.id)).sort((a, b) =>
    Number(b.id === payer.id) - Number(a.id === payer.id) || a.id - b.id);
  const count = participants.length;
  const total = parseCents(amount);
  const canPreview = total !== null && count >= 2;
  const remainder = canPreview ? total % count : 0;
  const base = canPreview ? (total - remainder) / count : 0;
  const effectivePolicy = remainder ? policy : "PAYER";

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPreview || blocked) return;
    const form = event.currentTarget;
    const description = String(new FormData(form).get("description")).trim();
    setSubmitting(true);
    try { if (await save({
      description, total_minor: total,
      participant_ids: participants.map(member => member.id).sort((a, b) => a - b),
      remainder_policy: effectivePolicy,
    })) {
      sessionStorage.removeItem(storageKey);
      form.reset();
      setDescription("");
      setAmount("");
      setSelected([payer.id]);
      setPolicy("PAYER");
    } } finally { setSubmitting(false); }
  }

  return <section className="panel">
    <h2>Bill details</h2>
    <form onSubmit={submitExpense}>
      <label>Description<input name="description" placeholder="Groceries" required maxLength={160} disabled={blocked}
        value={description} onChange={event => setDescription(event.currentTarget.value)} /></label>
      <label>Total (USD)<input name="total" inputMode="decimal" placeholder="0.00" required maxLength={20}
        value={amount} disabled={blocked} onChange={event => setAmount(event.currentTarget.value)} /></label>
      <fieldset disabled={blocked}>
        <legend>Participants</legend>
        <button className="quiet" type="button" onClick={() => setSelected(members.map(member => member.id))}>
          Select all group members
        </button>
        {members.map(member => <label className="choice" key={member.id}>
          <input type="checkbox" checked={selected.includes(member.id)} disabled={member.id === payer.id}
            onChange={event => {
              const checked = event.currentTarget.checked;
              setSelected(previous => checked ? [...previous, member.id] : previous.filter(id => id !== member.id));
            }} />
          {member.display_name}{member.id === payer.id ? " (payer)" : ""}
        </label>)}
        <p aria-live="polite">{count} selected · At least 2 people, including the payer.</p>
      </fieldset>
      {remainder > 0 && <fieldset disabled={blocked}>
        <legend>Remainder</legend>
        <label className="choice"><input type="radio" name="remainder" checked={policy === "PAYER"}
          onChange={() => setPolicy("PAYER")} /> Payer covers remainder</label>
        <label className="choice"><input type="radio" name="remainder" checked={policy === "EVEN"}
          onChange={() => setPolicy("EVEN")} /> Distribute as evenly as possible</label>
      </fieldset>}
      {canPreview && <section aria-label="Allocation preview">
        <h3>Allocation preview</h3>
        <ul className="allocations">{participants.map((member, index) => {
          const extra = effectivePolicy === "PAYER" ? (index === 0 ? remainder : 0) : Number(index < remainder);
          return <li key={member.id}><span>{member.display_name}</span><strong>{money(base + extra)}</strong></li>;
        })}</ul>
      </section>}
      {amount !== "" && total === null && <p>Enter a positive USD amount with up to two decimal places.</p>}
      <button disabled={blocked || !canPreview}>Add expense</button>
    </form>
  </section>;
}
