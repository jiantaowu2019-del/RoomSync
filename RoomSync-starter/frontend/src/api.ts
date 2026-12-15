export type Member = { id: number; display_name: string };
export type Session = { viewer: Member };
export type Group = { id: number; name: string; creator_id: number; status: "invited" | "active" };
export type GroupDetail = Pick<Group, "id" | "name" | "creator_id"> & { members: Member[] };
export type RemainderPolicy = "PAYER" | "EVEN";
export type ExpenseRow = {
  id: number;
  description: string;
  original_payer: string;
  total_minor: number;
  outstanding_minor: number;
  status: "OPEN" | "SETTLED";
  created_at: string;
};
export type Payment = {
  id: number;
  amount_minor: number;
  status: "REPORTED" | "REJECTED" | "CONFIRMED";
  reason: string | null;
  confirmed_minor: number | null;
  created_at: string;
  decided_at: string | null;
};
export type Dispute = {
  id: number;
  status: "OPEN" | "RESOLVED" | "WITHDRAWN";
  previous_dispute_id: number | null;
  lifecycle_event: {
    id: number; actor: string; actor_id: number; kind: "RESOLVED" | "WITHDRAWN"; created_at: string;
    outcome: { confirmed_minor: number; waived_minor: number; outstanding_minor: number };
  } | null;
  claimed_minor: number;
  outstanding_at_open_minor: number;
  reason: string;
  opened_by_name: string;
  created_at: string;
  responses: { id: number; author: string; body: string; created_at: string }[];
};
export type Share = {
  id: number;
  debtor_id: number;
  recipient_id: number;
  debtor: string;
  recipient: string;
  outstanding_minor: number;
  amount_minor: number;
  confirmed_minor: number;
  waived_minor: number;
  waivers: { id: number; amount_minor: number; authorized_by_name: string; reason: string; created_at: string }[];
  pending_minor: number;
  payment_pending: boolean;
  status: "UNPAID" | "PARTIALLY_SETTLED" | "PAYMENT_REPORTED" | "SETTLED";
  payment_url: string | null;
  payments: Payment[];
  dispute: Dispute | null;
  disputes: Dispute[];
  active_dispute_id: number | null;
  active_dispute_revision: string | null;
};
export type Expense = ExpenseRow & {
  original_payer_id: number;
  group_id: number | null;
  remainder_policy: RemainderPolicy | null;
  allocations: { member_id: number; display_name: string; amount_minor: number }[];
  shares: Share[];
  audit: { id: number; actor: string; kind: string; created_at: string }[];
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api" + path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const fallback = response.status === 422 ? "Check the submitted values." : "The request could not be completed.";
    throw new ApiError(response.status, typeof body?.detail === "string" ? body.detail : fallback);
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function submit<T>(path: string, body: string, key?: string): Promise<T> {
  return api<T>(path, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
  });
}

export function parseCents(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null;
}

export function money(cents: number): string {
  const dollars = Math.floor(cents / 100);
  return "$" + dollars.toLocaleString("en-US") + "." + String(cents - dollars * 100).padStart(2, "0");
}
