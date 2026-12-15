import { ApiError, submit } from "./api";

export type ClosureDraft = { key: string; kind: "resolve" | "withdraw"; revision: string; attempted: boolean };
const storageKey = (actorId: number, disputeId: number) => `roomsync:dispute-close:${actorId}:${disputeId}`;

export function readClosure(actorId: number, disputeId: number): ClosureDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(actorId, disputeId)) ?? "null");
    if (value && typeof value.key === "string" && typeof value.revision === "string" &&
        ["resolve", "withdraw"].includes(value.kind) && value.attempted === true) return value;
  } catch { /* Ignore malformed local recovery metadata. */ }
  return null;
}

export async function submitClosure(actorId: number, disputeId: number, draft: ClosureDraft) {
  sessionStorage.setItem(storageKey(actorId, disputeId), JSON.stringify({ ...draft, attempted: true }));
  try {
    await submit(`/disputes/${disputeId}/${draft.kind}`, JSON.stringify(
      draft.kind === "resolve" ? { outcome_revision: draft.revision } : {},
    ), draft.key);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) sessionStorage.removeItem(storageKey(actorId, disputeId));
    throw error;
  }
  if (readClosure(actorId, disputeId)?.key === draft.key) sessionStorage.removeItem(storageKey(actorId, disputeId));
}
