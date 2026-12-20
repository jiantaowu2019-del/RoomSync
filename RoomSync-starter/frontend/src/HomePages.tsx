import { useState, type FormEvent } from "react";
import { ApiError, submit, type Group, type HomeData, type Session } from "./api";
import { Link, navigate, routeAddress, useRouteFocus, type Route } from "./routes";
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from "./ui";
import { TaskRow } from "./TaskRow";
function GroupCard({ group }: {
    group: Group;
}) {
    return <Link className="group-card" href={group.status === "left" ? `/history?history_group=${group.id}` : `/groups/${group.id}`}>
    <span className="group-avatar" aria-hidden="true">{group.name.slice(0, 1)}</span><span><strong>{group.name}</strong><small>{group.status === "left" ? "Your previous household · History" : "Open household ledger"}</small></span><span aria-hidden="true">↗</span>
  </Link>;
}
export function HomePages({ session, route, data, error, refresh, logout }: {
    session: Session;
    route: Route;
    data: HomeData | null;
    error: string;
    refresh: () => Promise<unknown>;
    logout: () => void;
}) {
    const [busy, setBusy] = useState(false), [failure, setFailure] = useState(""), [name, setName] = useState(() => sessionStorage.getItem(`roomsync:group-name:${session.viewer.id}`) ?? "");
    const directory = route.page === "groups";
    useRouteFocus(route, Boolean(data));
    async function accept(group: Group) {
        setBusy(true);
        setFailure("");
        try {
            await submit(`/groups/${group.id}/join`, JSON.stringify({ invitation_id: group.invitation_id }));
            void refresh().catch(() => { });
            navigate(`/groups/${group.id}`);
        }
        catch (e) {
            if (e instanceof ApiError && e.status === 401)
                logout();
            else
                setFailure(e instanceof Error ? e.message : "Could not accept this invitation.");
        }
        finally {
            setBusy(false);
        }
    }
    async function create(event: FormEvent) {
        event.preventDefault();
        setBusy(true);
        setFailure("");
        const store = `roomsync:create-group:${session.viewer.id}:${name.trim()}`;
        const key = sessionStorage.getItem(store) ?? crypto.randomUUID();
        sessionStorage.setItem(store, key);
        try {
            const result = await submit<{
                id: number;
            }>("/groups", JSON.stringify({ name: name.trim() }), key);
            sessionStorage.removeItem(store);
            sessionStorage.removeItem(`roomsync:group-name:${session.viewer.id}`);
            setName("");
            void refresh().catch(() => { });
            navigate(`/groups/${result.id}`);
        }
        catch (e) {
            if (e instanceof ApiError && e.status === 401)
                logout();
            else
                setFailure(e instanceof Error ? e.message : "Could not create this group. Retry safely with the same name.");
        }
        finally {
            setBusy(false);
        }
    }
    const invitations = data?.groups.filter(g => g.status === "invited") ?? [];
    const active = data?.groups.filter(g => g.status === "active") ?? [];
    return <>
    <PageHeader title={directory ? route.view === "new" ? "Create a group" : "Groups" : `Welcome back, ${session.viewer.display_name}`} eyebrow={directory ? "Your shared spaces" : "Home"} description={directory ? "One place for each household. Keep every bill in context." : "A clear next step for the things you share."} action={<><Button intent="quiet" disabled={busy} onClick={() => void refresh().catch(() => { })}>Refresh</Button>{directory && route.view !== "new" && <Link className="button primary" href="/groups?view=new">Create group</Link>}</>}/>
    {(failure || error) && <ErrorState message={failure || error} retry={() => void refresh().catch(() => { })}/>}
    {!data && !error && <LoadingState />}
    {data && <>
      {!directory && <div className="home-metrics"><div><span>Needs your action{data.tasks_truncated ? " · shown" : ""}</span><strong>{data.tasks.length}</strong></div><div><span>Unread updates</span><strong>{data.unread_count}</strong></div><div><span>Active groups</span><strong>{active.length}</strong></div></div>}
      {invitations.length > 0 && <section className="surface invitation-section" aria-label="Your invitations"><div className="section-heading"><h2>You have an invitation</h2><span className="count">{invitations.length}</span></div><p>A shared ledger starts with the people in it.</p>{invitations.map(group => <div className="invitation-row" key={group.id}><span><strong>{group.name}</strong><small>Accept to see this group's expenses.</small></span><Button disabled={busy} onClick={() => void accept(group)}>Accept invitation to {group.name}</Button></div>)}</section>}
      {directory && route.view === "new" && <section className="surface composer narrow"><h2>Household details</h2><p>Give your shared home a name. Invite people next.</p>
        <form onSubmit={create}><label>Group name<input name="name" required maxLength={160} value={name} onChange={e => { setName(e.target.value); sessionStorage.setItem(`roomsync:group-name:${session.viewer.id}`, e.target.value); }} autoFocus/></label><div className="actions"><Button disabled={busy}>Create group</Button><Link className="button quiet" href="/groups">Cancel</Link></div></form>
      </section>}
      {!directory && <section className="surface" aria-label="Needs your action"><div className="section-heading"><h2>Needs your action</h2><Link href="/notifications">View Inbox</Link></div>
        {data.tasks.length ? <div className="task-list">{data.tasks.slice(0, 6).map(task => <TaskRow key={String(task.id)} task={task}/>)}</div>
                    : <EmptyState title={active.length ? "You're all caught up" : "Start your first shared ledger"} action={!active.length && <Link className="button primary" href="/groups?view=new">Create a group</Link>}>{active.length ? "There are no known actions waiting for you. New reports and decisions will appear here." : "Create a group, or accept an invitation above to join your household."}</EmptyState>}
        {data.tasks.length > 6 && <Link href="/notifications">See all current actions</Link>}
      </section>}
      <section aria-label="Your groups"><div className="section-heading"><h2>{directory ? "Active groups" : "Your groups"}</h2>{!directory && <Link href="/groups">All groups</Link>}</div>
        {active.length ? <div className="group-grid">{active.map(group => <GroupCard group={group} key={group.id}/>)}</div> : directory && route.view !== "new" && <EmptyState title="A home for your shared bills" action={<Link className="button primary" href="/groups?view=new">Create a group</Link>}>Create a group or accept an invitation. Your existing history stays separate.</EmptyState>}
      </section>
      {directory && data.groups.some(g => g.status === "left") && <section><div className="section-heading"><h2>Previous groups</h2><Link href="/history">All history</Link></div><div className="group-grid">{data.groups.filter(g => g.status === "left").map(g => <GroupCard group={g} key={g.id}/>)}</div></section>}
    </>}
  </>;
}
