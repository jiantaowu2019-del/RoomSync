import { createContext, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "./routes";
export function Button({ intent = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    intent?: "primary" | "secondary" | "quiet" | "danger";
}) {
    return <button {...props} className={`button ${intent} ${className}`}/>;
}
const labels: Record<string, string> = { OPEN: "Open", UNPAID: "Unpaid", PARTIALLY_SETTLED: "Partly settled", PAYMENT_REPORTED: "Awaiting receipt", REPORTED: "Reported", CONFIRMED: "Receipt confirmed", REJECTED: "Rejected", SETTLED: "Settled", ACTIVE: "In progress", APPROVED: "Vote approved", EXECUTED: "Executed", RESOLVED: "Resolved", WITHDRAWN: "Withdrawn", CANCELLED: "Cancelled", SUPERSEDED: "Superseded", VOTE_REJECTED: "Vote declined", CONSENT_REFUSED: "Increase declined", PENDING: "Pending" };
export function StatusBadge({ status }: {
    status: string;
}) { return <span className={`badge ${status.toLowerCase()}`}>{labels[status] ?? status.replaceAll("_", " ")}</span>; }
export function PageHeader({ title, eyebrow, description, action, id = "page-heading", level = 1 }: {
    title: string;
    eyebrow?: string;
    description?: string;
    action?: ReactNode;
    id?: string;
    level?: 1 | 2;
}) {
    return <div className="page-header"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}{level === 1 ? <h1 id={id} tabIndex={-1}>{title}</h1> : <h2 id={id} tabIndex={-1}>{title}</h2>}{description && <p className="page-description">{description}</p>}</div>{action && <div className="header-actions">{action}</div>}</div>;
}
export function Breadcrumb({ items }: {
    items: {
        label: string;
        href?: string;
        focusId?: string;
    }[];
}) {
    return <nav className="breadcrumb" aria-label="Breadcrumb"><ol>{items.map((item, i) => <li key={i}>{item.href ? <Link href={item.href} data-focus-target={item.focusId}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}</li>)}</ol></nav>;
}
export function EmptyState({ title, children, action }: {
    title: string;
    children: ReactNode;
    action?: ReactNode;
}) {
    return <section className="empty-state"><div className="empty-mark" aria-hidden="true">◎</div><h2>{title}</h2><p>{children}</p>{action}</section>;
}
export function LoadingState() { return <div className="loading-state" role="status"><span className="loading-dot"/>Loading your ledger…</div>; }
export function ErrorState({ message, retry }: {
    message: string;
    retry?: () => void;
}) {
    return <section className="error-state" role="alert"><h2 id="error-heading" tabIndex={-1}>We could not open this view</h2><p>{message}</p><div className="actions">{retry && <Button intent="secondary" onClick={retry}>Try again</Button>}<Link className="button quiet" href="/">Back to Home</Link></div></section>;
}
export function ConfirmDialog({ open, title, children, confirmLabel, onConfirm, onClose, danger = false }: {
    open: boolean;
    title: string;
    children: ReactNode;
    confirmLabel: string;
    onConfirm: () => void;
    onClose: () => void;
    danger?: boolean;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const previous = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (open && dialog.current && !dialog.current.open) {
            previous.current = document.activeElement as HTMLElement;
            dialog.current.showModal();
        }
        if (!open && dialog.current?.open) {
            dialog.current.close();
            previous.current?.focus();
        }
    }, [open]);
    return <dialog ref={dialog} aria-labelledby="confirm-title" onCancel={e => { e.preventDefault(); onClose(); }}>
    <h2 id="confirm-title">{title}</h2><div className="dialog-body">{children}</div><div className="dialog-actions"><Button intent="secondary" onClick={onClose} autoFocus>Cancel</Button><Button intent={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button></div>
  </dialog>;
}
type Confirmation = {
    title: string;
    message: string;
    label?: string;
    danger?: boolean;
};
const ConfirmationContext = createContext<(details: Confirmation) => Promise<boolean>>(async () => false);
export function ConfirmationProvider({ children }: {
    children: ReactNode;
}) {
    const [pending, setPending] = useState<(Confirmation & {
        resolve: (accepted: boolean) => void;
    }) | null>(null);
    const confirm = (details: Confirmation) => new Promise<boolean>(resolve => setPending({ ...details, resolve }));
    function finish(accepted: boolean) { pending?.resolve(accepted); setPending(null); }
    return <ConfirmationContext.Provider value={confirm}>{children}<ConfirmDialog open={Boolean(pending)} title={pending?.title ?? "Confirm action"} confirmLabel={pending?.label ?? "Confirm action"} danger={pending?.danger} onConfirm={() => finish(true)} onClose={() => finish(false)}><p className="statement-body">{pending?.message}</p></ConfirmDialog></ConfirmationContext.Provider>;
}
export const useConfirm = () => useContext(ConfirmationContext);
