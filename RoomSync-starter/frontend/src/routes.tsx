import { useEffect, useState, type AnchorHTMLAttributes } from "react";
export type ActionTarget = "payment" | "receipt" | "extension" | "vote" | "consent" | "acceptance" | "resolution";
export type Route = {
    page: "home" | "groups" | "group" | "history" | "inbox" | "missing";
    groupId: number | null;
    expenseId: number | null;
    shareId: number | null;
    view: "expenses" | "people" | "new" | "resolution";
    proposalId: number | null;
    paymentId: number | null;
    extensionId: number | null;
    inboxView: "todo" | "updates";
    historyGroupId: number | null;
    legacy: boolean;
    action: ActionTarget | null;
    invalid: boolean;
    key: string;
};
export function readRoute(address = window.location.href): Route {
    const url = new URL(address, window.location.origin), p = url.searchParams;
    let invalid = false;
    const id = (name: string) => {
        const raw = p.get(name);
        if (raw === null)
            return null;
        if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
            invalid = true;
            return null;
        }
        return Number(raw);
    };
    const match = /^\/groups\/([1-9][0-9]*)\/?$/.exec(url.pathname);
    const page = url.pathname === "/" ? "home" : url.pathname === "/groups" ? "groups" : match ? "group" : url.pathname === "/history" ? "history" : ["/notifications", "/inbox"].includes(url.pathname) ? "inbox" : "missing";
    const view = p.get("view") ?? "expenses";
    if (!["expenses", "people", "new", "resolution"].includes(view))
        invalid = true;
    const action = p.get("action");
    if (action && !["payment", "receipt", "extension", "vote", "consent", "acceptance", "resolution"].includes(action))
        invalid = true;
    const result: Route = { page, groupId: match ? Number(match[1]) : null, expenseId: id("expense"), shareId: id("share"),
        proposalId: id("proposal"), paymentId: id("payment"), extensionId: id("extension"), historyGroupId: id("history_group"),
        inboxView: p.get("stream") === "updates" ? "updates" : "todo", legacy: p.get("legacy") === "1", view: view as Route["view"], action: action as ActionTarget | null, invalid, key: url.pathname + url.search };
    result.invalid ||= Boolean(result.shareId && !result.expenseId || view === "resolution" && !result.shareId || result.proposalId && (!result.shareId || view !== "resolution") || result.paymentId && !result.shareId || result.extensionId && !result.shareId || result.groupId && !Number.isSafeInteger(result.groupId) || ["people", "new"].includes(view) && Boolean(result.expenseId || result.shareId));
    return result;
}
export function routeAddress(route: Partial<Omit<Route, "key" | "invalid">>) {
    const path = route.page === "group" ? `/groups/${route.groupId}` : route.page === "groups" ? "/groups" : route.page === "history" ? "/history" : route.page === "inbox" ? "/notifications" : "/";
    const p = new URLSearchParams();
    if (route.page === "inbox" && route.inboxView === "updates")
        p.set("stream", "updates");
    if (route.expenseId)
        p.set("expense", String(route.expenseId));
    if (route.shareId)
        p.set("share", String(route.shareId));
    if (route.view && route.view !== "expenses")
        p.set("view", route.view);
    if (route.proposalId)
        p.set("proposal", String(route.proposalId));
    if (route.action)
        p.set("action", route.action);
    if (route.paymentId)
        p.set("payment", String(route.paymentId));
    if (route.extensionId)
        p.set("extension", String(route.extensionId));
    if (route.page === "history" && route.historyGroupId)
        p.set("history_group", String(route.historyGroupId));
    if (route.page === "history" && route.legacy)
        p.set("legacy", "1");
    return path + (p.size ? "?" + p.toString() : "");
}
export function useRoute() {
    const [route, setRoute] = useState(readRoute);
    useEffect(() => {
        const read = () => setRoute(readRoute());
        window.addEventListener("popstate", read);
        window.addEventListener("roomsync:navigate", read);
        return () => { window.removeEventListener("popstate", read); window.removeEventListener("roomsync:navigate", read); };
    }, []);
    return route;
}
export function navigate(address: string, replace = false, focusTarget?: string) {
    const same = new URL(address, window.location.href).href === window.location.href;
    window.history[replace || same ? "replaceState" : "pushState"]({ returnFocus: focusTarget }, "", address);
    window.dispatchEvent(new Event("roomsync:navigate"));
}
export function Link({ href = "/", onClick, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
    return <a {...props} href={href} onClick={event => {
            onClick?.(event);
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.download || props.target)
                return;
            if (new URL(href, window.location.origin).origin !== window.location.origin)
                return;
            event.preventDefault();
            if (event.currentTarget.id)
                window.history.replaceState({ ...window.history.state, returnFocus: event.currentTarget.id }, "");
            navigate(href, false, event.currentTarget.dataset.focusTarget);
        }}>{children}</a>;
}
export function useRouteFocus(route: Route, ready: boolean) {
    useEffect(() => {
        if (!ready)
            return;
        const frame = requestAnimationFrame(() => {
            const actionId = route.action === "extension" ? `action-extension-${route.extensionId ? "request" : "share"}-${route.extensionId ?? route.shareId}` : route.action ? `action-${route.action}-${route.proposalId ?? route.paymentId ?? route.shareId}` : null;
            const fallback = route.view === "new" ? "new-expense-heading" : route.view === "people" ? "people-heading" : route.view === "resolution" ? "resolution-heading" : route.shareId ? "share-heading" : route.expenseId ? "expense-heading" : "page-heading";
            const target = document.getElementById(window.history.state?.returnFocus ?? actionId ?? (route.proposalId ? `proposal-${route.proposalId}` : fallback)) ?? (route.proposalId ? document.getElementById(`proposal-${route.proposalId}`) : null) ?? document.getElementById(fallback) ?? document.getElementById("page-heading") ?? document.getElementById("error-heading");
            target?.focus();
        });
        return () => cancelAnimationFrame(frame);
    }, [route.key, ready]);
}
