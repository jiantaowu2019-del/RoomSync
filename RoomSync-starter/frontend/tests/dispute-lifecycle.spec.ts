import { showPayments, viewShare, overview, memberSummary, supportingDiscussion } from "./navigation";
import { expect, test, type Browser, type Page } from "@playwright/test";

test.setTimeout(60_000);

async function post(page: Page, path: string, data: object) {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post(origin + "/api" + path, {
    data, headers: { Origin: origin, "Idempotency-Key": crypto.randomUUID() },
  });
  expect(response.ok()).toBe(true);
  return response.status() === 204 ? null : response.json();
}

function share(page: Page) { return page.getByRole("region", { name: "Alex's share", exact: true }); }
function panel(page: Page) { return page.getByRole("region", { name: "Alex's dispute", exact: true }); }
function thread(page: Page, id: number) { return page.getByRole("region", { name: `Dispute #${id}`, exact: true }); }

async function fixture(browser: Browser) {
  const pages: Page[] = [];
  try {
    for (const username of ["alex", "sam", "casey", "jordan"]) {
      const page = await browser.newPage();
      pages.push(page);
      await page.goto("/");
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password").fill(`demo-${username}-test-123`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
    }
    const [alex, sam, casey, jordan] = pages;
    const origin = new URL(alex.url()).origin;
    const groupId = (await post(alex, "/groups", { name: "Dispute lifecycle acceptance" })).id;
    for (const [index, name] of ["sam", "casey", "jordan"].entries()) {
      await post(alex, `/groups/${groupId}/invitations`, { username: name });
      await post(pages[index + 1], `/groups/${groupId}/join`, {});
    }
    const memberIds = await Promise.all(pages.map(async page =>
      (await (await page.request.get(origin + "/api/session")).json()).viewer.id));
    const expenseId = (await post(sam, `/groups/${groupId}/expenses`, {
      description: "Food lifecycle walkthrough", total_minor: 10000, participant_ids: memberIds, remainder_policy: "PAYER",
    })).id;
    const getDetail = async () => (await sam.request.get(origin + `/api/expenses/${expenseId}`)).json();
    const shareId = (await getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex").id;
    const paymentId = (await post(alex, `/shares/${shareId}/payments`, { amount_minor: 1800 })).id;
    await post(sam, `/payments/${paymentId}/confirm`, { amount_minor: 1800 });
    const disputeId = (await post(alex, `/shares/${shareId}/disputes`, {
      amount_minor: 500, reason: "Please review this five dollar charge.",
    })).id;
    for (const body of ["First explanation", "Second explanation"]) {
      await post(sam, `/disputes/${disputeId}/responses`, { body });
    }
    await post(sam, `/shares/${shareId}/waivers`, { amount_minor: 300, reason: "Voluntary three dollar waiver." });
    const address = `/groups/${groupId}?expense=${expenseId}&share=${shareId}&view=resolution`;
    await Promise.all(pages.map(page => page.goto(address)));
    for (const page of pages) await showPayments(page);
    await expect(share(alex)).toContainText("Remaining: $4.00");
    return { pages, alex, sam, casey, jordan, shareId, disputeId, expenseId, origin, address, getDetail };
  } catch (error) {
    await Promise.all(pages.map(page => page.context().close()));
    throw error;
  }
}

test("debtor resolves at a positive balance, then opens and withdraws a linked historical thread", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await expect(thread(f.alex, f.disputeId)).toContainText("Open");
    for (const page of [f.sam, f.casey, f.jordan]) {
      await expect(panel(page).getByRole("button", { name: "Resolve dispute", exact: true })).toHaveCount(0);
      await expect(panel(page).getByRole("button", { name: "Withdraw dispute", exact: true })).toHaveCount(0);
    }
    await panel(f.alex).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
    expect((await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex").dispute.status).toBe("OPEN");
    await panel(f.alex).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await expect(f.alex.getByRole("dialog")).toContainText("Remaining: $4.00");
    await f.alex.getByRole("dialog").getByRole("button", { name:"Confirm action",exact:true }).click();
    await expect(thread(f.alex, f.disputeId)).toContainText("Resolved · Read-only");
    await expect(thread(f.alex, f.disputeId)).toContainText("remaining $4.00");
    await expect(thread(f.alex, f.disputeId).getByLabel("Response", { exact: true })).toHaveCount(0);
    await panel(f.alex).getByLabel("Disputed amount (USD)").fill("4.00");
    await panel(f.alex).getByLabel("Dispute reason").fill("A new claim limited to the remaining balance.");
    await panel(f.alex).getByRole("button", { name: "Open dispute", exact: true }).click();
    await expect(panel(f.alex).getByLabel("Disputed amount (USD)")).toHaveCount(0);
    const saved = (await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex");
    const nextId = saved.active_dispute_id;
    await expect(thread(f.alex, nextId)).toContainText(`Linked to dispute #${f.disputeId}`);
    await thread(f.alex, nextId).getByRole("button", { name: "Withdraw dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(thread(f.alex, nextId)).toContainText("Withdrawn · Read-only");
    for (const page of f.pages) {
      await page.reload();
      await expect(page).toHaveURL(new URL(f.address, f.origin).toString());
      await expect(thread(page, f.disputeId)).toContainText("Resolved · Read-only");
      await expect(thread(page, f.disputeId).locator(".dispute-response")).toHaveCount(2);
      await expect(thread(page, nextId)).toContainText("Withdrawn · Read-only");
      await expect(share(page)).toContainText("Confirmed cash: $18.00");
      await expect(share(page)).toContainText("Waiver: $3.00");
      await expect(share(page)).toContainText("Remaining: $4.00");
      await page.locator(".waiver-records > summary").click();
      await expect(page.getByRole("region", { name: "Alex's waiver history", exact: true })).toContainText("Voluntary three dollar waiver.");
      await expect(panel(page).getByLabel("Response", { exact: true })).toHaveCount(0);
    }
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});

test("resolve rejects an unseen response and preserves an opening draft through focus refresh", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await panel(f.alex).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await expect(f.alex.getByRole("dialog")).toBeVisible();
    await post(f.sam, `/disputes/${f.disputeId}/responses`, { body: "New information after the confirmation opened." });
    await f.alex.getByRole("dialog").getByRole("button",{name:"Confirm action",exact:true}).click();
    await expect(f.alex.getByRole("alert")).toContainText("recorded outcome changed");
    await f.alex.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(thread(f.alex, f.disputeId)).toContainText("New information after the confirmation opened.");
    await panel(f.alex).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(thread(f.alex, f.disputeId)).toContainText("Resolved · Read-only");
    await panel(f.alex).getByLabel("Disputed amount (USD)").fill("2.00");
    await panel(f.alex).getByLabel("Dispute reason").fill("Keep this unsubmitted linked claim.");
    await f.alex.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(panel(f.alex).getByLabel("Dispute reason")).toHaveValue("Keep this unsubmitted linked claim.");
    await expect(panel(f.alex).getByLabel("Disputed amount (USD)")).toHaveValue("2.00");
    await expect(f.alex).toHaveURL(new URL(f.address, f.origin).toString());
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});

for (const kind of ["resolve", "withdraw"] as const) {
  test(`a committed ${kind} with a lost response recovers the same operation after reload`, async ({ browser }) => {
    const f = await fixture(browser);
    try {
      let lose = true;
      const keys: (string | undefined)[] = [];
      await f.alex.route(`**/api/disputes/${f.disputeId}/${kind}`, async route => {
        keys.push(route.request().headers()["idempotency-key"]);
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        if (lose) { lose = false; await route.abort("failed"); }
        else await route.fulfill({ response });
      });
      await thread(f.alex, f.disputeId).getByRole("button", { name: kind === "resolve" ? "Resolve dispute" : "Withdraw dispute", exact: true }).click();
      await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
      await expect(thread(f.alex, f.disputeId).getByRole("button", { name: `Retry ${kind}`, exact: true })).toBeVisible();
      await f.alex.reload();
      await expect(thread(f.alex, f.disputeId)).toContainText("Read-only");
      await thread(f.alex, f.disputeId).getByRole("button", { name: `Retry ${kind}`, exact: true }).click();
      await expect(thread(f.alex, f.disputeId).getByRole("button", { name: `Retry ${kind}`, exact: true })).toHaveCount(0);
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
      const detail = await f.getDetail();
      const saved = detail.shares.find((s: { debtor: string }) => s.debtor === "Alex");
      expect(saved.disputes).toHaveLength(1);
      expect([saved.confirmed_minor, saved.waived_minor, saved.outstanding_minor]).toEqual([1800, 300, 400]);
      expect(detail.audit.filter((a: { kind: string }) => a.kind === (kind === "resolve" ? "DISPUTE_RESOLVED" : "DISPUTE_WITHDRAWN"))).toHaveLength(1);
    } finally { await Promise.all(f.pages.map(page => page.context().close())); }
  });
}

test("an acknowledged close followed by a failed detail read does not offer resubmission", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.alex.route(`**/api/expenses/${f.expenseId}`, route => route.fulfill({
      status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Injected read failure" }),
    }));
    await thread(f.alex, f.disputeId).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(f.alex.getByRole("status")).toContainText("Dispute action recorded.");
    await expect(thread(f.alex, f.disputeId).getByRole("button", { name: "Retry resolve", exact: true })).toHaveCount(0);
    await f.alex.unroute(`**/api/expenses/${f.expenseId}`);
    await f.alex.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(thread(f.alex, f.disputeId)).toContainText("Resolved · Read-only");
    expect((await f.getDetail()).audit.filter((a: { kind: string }) => a.kind === "DISPUTE_RESOLVED")).toHaveLength(1);
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});

test("a settled share keeps its Open thread writable until explicit closure but cannot open another", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await post(f.sam, `/shares/${f.shareId}/waivers`, { amount_minor: 400, reason: "Waive the rest without closing the discussion." });
    await f.alex.reload();
    await expect(share(f.alex)).toContainText("Remaining: $0.00");
    await expect(thread(f.alex, f.disputeId)).toContainText("Open");
    await thread(f.alex, f.disputeId).getByLabel("Response", { exact: true }).fill("Still discussing the settled share.");
    await thread(f.alex, f.disputeId).getByRole("button", { name: "Add response", exact: true }).click();
    await expect(thread(f.alex, f.disputeId).locator(".dispute-response")).toHaveCount(3);
    await thread(f.alex, f.disputeId).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(thread(f.alex, f.disputeId)).toContainText("Resolved \u00b7 Read-only");
    await f.alex.reload();
    await expect(thread(f.alex, f.disputeId)).toContainText("Resolved · Read-only");
    await expect(panel(f.alex)).toContainText("Settled shares cannot accept a new dispute.");
    await expect(panel(f.alex).getByLabel("Disputed amount (USD)")).toHaveCount(0);
    await expect(panel(f.alex).getByLabel("Response", { exact: true })).toHaveCount(0);
    await expect(share(f.alex)).toContainText("Confirmed cash: $18.00");
    await expect(share(f.alex)).toContainText("Waiver: $7.00");
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});
