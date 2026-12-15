import { ApiError, parseCents, submit } from "./api";

export type WaiverDraft = { key: string; amount: string; reason: string; attempted: boolean };
const storageKey = (actorId: number, shareId: number) => `roomsync:waiver:${actorId}:${shareId}`;

export function emptyWaiver(): WaiverDraft {
  return { key: crypto.randomUUID(), amount: "", reason: "", attempted: false };
}

export function readWaiver(actorId: number, shareId: number): WaiverDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(actorId, shareId)) ?? "null");
    if (value && [value.key, value.amount, value.reason].every(item => typeof item === "string") &&
        typeof value.attempted === "boolean") return value;
  } catch { /* A malformed local draft can be re-entered. */ }
  return null;
}

export function saveWaiver(actorId: number, shareId: number, draft: WaiverDraft) {
  sessionStorage.setItem(storageKey(actorId, shareId), JSON.stringify(draft));
}

export async function submitWaiver(actorId: number, shareId: number, draft: WaiverDraft) {
  const amount = parseCents(draft.amount);
  if (amount === null) throw new ApiError(422, "Enter a positive USD amount with up to two decimal places.");
  saveWaiver(actorId, shareId, { ...draft, attempted: true });
  try {
    await submit(`/shares/${shareId}/waivers`, JSON.stringify({ amount_minor: amount, reason: draft.reason.trim() }), draft.key);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) saveWaiver(actorId, shareId, { ...draft, attempted: false });
    throw error;
  }
  if (readWaiver(actorId, shareId)?.key === draft.key) sessionStorage.removeItem(storageKey(actorId, shareId));
}
