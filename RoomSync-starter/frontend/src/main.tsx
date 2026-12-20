import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, money, submit, type Expense, type ExpenseRow, type GroupDetail, type HomeData, type Session } from "./api";
import { ExpenseForm, type ExpenseDraft } from "./ExpenseForm";
import { PaymentReturn } from "./PaymentReturn";
import { reportPayment, type PaymentDraft } from "./paymentDraft";
import { submitStatement, type StatementDraft } from "./statementDraft";
import { submitWaiver, type WaiverDraft } from "./waiverDraft";
import { submitClosure, type ClosureDraft } from "./disputeLifecycle";
import { ActionForm, submitCommand, type SaveCommand } from "./ActionForm";
import { ShareDetail } from "./ShareDetail";
import { ExpenseOverview } from "./ExpenseOverview";
import { NotificationsPage } from "./NotificationsPage";
import { HomePages } from "./HomePages";
import { AppShell } from "./AppShell";
import { useResource } from "./resources";
import { Link, navigate, routeAddress, useRoute, useRouteFocus, type Route } from "./routes";
import { Breadcrumb, Button, ConfirmationProvider, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from "./ui";
import { TaskRow } from "./TaskRow";
import "./styles.css";
function errorMessage(error: unknown) { return error instanceof ApiError ? error.message : "Unable to reach RoomSync. Retry safely to check what was saved."; }
function Login({ onLogin }: {
    onLogin: (session: Session) => void;
}) {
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
        }
        catch (error) {
            setError(errorMessage(error));
        }
        finally {
            setBusy(false);
        }
    }
    return <section className="login-layout"><div className="login-story"><span className="brand"><span className="brand-mark" aria-hidden="true">R</span>RoomSync</span><h1>A little clarity for the things you share.</h1><p>Keep household bills, payments and decisions in one considerate place.</p><div className="login-illustration" aria-hidden="true"><span>Shared home</span><strong>One clear ledger.</strong><i>↗</i></div></div><div className="surface login">
    <p className="eyebrow">Welcome to your shared ledger</p><h2>Sign in to RoomSync</h2><p>Use your provisioned household account.</p>
    <form onSubmit={login}>
      <label>Username<input name="username" autoComplete="username" required/></label>
      <label>Password<input name="password" autoComplete="current-password" type="password" required/></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={busy}>Sign in</button>
    </form>
  </div></section>;
}
function Ledger({ session, route, home, refreshHome, onLogout }: {
    session: Session;
    route: Route;
    home: HomeData | null;
    refreshHome: () => Promise<unknown>;
    onLogout: () => void;
}) {
    const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
    const pending = useRef(new Map<string, string>());
    const groupId = route.page === "group" ? route.groupId : null, history = route.page === "history";
    const groupResource = useResource<GroupDetail>(groupId ? `/groups/${groupId}` : null, onLogout, busy);
    const rowsResource = useResource<ExpenseRow[]>(history ? "/expenses" : `/groups/${groupId}/expenses`, onLogout, busy);
    const expenseResource = useResource<Expense>(route.expenseId && !route.invalid ? `/expenses/${route.expenseId}` : null, onLogout, busy, route.key);
    const group = groupResource.data, allRows = rowsResource.data, expense = expenseResource.data;
    const rows = allRows?.filter(r => history ? route.historyGroupId ? r.group_id === route.historyGroupId : route.legacy ? r.group_id === null : true : true) ?? [];
    const share = expense?.shares.find(s => s.id === route.shareId);
    const relatedGroup = home?.groups.find(g => g.id === route.historyGroupId);
    const historyName = relatedGroup?.name ?? rows.find(r => r.group_id === route.historyGroupId)?.group_name ?? "Group history";
    const loading = groupResource.loading || rowsResource.loading || expenseResource.loading;
    const readError = groupResource.error || rowsResource.error || expenseResource.error;
    const invalidParent = expense && (groupId ? expense.group_id !== groupId : !allRows?.some(r => r.id === expense.id) || Boolean(route.historyGroupId && expense.group_id !== route.historyGroupId) || Boolean(route.legacy && expense.group_id !== null));
    const invalidTarget = route.invalid || Boolean(route.shareId && expense && !share || route.proposalId && expense && !expense.proposals.some(p => p.id === route.proposalId && share?.disputes.some(d => d.id === p.dispute_id)) || route.paymentId && share && !share.payments.some(p => p.id === route.paymentId) || route.extensionId && share && !share.extensions.some(e => e.id === route.extensionId));
    useRouteFocus(route, !loading);
    useEffect(() => {
        if (history && expense?.viewer_active && expense.group_id && !loading)
            navigate(routeAddress({ ...route, page: "group", groupId: expense.group_id, historyGroupId: null, legacy: false }), true);
    }, [history, expense?.id, expense?.viewer_active, loading, route.key]);
    const base = { ...route, expenseId: null, shareId: null, proposalId: null, paymentId: null, extensionId: null, action: null, view: "expenses" as const };
    const record = (id: number) => routeAddress({ ...base, expenseId: id });
    const cancel = () => { groupResource.cancel(); rowsResource.cancel(); expenseResource.cancel(); };
    const refresh = async () => { await Promise.all([groupResource.load(), rowsResource.load(), expenseResource.load(), refreshHome()]); };
    async function reload() {
        cancel();
        setBusy(true);
        try {
            await refresh();
        }
        catch { /* Read errors are rendered by the scoped resources. */ }
        finally {
            setBusy(false);
        }
    }
    async function run(action: () => Promise<void>) {
        cancel();
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await action();
            return true;
        }
        catch (e) {
            if (e instanceof ApiError && e.status === 401)
                onLogout();
            else
                setError(errorMessage(e));
            return false;
        }
        finally {
            setBusy(false);
        }
    }
    async function afterWrite(message = "Action recorded.") {
        setNotice(message);
        try {
            await refresh();
        }
        catch {
            setNotice(`${message} Unable to reload the latest view. Refresh to see it; do not submit it again.`);
        }
    }
    async function write(path: string, fields: object) {
        const body = JSON.stringify(fields), fingerprint = path + "\n" + body, key = pending.current.get(fingerprint) ?? crypto.randomUUID();
        pending.current.set(fingerprint, key);
        try {
            await submit(path, body, key);
            pending.current.delete(fingerprint);
        }
        catch (e) {
            if (e instanceof ApiError && e.status < 500)
                pending.current.delete(fingerprint);
            throw e;
        }
    }
    async function addExpense(draft: ExpenseDraft) {
        if (!group)
            return false;
        const path = `/groups/${group.id}/expenses`;
        return run(async () => {
            const body = JSON.stringify(draft), digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path + "\n" + body));
            const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
            const store = `roomsync:expense:${session.viewer.id}:${fingerprint}`, key = sessionStorage.getItem(store) ?? crypto.randomUUID();
            sessionStorage.setItem(store, key);
            let result: {
                id: number;
            };
            try {
                result = await submit(path, body, key);
            }
            catch (e) {
                if (e instanceof ApiError && e.status === 422)
                    sessionStorage.removeItem(store);
                throw e;
            }
            sessionStorage.removeItem(store);
            setNotice("Expense added. Each original allocation is now recorded.");
            navigate(routeAddress({ page: "group", groupId: group.id, expenseId: result.id }));
            void rowsResource.load().catch(() => setNotice("Expense saved. Refresh the ledger to read its latest list; do not submit it again."));
            void refreshHome().catch(() => { });
        });
    }
    const report = (id: number, draft: PaymentDraft) => run(async () => { if (!expense)
        return; await reportPayment(session.viewer.id, expense.id, id, draft); await afterWrite("Transfer reported. The recipient still needs to confirm receipt."); });
    const saveStatement = (path: string, draft: StatementDraft) => run(async () => {
        await submitStatement(session.viewer.id, path, draft);
        if (path.endsWith("/disputes"))
            navigate(routeAddress({ ...route, shareId: Number(path.split("/")[2]), view: "resolution", proposalId: null, action: null }));
        await afterWrite(path.endsWith("/disputes") ? "Issue opened. Choose a resolution path when ready; no vote has started." : "Response added.");
    });
    const saveWaiver = (id: number, draft: WaiverDraft) => run(async () => { await submitWaiver(session.viewer.id, id, draft); await afterWrite("Waiver recorded. Confirmed cash and the original issue remain unchanged."); });
    const close = (id: number, draft: ClosureDraft) => run(async () => { await submitClosure(session.viewer.id, id, draft); await afterWrite("Dispute action recorded. The balance is unchanged."); });
    const saveCommand: SaveCommand = (path, draft) => run(async () => {
        await submitCommand(session.viewer.id, path, draft);
        if (path.endsWith("/exit")) {
            void refreshHome().catch(() => { });
            navigate(routeAddress({ page: "history", historyGroupId: groupId }));
            return;
        }
        await afterWrite();
    });
    const update = async (path: string, fields: object) => { await run(async () => { await write(path, fields); await afterWrite(path.endsWith("/confirm") ? "Receipt confirmed. The balance has been updated." : "Report rejected. No balance was deducted."); }); };
    async function invite(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!group)
            return;
        const form = event.currentTarget, username = String(new FormData(form).get("username")).trim();
        await run(async () => { await submit(`/groups/${group.id}/invitations`, JSON.stringify({ username })); form.reset(); await afterWrite("Invitation saved."); });
    }
    const exportHistory = <div className="history-export"><a className="text-link" href="/api/history/export" download>Export all your authorized history</a><small>Includes every authorized historical expense, across groups and filters. It does not export only this filtered list.</small></div>;
    if (route.invalid || invalidTarget || invalidParent)
        return <><Breadcrumb items={[{ label: history ? "History" : "Groups", href: history ? "/history" : "/groups" }]}/><ErrorState message="This record or action does not belong to the requested view, or you do not have access. Use the original authorized link."/>{expense && !invalidParent && <Link href={record(expense.id)}>Back to expense overview</Link>}</>;
    if (readError && (!allRows || groupId && !group || route.expenseId && !expense))
        return <><ErrorState message={groupId ? "This group is unavailable or you do not have access." : "This record is unavailable or you do not have access."} retry={() => void refresh().catch(() => { })}/>{groupId && <ActionForm actorId={session.viewer.id} path={`/groups/${groupId}/exit`} available={false} busy={busy} save={saveCommand} label="Exit group" build={() => ({})}/>}</>;
    const crumbs = [{ label: history ? "History" : "Groups", href: history ? "/history" : "/groups" }, ...(group ? [{ label: group.name, href: `/groups/${group.id}`, focusId: route.expenseId ? `expense-row-${route.expenseId}` : undefined }] : history && route.historyGroupId ? [{ label: historyName, href: routeAddress(base) }] : []), ...(expense ? [{ label: expense.description, href: record(expense.id) }] : []), ...(share ? [{ label: `${share.debtor}'s share`, href: routeAddress({ ...route, view: "expenses", proposalId: null, action: null, paymentId: null, extensionId: null }) }] : []), ...(route.view === "resolution" ? [{ label: "Resolution" }] : [])];
    return <><Breadcrumb items={crumbs}/>{readError && !notice && <p className="notice" role="status">Unable to read the latest state. Showing the last successfully loaded record; refresh before deciding.</p>}{error && <p className="error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
    {loading && !allRows && <LoadingState />}
    {allRows && (!groupId || group) && <>
      {!route.expenseId && <PageHeader title={group?.name ?? (route.historyGroupId ? historyName : "History")} eyebrow={history ? "Your retained records" : `${group!.members.length} active ${group!.members.length === 1 ? "member" : "members"}`} description={history ? "Original records, current authorized settlement and the decisions that explain them." : "A clear view of the bills you share."} action={<><Button intent="quiet" disabled={busy} onClick={() => void reload()}>Refresh</Button>{group && <Link className={`button ${group.members.length >= 2 ? "primary" : "secondary"}`} href={routeAddress({ ...base, view: group.members.length >= 2 ? "new" : "people" })}>{group.members.length >= 2 ? "Add expense" : "Invite someone"}</Link>}</>}/>}
      {group && !route.expenseId && <nav className="section-tabs" aria-label="Group navigation"><Link href={routeAddress(base)} aria-current={route.view === "expenses" ? "page" : undefined}>Expenses</Link><Link href={routeAddress({ ...base, view: "people" })} aria-current={route.view === "people" ? "page" : undefined}>People & settings</Link></nav>}
      {history && !route.expenseId && <><nav className="history-filters" aria-label="History filters"><Link href="/history" aria-current={!route.historyGroupId && !route.legacy ? "page" : undefined}>All history</Link><Link href="/history?legacy=1" aria-current={route.legacy ? "page" : undefined}>Private two-person bills</Link>{Array.from(new Map(allRows.filter(r => r.group_id !== null).map(r => [r.group_id, r.group_name])).entries()).map(([id, name]) => <Link key={id} href={`/history?history_group=${id}`} aria-current={route.historyGroupId === id ? "page" : undefined}>{name}</Link>)}</nav>{exportHistory}</>}
      {group && route.view === "people" ? <section className="people-layout"><section className="surface"><h2 id="people-heading" tabIndex={-1}>People</h2><ul className="people-list">{group.members.map(m => <li key={m.id}><span className="member-avatar" aria-hidden="true">{m.display_name.slice(0, 1)}</span><strong>{m.display_name}{m.id === session.viewer.id ? " (You)" : ""}</strong><span>{m.id === group.creator_id ? "Group creator" : "Active member"}</span></li>)}</ul>
        {group.can_invite && <><h3>Invite a member</h3>{!group.creator_active && <p>The creator has left. You may invite the original creator back; other invitations require the active creator.</p>}<form onSubmit={invite}><label>Invite username<input name="username" required maxLength={64}/></label><Button disabled={busy}>Send invitation</Button></form></>}
      </section><section className="surface danger-zone"><h2>Your membership</h2><p>You can leave immediately. Your existing debts and relevant history remain, and rejoining requires a new invitation.</p><details><summary>Leave this group</summary><ActionForm actorId={session.viewer.id} path={`/groups/${group.id}/exit`} busy={busy} save={saveCommand} label="Exit group" build={() => ({})} confirmation="Exit this group now? Your outstanding debts and directly involved history remain. Unexecuted proposals whose electorate includes you are cancelled. You will need a new invitation to rejoin."/></details></section></section>
                : group && route.view === "new" ? group.members.length >= 2 ? <section className="composer"><PageHeader title="New expense" level={2} id="new-expense-heading" description="Record what you paid. Review every allocation before posting."/><ExpenseForm key={group.id} groupId={group.id} members={group.members} payer={session.viewer} busy={busy} save={addExpense}/></section> : <EmptyState title="Invite someone before splitting a bill" action={<Link className="button primary" href={routeAddress({ ...base, view: "people" })}>Invite someone</Link>}>An expense needs at least two participants, including its payer. Your draft will stay here.</EmptyState>
                    : <div className={`record-layout ${route.expenseId ? route.shareId ? "focused-record" : "with-selection" : "list-only"}`}>
        {!route.shareId && <section className="surface expense-list"><div className="section-heading"><h2 id="expense-list-heading" tabIndex={-1}>{history ? "Historical expenses" : "Group expenses"}</h2><span className="count">{rows.length}</span></div>
          {rows.length ? rows.map(row => <Link id={`expense-row-${row.id}`} className="expense-item" key={row.id} href={record(row.id)} aria-current={route.expenseId === row.id ? "page" : undefined}><span><strong>{row.description}</strong><small>Paid by {row.original_payer}{history && row.group_name ? ` · ${row.group_name}` : ""}</small></span><span><strong>{money(row.total_minor)}</strong><StatusBadge status={row.status}/></span></Link>)
                                : <EmptyState title={history ? "No records in this view" : group!.members.length < 2 ? "Your household starts here" : "No expenses yet"} action={!history && <Link className="button secondary" href={routeAddress({ ...base, view: group!.members.length < 2 ? "people" : "new" })}>{group!.members.length < 2 ? "Manage invitations" : "Post your first bill"}</Link>}>{history ? "Only authorized private or directly involved past records appear here. Try another filter or return to your groups." : group!.members.length < 2 ? "Invite someone you share bills with. Once they accept, you can post your first expense." : "Record a bill when someone pays for the household."}</EmptyState>}
        </section>}
        {route.expenseId && !expense && !expenseResource.error && <LoadingState />}
        {expense && <section className="surface detail">
          <div className="record-toolbar"><Button intent="quiet" disabled={busy} onClick={() => void reload()}>Refresh</Button></div>
          {route.action && <ActionStatus route={route} expense={expense}/>}
          {share ? <ShareDetail key={share.id} expense={expense} share={share} actorId={session.viewer.id} busy={busy} route={route} report={report} update={update} saveStatement={saveStatement} saveWaiver={saveWaiver} closeDispute={close} saveCommand={saveCommand}/>
                                : <><PageHeader title={expense.description} id="expense-heading" eyebrow="Expense overview" action={<StatusBadge status={expense.status}/>}/>{history && expense.group_id !== null && <p className="scope-note">You are viewing directly involved pre-exit history. Original settlement roles remain; new group actions require an accepted invitation.</p>}<ExpenseOverview expense={expense} actorId={session.viewer.id} tasks={home?.tasks.filter(t => t.expense_id === expense.id)}/></>}
          <details className="record-actions"><summary>Expense records & export</summary><a href={`/api/expenses/${expense.id}/export`} download>Export this expense</a><p>This download contains this expense's authorized financial and decision history.</p><section className="activity"><h3>Expense activity</h3><ol>{expense.audit.map(a => <li key={a.id}><strong>{a.actor}</strong> {({ PAYMENT_REJECTED: "rejected report", PAYMENT_CONFIRMED: "confirmed receipt", PAYMENT_REPORTED: "reported a payment", DISPUTE_OPENED: "opened a dispute", DISPUTE_RESPONSE_ADDED: "responded to a dispute" } as Record<string, string>)[a.kind] ?? a.kind.replaceAll("_", " ").toLowerCase()}<time>{new Date(a.created_at).toLocaleString()}</time></li>)}</ol></section></details>
          {history && exportHistory}
        </section>}
        {!route.expenseId && !history && <aside className="surface group-actions"><h2>Needs your action here</h2>{home ? home.tasks.filter(t => t.group_id === groupId).length ? home.tasks.filter(t => t.group_id === groupId).slice(0, 6).map(t => <TaskRow key={String(t.id)} task={t}/>) : <p>No known actions waiting. Your household records are up to date.</p> : <p>Current actions are unavailable. Refresh to try again.</p>}</aside>}
      </div>}
    </>}
  </>;
}
function ActionStatus({ route, expense }: {
    route: Route;
    expense: Expense;
}) {
    const share = expense.shares.find(s => s.id === route.shareId), proposal = expense.proposals.find(p => p.id === route.proposalId);
    let message = "";
    if (proposal && proposal.status !== "ACTIVE")
        message = `This proposal is ${proposal.status.replaceAll("_", " ").toLowerCase()}. Its decisions and history remain below; no new decision is required.`;
    else if (route.action === "receipt" && share?.payments.find(p => p.id === route.paymentId)?.status !== "REPORTED")
        message = "This payment report has already been decided. Review the recorded receipt decision below.";
    else if (route.action === "payment" && share?.outstanding_minor === 0)
        message = "This share is settled. No payment is due; the original records remain available.";
    else if (route.action === "extension" && route.extensionId && share?.extensions.find(x => x.id === route.extensionId)?.accepted !== null)
        message = "This extension request has already been decided. Its reason and decision remain below.";
    else if (route.action === "resolution" && !share?.active_dispute_id)
        message = "There is no Open issue on this share. Historical decisions remain available below.";
    return message ? <p className="notice" role="status">{message}</p> : null;
}
function App() {
    const [session, setSession] = useState<Session | null | undefined>(undefined), [failure, setFailure] = useState("");
    const logout = useCallback(() => setSession(null), []), route = useRoute();
    const sessionResource = useResource<Session>(session === undefined ? "/session" : null, logout);
    useEffect(() => { if (session === undefined && sessionResource.data)
        setSession(sessionResource.data); }, [session, sessionResource.data]);
    const home = useResource<HomeData>(session ? "/home" : null, logout);
    const signOut = async () => { try {
        await api("/session", { method: "DELETE" });
        logout();
    }
    catch (e) {
        setFailure(errorMessage(e));
    } };
    return <ConfirmationProvider>{session === undefined ? <main className="standalone">{sessionResource.error ? <ErrorState message={sessionResource.error} retry={() => void sessionResource.load().catch(() => { })}/> : <LoadingState />}</main> : session ? <AppShell session={session} route={route} home={home.data} signOut={() => void signOut()}>
    {failure && <p role="alert" className="error">{failure}</p>}
    {route.page === "home" || route.page === "groups" ? <HomePages session={session} route={route} data={home.data} error={home.error} refresh={home.load} logout={logout}/>
                : route.page === "inbox" ? <NotificationsPage session={session} home={home.data} refreshHome={home.load} onLogout={logout}/>
                    : route.page === "group" || route.page === "history" ? <Ledger session={session} route={route} home={home.data} refreshHome={home.load} onLogout={logout}/>
                        : <ErrorState message="This page does not exist. Return to your Home or groups."/>}
    <PaymentReturn key={session.viewer.id} actorId={session.viewer.id}/>
  </AppShell> : <main className="standalone"><Login onLogin={setSession}/></main>}</ConfirmationProvider>;
}
createRoot(document.getElementById("root")!).render(<App />);
