import { readRoute, routeAddress } from "./routes";

/** Retains Expense/Share bookmark shape while using the centralized route contract. */
export function detailAddress(expenseId: number, shareId?: number, resolution = false) {
  const route = readRoute();
  return routeAddress({ ...route, expenseId, shareId: shareId ?? null, proposalId: null,
    paymentId: null, extensionId: null, action: null, view: resolution ? "resolution" : "expenses" });
}
