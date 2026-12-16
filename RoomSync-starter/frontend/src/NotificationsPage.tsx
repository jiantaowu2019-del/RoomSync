import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type Session } from "./api";
import { ActionForm, submitCommand, type SaveCommand } from "./ActionForm";
import { useAutoRefresh } from "./useAutoRefresh";

type Inbox = {
  collection_enabled: boolean;
  notifications: { id: number; kind: string; body: string; href: string; read: boolean; created_at: string }[];
  pending_actions: { id: number; kind: string; href: string }[];
};

export function NotificationsPage({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const result = await api<Inbox>("/notifications", { signal });
    if (!signal?.aborted) setInbox(result);
  }, []);
  const cancel = useAutoRefresh(load, !busy);
  useEffect(() => {
    const initial = new AbortController();
    load(initial.signal).catch(e => { if (!initial.signal.aborted) setError(e instanceof Error ? e.message : "Unable to load notifications."); });
    return () => initial.abort();
  }, [load]);
  const save: SaveCommand = async (path, draft) => {
    cancel(); setBusy(true); setError("");
    try {
      await submitCommand(session.viewer.id, path, draft);
      try { await load(); } catch { setError("Action recorded. Refresh to read its latest state; do not submit it again."); }
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onLogout();
      else setError(e instanceof Error ? e.message : "Unable to reach RoomSync.");
      return false;
    } finally { setBusy(false); }
  };
  return <>
    <a className="back-link" href="/">Back to groups</a>
    <h1>Private notifications</h1><p>Only {session.viewer.display_name} can read this inbox. No email, SMS or real payment service is used.</p>
    {error && <p role="alert">{error}</p>}
    <button className="quiet" disabled={busy} onClick={() => void load().catch(e => setError(String(e)))}>Refresh notifications</button>
    {inbox && <>
      <section className="panel"><h2>Pending actions</h2>
        {inbox.pending_actions.length === 0 && <p>No proposal actions are waiting.</p>}
        <ul>{inbox.pending_actions.map(action => <li key={`${action.id}:${action.kind}`}>
          <a href={action.href}>Proposal #{action.id}: {action.kind}</a>
        </li>)}</ul>
      </section>
      <section className="panel"><h2>Reminder preferences</h2>
        <p>Collection reminders are {inbox.collection_enabled ? "enabled" : "disabled"}. Each applicable action or share receives at most one automated reminder per 24 hours.</p>
        <ActionForm actorId={session.viewer.id} path="/reminder-preferences" busy={busy} save={save} label="Save reminder preference"
          fields={[{ name: "enabled", label: "Enable private collection reminders", type: "checkbox", optional: true, initial: inbox.collection_enabled ? "yes" : "" }]}
          build={v => ({ collection_enabled: v.enabled === "yes" })} />
      </section>
      <section className="panel"><h2>Delivered notifications</h2>
        {inbox.notifications.length === 0 && <p>No notifications delivered yet. Pending actions are separate from delivered reminders.</p>}
        <ol>{inbox.notifications.map(notice => <li key={notice.id}>
          <strong>{notice.kind}</strong> <time>{new Date(notice.created_at).toLocaleString()}</time>
          <p>{notice.body}</p><a href={notice.href}>Open related record</a>
          <ActionForm actorId={session.viewer.id} path={`/notifications/${notice.id}/read`} available={!notice.read}
            busy={busy} save={save} label={`Mark notification #${notice.id} read`} build={() => ({})} />
          {notice.read && <p>Read</p>}
        </li>)}</ol>
      </section>
    </>}
  </>;
}
