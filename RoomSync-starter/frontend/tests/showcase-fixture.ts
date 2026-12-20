import { expect, type Browser, type Page } from "@playwright/test";

export async function command(page: Page, path: string, data: object) {
  const response = await page.request.post(`/api${path}`, { data,
    headers: { Origin: new URL(page.url()).origin, "Idempotency-Key": crypto.randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.status() === 204 ? null : response.json();
}

/** A reproducible synthetic state, created only through normal authenticated APIs. */
export async function showcaseFixture(browser: Browser) {
  const pages: Page[] = [];
  try {
    for (const name of ["alex", "sam", "casey", "jordan"]) {
      const page = await browser.newPage(); pages.push(page);
      await page.goto("/");
      await page.getByLabel("Username").fill(name);
      await page.getByLabel("Password").fill(`demo-${name}-test-123`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect.poll(async () => (await page.request.get("/api/session", { maxRetries: 1 })).status()).toBe(200);
    }
    const [alex, sam, casey, jordan] = pages;
    const groupId = (await command(alex, "/groups", { name: "Maple House" })).id;
    for (const [index, username] of ["sam", "casey", "jordan"].entries()) {
      await command(alex, `/groups/${groupId}/invitations`, { username });
      await command(pages[index + 1], `/groups/${groupId}/join`, {});
    }
    const members = await Promise.all(pages.map(async p => (await (await p.request.get("/api/session", { maxRetries: 1 })).json()).viewer.id));
    const expenseId = (await command(sam, `/groups/${groupId}/expenses`, {
      description: "Weekly groceries", total_minor: 10000, participant_ids: members, remainder_policy: "PAYER",
    })).id;
    const read = async (id = expenseId) => (await (await alex.request.get(`/api/expenses/${id}`, { maxRetries: 1 })).json());
    const shares = (await read()).shares;
    const shareId = shares.find((s: { debtor: string }) => s.debtor === "Alex").id;
    const receipt = (await command(alex, `/shares/${shareId}/payments`, { amount_minor: 1800 })).id;
    await command(sam, `/payments/${receipt}/confirm`, { amount_minor: 1800 });
    const disputeId = (await command(alex, `/shares/${shareId}/disputes`, { amount_minor: 500, reason: "The household staples may include $5 of personal items. Can we review that part?" })).id;
    for (const body of ["Thanks for raising this. I have kept the original receipt.", "I can waive $3; let us agree on the remaining allocation together."])
      await command(sam, `/disputes/${disputeId}/responses`, { body });
    await command(sam, `/shares/${shareId}/waivers`, { amount_minor: 300, reason: "Voluntary contribution toward the personal items." });
    const proposalId = (await command(alex, `/disputes/${disputeId}/proposals`, {
      reason: "Reduce Alex by $2, with Casey and Jordan each considering an explicit $1 increase payable to Sam.",
      terms: [{ share_id: shareId, delta_minor: -200 }, ...shares.filter((s: { debtor: string }) => s.debtor !== "Alex").map((s: { id: number }) => ({ share_id: s.id, delta_minor: 100 }))],
    })).id;
    const jordanShareId = shares.find((s: { debtor: string }) => s.debtor === "Jordan").id;
    const caseyShareId = shares.find((s: { debtor: string }) => s.debtor === "Casey").id;
    await command(jordan, `/shares/${jordanShareId}/payments`, { amount_minor: 500 });
    await command(sam, `/shares/${caseyShareId}/due-date`, { due_at: new Date(Date.now() - 86400000).toISOString(), reason: "Synthetic due-notice demonstration." });
    await expect.poll(async () => (await (await casey.request.get("/api/notifications")).json()).notifications.some((n: { kind: string; expense_id: number }) => n.kind === "COLLECTION" && n.expense_id === expenseId), { timeout: 15000 }).toBe(true);
    const emptyGroupId = (await command(sam, "/groups", { name: "A new household" })).id;
    const closedId = (await command(sam, `/groups/${groupId}/expenses`, { description: "Utilities review", total_minor: 4000, participant_ids: members.slice(0, 2), remainder_policy: "PAYER" })).id;
    const closedShareId = (await read(closedId)).shares[0].id;
    const closedDispute = (await command(alex, `/shares/${closedShareId}/disputes`, { amount_minor: 500, reason: "Please explain the meter reading." })).id;
    await command(sam, `/disputes/${closedDispute}/responses`, { body: "The invoice covers the full billing period. Original charge retained." });
    await command(alex, `/disputes/${closedDispute}/resolve`, { outcome_revision: (await read(closedId)).shares[0].active_dispute_revision });
    return { pages, alex, sam, casey, jordan, groupId, expenseId, shareId, caseyShareId, jordanShareId, disputeId, proposalId, emptyGroupId, closedId, closedShareId, read };
  } catch (error) { await Promise.all(pages.map(p => p.context().close())); throw error; }
}
