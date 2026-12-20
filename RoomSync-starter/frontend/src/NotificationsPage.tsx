import { useState } from "react";
import { ApiError, type HomeData, type InboxData, type Session } from "./api";
import { ActionForm, submitCommand, type SaveCommand } from "./ActionForm";
import { useResource } from "./resources";
import { Link, navigate, routeAddress, useRoute, useRouteFocus } from "./routes";
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from "./ui";
import { TaskRow } from "./TaskRow";
export function NotificationsPage({ session, home, refreshHome, onLogout }: {
    session: Session;
    home: HomeData | null;
    refreshHome: () => Promise<unknown>;
    onLogout: () => void;
}) {
    const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
    const resource = useResource<InboxData>("/notifications", onLogout, busy), inbox = resource.data;
    const route = useRoute();
    const tab = route.inboxView;
    useRouteFocus(route, Boolean(inbox));
    const save: SaveCommand = async (path, draft) => {
        resource.cancel();
        setBusy(true);
        setNotice("");
        try {
            await submitCommand(session.viewer.id, path, draft);
            try {
                await Promise.all([resource.load(), refreshHome()]);
            }
            catch {
                setNotice("Action recorded. Refresh to read the latest state; do not submit it again.");
            }
            return true;
        }
        catch (e) {
            if (e instanceof ApiError && e.status === 401)
                onLogout();
            else
                setNotice(e instanceof Error ? e.message : "Unable to save this action.");
            return false;
        }
        finally {
            setBusy(false);
        }
    };
    return <><PageHeader title="Inbox" eyebrow="Your private updates" description="Decisions you can make, and a record of what's changed." action={<Button intent="quiet" disabled={busy} onClick={() => void Promise.all([resource.load(), refreshHome()]).catch(() => { })}>Refresh notifications</Button>}/>
    {notice && <p role="status" className="notice">{notice}</p>}{resource.error && <ErrorState message={resource.error} retry={() => void resource.load().catch(() => { })}/>}
    {!inbox && !resource.error && <LoadingState />}
    {inbox && <><div className="tabs" role="tablist" aria-label="Inbox views" onKeyDown={e => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            const next = e.key === "Home" ? "todo" : e.key === "End" ? "updates" : tab === "todo" ? "updates" : "todo";
            navigate(routeAddress({ ...route, inboxView: next }));
            requestAnimationFrame(() => document.getElementById(`inbox-${next}`)?.focus());
        } }}><button id="inbox-todo" role="tab" tabIndex={tab === "todo" ? 0 : -1} aria-selected={tab === "todo"} aria-controls="inbox-content" onClick={() => navigate(routeAddress({ ...route, inboxView: "todo" }))}>To do {home ? `(${home.tasks.length}${home.tasks_truncated ? " shown" : ""})` : ""}</button><button id="inbox-updates" role="tab" tabIndex={tab === "updates" ? 0 : -1} aria-selected={tab === "updates"} aria-controls="inbox-content" onClick={() => navigate(routeAddress({ ...route, inboxView: "updates" }))}>Updates ({inbox.notifications.filter(n => !n.read).length} recent unread)</button></div>
      <section className="surface" id="inbox-content" role="tabpanel" aria-labelledby={`inbox-${tab}`}><h2>{tab === "todo" ? "To do" : "Updates"}</h2>
        {tab === "todo" ? home ? home.tasks.length ? <div className="task-list">{home.tasks.map(task => <TaskRow key={String(task.id)} task={task}/>)}</div> : <EmptyState title="Nothing waiting for you">You're up to date. Reading an update and completing a decision are separate actions.</EmptyState> : <p role="status">Current actions are unavailable. Refresh to try again.</p>
                : inbox.notifications.length ? <ol className="notification-list">{inbox.notifications.map(n => <li className={n.read ? "read" : "unread"} key={n.id}><div className="notification-heading"><span className="status-dot" aria-hidden="true"/><strong>{n.label}</strong><time>{new Date(n.created_at).toLocaleString()}</time></div>
              <p className="muted">{n.group_name ?? "Private history"}{n.expense_name ? ` · ${n.expense_name}` : ""}</p><p>{n.body}</p><div className="actions"><Link className="button secondary" href={n.href}>Open related record</Link><ActionForm actorId={session.viewer.id} path={`/notifications/${n.id}/read`} primary={false} available={!n.read} busy={busy} save={save} label={`Mark notification #${n.id} read`} build={() => ({})}/>{n.read && <span>Read</span>}</div>
            </li>)}</ol> : <EmptyState title="No updates yet">Updates appear after real household activity and scheduled in-app reminders.</EmptyState>}
      </section><details className="secondary-action"><summary>Reminder preferences</summary><p>Private collection reminders are {inbox.collection_enabled ? "enabled" : "disabled"}. At most one per applicable share or action in 24 hours.</p><ActionForm key={String(inbox.collection_enabled)} actorId={session.viewer.id} path="/reminder-preferences" busy={busy} save={save} label="Save reminder preference" fields={[{ name: "enabled", label: "Enable private collection reminders", type: "checkbox", optional: true, initial: inbox.collection_enabled ? "yes" : "" }]} build={v => ({ collection_enabled: v.enabled === "yes" })}/></details>
      <p className="scope-note">Only you can read this Inbox. Updates show the latest 200 authorized notices. Completed decisions stay in the record.</p>
    </>}
  </>;
}
