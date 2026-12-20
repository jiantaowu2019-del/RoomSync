import { type Share } from "./api";
import { ActionForm, localDate, utcDate, type SaveCommand } from "./ActionForm";

export function DuePanel({ share, actorId, busy, save }: { share: Share; actorId: number; busy: boolean; save: SaveCommand }) {
  const debtor = actorId === share.debtor_id;
  const recipient = actorId === share.recipient_id;
  return <section className="due-panel" id={`action-extension-share-${share.id}`} tabIndex={-1} aria-label={`${share.debtor}'s due date`}>
    <h4>Due date</h4>
    <p><time dateTime={share.due_at}>{new Date(share.due_at).toLocaleString()}</time> (your local time)</p>
    <p>Reminders never change balances. An Open dispute, pending payment or pending extension suspends collection reminders for the entire share.</p>
    {recipient && <ActionForm key={share.due_at} actorId={actorId} path={`/shares/${share.id}/due-date`} available={share.outstanding_minor > 0}
      busy={busy} save={save} label="Save due date" fields={[
        { name: "date", label: "Due date and time", type: "datetime-local", initial: localDate(share.due_at) },
        { name: "reason", label: "Due date reason", type: "textarea" },
      ]} build={v => ({ due_at: utcDate(v.date), reason: v.reason.trim() })} />}
    {debtor && <ActionForm actorId={actorId} path={`/shares/${share.id}/extensions`}
      available={share.outstanding_minor > 0 && !share.extensions.some(e => e.accepted === null)}
      busy={busy} save={save} label="Request extension" fields={[
        { name: "date", label: "Requested later date and time", type: "datetime-local" },
        { name: "reason", label: "Extension reason (visible to authorized members)", type: "textarea" },
      ]} build={v => ({ due_at: utcDate(v.date), reason: v.reason.trim() })} />}
    <ol>{share.extensions.map(extension => <li key={extension.id} id={`action-extension-request-${extension.id}`} tabIndex={-1}>
      {extension.actor} requested {new Date(extension.proposed_due_at).toLocaleString()}: {extension.reason}
      <p>{extension.accepted === null ? "Pending recipient decision" : `${extension.decided_by}: ${extension.accepted ? "Approved" : "Rejected"}. ${extension.decision_reason}`}</p>
      {recipient && <ActionForm actorId={actorId} path={`/extensions/${extension.id}/decision`} available={extension.accepted === null}
        busy={busy} save={save} label="Decide extension" fields={[
          { name: "decision", label: "Extension decision", type: "select", options: ["Approve", "Reject"] },
          { name: "reason", label: "Extension decision reason", type: "textarea" },
        ]} build={v => ({ accepted: v.decision === "Approve", reason: v.reason.trim() })} />}
    </li>)}</ol>
    {share.due_history.length > 0 && <details><summary>Due date history</summary><ol>{share.due_history.map(event => <li key={event.id}>
      {event.actor}: {new Date(event.due_at).toLocaleString()} — {event.reason}
    </li>)}</ol></details>}
  </section>;
}
