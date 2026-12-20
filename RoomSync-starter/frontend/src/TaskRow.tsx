import { money, type Task } from "./api";
import { Link } from "./routes";
export function TaskRow({ task }: {
    task: Task;
}) {
    return <Link id={`task-${task.kind}-${task.id}`} className="task-row" href={task.href}><span className="task-symbol" aria-hidden="true">{task.kind === "RECEIPT" ? "↙" : task.kind === "CONSENT" ? "+" : "↗"}</span>
    <span className="task-copy"><strong>{task.label}</strong><small>{task.group_name ?? "Private history"} · {task.expense_name}</small><span>{task.debtor} → {task.recipient}</span></span>
    <span className="task-trailing">{task.amount_minor !== null && <strong>{task.kind === "CONSENT" ? "+" : ""}{money(task.amount_minor)}</strong>}<span aria-hidden="true">↗</span></span>
  </Link>;
}
