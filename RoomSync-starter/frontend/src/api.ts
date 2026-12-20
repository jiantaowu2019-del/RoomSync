export type Member = { id: number; display_name: string };
export type Session = { viewer: Member };
export type Group = { id: number; name: string; creator_id: number; status: "invited" | "active" | "left"; invitation_id: number | null };
export type GroupDetail = Pick<Group, "id" | "name" | "creator_id"> & { members: Member[]; can_invite: boolean; creator_active: boolean };
export type RemainderPolicy = "PAYER" | "EVEN";
export type ExpenseRow = {
  id: number;
  description: string;
  group_id: number | null;
  group_name: string | null;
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
  redistributed_minor: number;
  redistributions: { id: number; proposal_id: number; actor: string; reason: string; delta_minor: number; created_at: string }[];
  can_open_dispute: boolean;
  due_at: string;
  due_history: { id: number; actor: string; due_at: string; reason: string; created_at: string }[];
  extensions: { id: number; actor: string; reason: string; proposed_due_at: string; accepted: boolean | null; decision_reason: string | null; decided_by: string | null; created_at: string; decided_at: string | null }[];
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
  viewer_active: boolean;
  original_payer_id: number;
  group_id: number | null;
  remainder_policy: RemainderPolicy | null;
  allocations: { member_id: number; display_name: string; amount_minor: number }[];
  shares: Share[];
  audit: { id: number; actor: string; kind: string; created_at: string }[];
  proposals: Proposal[];
};

export type Proposal = {
  id: number; dispute_id: number; author_id: number; author: string; reason: string;
  status: string; vote_status: "PENDING" | "APPROVED" | "REJECTED"; required_yes_votes: number;
  terms: { share_id: number; debtor_id: number; debtor: string; delta_minor: number; balance_at_publication_minor: number }[];
  electorate: { member_id: number; actor: string }[];
  votes: { id: number; voter_id: number; actor: string; choice: string; created_at: string }[];
  consents: { id: number; member_id: number; actor: string; accepted: boolean; created_at: string }[];
  acceptances: { actor_id: number; actor: string; accepted: boolean; created_at: string }[];
  events: { id: number; actor: string; kind: string; details: { reason?: string }; created_at: string }[];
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

export type Task = { id: string | number; kind: string; label: string; href: string; expense_id: number; expense_name: string;
  group_id: number | null; group_name: string | null; share_id: number; debtor: string; recipient: string;
  amount_minor: number | null; proposal_id?: number; action: string };
export type HomeData = { groups: Group[]; tasks: Task[]; unread_count: number; tasks_truncated: boolean };
export type InboxData = { collection_enabled: boolean; pending_actions: Task[]; notifications: {
  id: number; kind: string; body: string; href: string; read: boolean; created_at: string;
  label: string; expense_name: string | null; group_name: string | null; expense_id: number | null; share_id: number | null; action: string | null;
}[] };
