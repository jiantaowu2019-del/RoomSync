import { money, type Share } from "./api";
export function Timeline({ share }: {
    share: Share;
}) {
    const events: {
        key: string;
        at: string;
        title: string;
        body: string;
        reportId?: number;
    }[] = [];
    for (const p of share.payments) {
        events.push({ key: `report-${p.id}`, reportId: p.id, at: p.created_at, title: `${share.debtor} reported ${money(p.amount_minor)}`, body: "A report does not confirm receipt." });
        if (p.decided_at)
            events.push({ key: `decision-${p.id}`, at: p.decided_at, title: p.status === "CONFIRMED" ? "Receipt confirmed" : `${share.recipient} rejected the report`, body: p.status === "CONFIRMED" ? `${share.recipient} confirmed receipt: ${money(p.confirmed_minor ?? p.amount_minor)}` : `Reason: ${p.reason ?? ""}` });
    }
    for (const w of share.waivers)
        events.push({ key: `waiver-${w.id}`, at: w.created_at, title: `${w.authorized_by_name} waived ${money(w.amount_minor)}`, body: w.reason });
    for (const r of share.redistributions)
        events.push({ key: `redistribution-${r.id}`, at: r.created_at, title: `Proposal #${r.proposal_id} executed: ${r.delta_minor < 0 ? "−" : "+"}${money(Math.abs(r.delta_minor))}`, body: r.reason });
    for (const d of share.due_history)
        events.push({ key: `date-${d.id}`, at: d.created_at, title: `${d.actor} changed the due date`, body: `${new Date(d.due_at).toLocaleString()} · ${d.reason}` });
    for (const e of share.extensions) {
        events.push({ key: `extension-${e.id}`, at: e.created_at, title: `${e.actor} requested an extension`, body: `${new Date(e.proposed_due_at).toLocaleString()} · ${e.reason}` });
        if (e.decided_at)
            events.push({ key: `extension-decision-${e.id}`, at: e.decided_at, title: `${e.decided_by} ${e.accepted ? "approved" : "rejected"} the extension`, body: e.decision_reason ?? "" });
    }
    for (const d of share.disputes) {
        events.push({ key: `dispute-${d.id}`, at: d.created_at, title: `${d.opened_by_name} raised an issue about ${money(d.claimed_minor)}`, body: d.reason });
        if (d.lifecycle_event)
            events.push({ key: `close-${d.id}`, at: d.lifecycle_event.created_at, title: `${d.lifecycle_event.actor} ${d.status === "RESOLVED" ? "resolved" : "withdrew"} the issue`, body: "Balance unchanged by this decision." });
    }
    events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime() || a.key.localeCompare(b.key));
    return <section className="timeline-section" aria-label={`${share.debtor}'s timeline`}><h3>Record timeline</h3>{events.length ? <ol className="timeline">{events.map(event => <li key={event.key} data-payment-report={event.reportId}><span className="timeline-point" aria-hidden="true"/><div><strong>{event.title}</strong><time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time><p>{event.body}</p></div></li>)}</ol> : <p>No settlement or adjustment events yet.</p>}</section>;
}
