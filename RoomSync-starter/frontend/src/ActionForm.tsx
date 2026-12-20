import { useEffect, useId, useRef, useState, type ReactNode, type FormEvent } from "react";
import { ApiError, submit } from "./api";
import { Button, useConfirm } from "./ui";

type Values = Record<string, string>;
export type CommandDraft = { key: string; values: Values; payload: string | null; attempted: boolean; reviewContext?: string };
export type SaveCommand = (path: string, draft: CommandDraft) => Promise<boolean>;
type Field = { name: string; label: string; type?: "text" | "textarea" | "datetime-local" | "checkbox" | "select"; options?: string[]; initial?: string; optional?: boolean };
const storageKey = (actorId: number, path: string) => `roomsync:command:${actorId}:${path}`;

function read(actorId: number, path: string): CommandDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(actorId, path)) ?? "null");
    if (value && typeof value.key === "string" && typeof value.values === "object" && value.values !== null &&
        Object.values(value.values).every(item => typeof item === "string") &&
        (value.payload === null || typeof value.payload === "string") && typeof value.attempted === "boolean") return value;
  } catch { /* Invalid recovery metadata may be entered again. */ }
  return null;
}

export async function submitCommand(actorId: number, path: string, draft: CommandDraft) {
  if (draft.payload === null) throw new Error("Missing command payload.");
  sessionStorage.setItem(storageKey(actorId, path), JSON.stringify({ ...draft, attempted: true }));
  try {
    await submit(path, draft.payload, draft.key);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      sessionStorage.setItem(storageKey(actorId, path), JSON.stringify({ ...draft, attempted: false, payload: null }));
    }
    throw error;
  }
  if (read(actorId, path)?.key === draft.key) sessionStorage.removeItem(storageKey(actorId, path));
}

export function ActionForm({ actorId, path, fields = [], build, label, available = true, busy, save, confirmation, preview, reviewContext, acknowledgementFields = [], id: formId, primary = true, context }: {
  actorId: number; path: string; fields?: Field[]; build: (values: Values) => object; label: string;
  available?: boolean; busy: boolean; save: SaveCommand; confirmation?: string; preview?: (values: Values) => ReactNode; reviewContext?: string; acknowledgementFields?: string[]; id?: string; primary?: boolean; context?: string;
}) {
  const confirm = useConfirm();
  const currentContext = useRef(reviewContext); currentContext.current = reviewContext;
  const initial = () => ({ key: crypto.randomUUID(), values: Object.fromEntries(fields.map(f => [f.name, f.initial ?? ""])), payload: null, attempted: false, reviewContext });
  const [draft, setDraft] = useState<CommandDraft>(() => {
    const saved = read(actorId,path) ?? initial();
    if (!saved.attempted && reviewContext !== undefined && saved.reviewContext !== reviewContext)
      return { ...saved, values: { ...saved.values, ...Object.fromEntries(acknowledgementFields.map(name => [name, ""])) }, reviewContext };
    return saved;
  });
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    setDraft(previous => {
      if (previous.attempted || reviewContext === undefined || previous.reviewContext === reviewContext) return previous;
      const next = { ...previous, key: crypto.randomUUID(), payload: null, values: { ...previous.values, ...Object.fromEntries(acknowledgementFields.map(name => [name, ""])) }, reviewContext };
      sessionStorage.setItem(storageKey(actorId,path), JSON.stringify(next)); return next;
    });
  }, [reviewContext, actorId, path]);
  const [error, setError] = useState("");
  const id = useId();
  function edit(name: string, value: string) {
    const acknowledgements = acknowledgementFields.includes(name) ? {} : Object.fromEntries(acknowledgementFields.map(field => [field, ""]));
    const next = { ...draft, reviewContext, values: { ...draft.values, ...acknowledgements, [name]: value }, key: crypto.randomUUID(), payload: null, attempted: false };
    sessionStorage.setItem(storageKey(actorId, path), JSON.stringify(next));
    setDraft(next);
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const next = draft.attempted ? draft : { ...draft, payload: JSON.stringify(build(draft.values)) };
      if (!draft.attempted && confirmation) {
        setConfirming(true);
        const accepted = await confirm({ title: label, message: confirmation, label: "Confirm action", danger: path.endsWith("/exit") });
        setConfirming(false);
        if (!accepted) return;
        if (reviewContext !== undefined && currentContext.current !== reviewContext) throw new Error("The displayed terms changed. Review the updated amounts and acknowledge them again.");
      }
      if (await save(path, next)) setDraft(initial());
      else setDraft(read(actorId, path) ?? initial());
    } catch (error) { setError(error instanceof Error ? error.message : "Check the values."); }
  }
  if (!available && !draft.attempted) return null;
  return <form className="action-form" onSubmit={send} aria-label={label} id={formId} tabIndex={formId ? -1 : undefined}>
    {context && <p className="form-context">{context}</p>}
    <fieldset disabled={busy || confirming || draft.attempted}>
      {fields.map(field => <div key={field.name}><label htmlFor={id + field.name}>{field.label}</label>
        {field.type === "textarea" ? <textarea id={id + field.name} required={!field.optional} maxLength={500}
          value={draft.values[field.name] ?? ""} onChange={e => edit(field.name, e.currentTarget.value)} />
          : field.type === "select" ? <select id={id + field.name} required value={draft.values[field.name] ?? ""}
            onChange={e => edit(field.name, e.currentTarget.value)}>
              <option value="">Choose…</option>{field.options?.map(option => <option key={option}>{option}</option>)}
            </select>
          : field.type === "checkbox" ? <input id={id + field.name} type="checkbox" required={!field.optional}
            checked={draft.values[field.name] === "yes"} onChange={e => edit(field.name, e.currentTarget.checked ? "yes" : "")} />
          : <input id={id + field.name} type={field.type ?? "text"} required={!field.optional} maxLength={500}
            value={draft.values[field.name] ?? ""} onChange={e => edit(field.name, e.currentTarget.value)} />}
      </div>)}
    </fieldset>
    {!draft.attempted && preview?.(draft.values)}
    {error && <p role="alert">{error}</p>}
    {draft.attempted && <p>The previous action has an unknown result. Retry to check what was saved before starting another action.</p>}
    <Button intent={path.endsWith("/exit") ? "danger" : primary ? "primary" : "secondary"} disabled={busy || confirming}>{draft.attempted ? `Retry ${label.toLowerCase()}` : label}</Button>
  </form>;
}

export function utcDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Choose a valid date and time.");
  return date.toISOString();
}

export function localDate(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
