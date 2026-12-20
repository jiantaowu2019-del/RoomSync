import { showPayments, viewShare, overview, memberSummary, supportingDiscussion } from "./navigation";
import { expect, test, type Browser, type Page } from "@playwright/test";

test.setTimeout(60_000);

async function login(browser: Browser, username: string) {
  const page = await browser.newPage();
  await page.goto("/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(`demo-${username}-test-123`);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
  return page;
}

async function post(page: Page, path: string, data: object) {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post(origin + "/api" + path, {
    data, headers: { Origin: origin, "Idempotency-Key": crypto.randomUUID() },
  });
  expect(response.ok()).toBe(true);
  return response.status() === 204 ? null : response.json();
}

function share(page: Page) { return page.getByRole("region", { name: "Alex's share", exact: true }); }
function thread(page: Page) { return page.getByRole("region", { name: "Alex's dispute", exact: true }); }

async function fixture(browser: Browser) {
  const pages: Page[] = [];
  try {
    for (const name of ["alex", "sam", "casey", "jordan"]) pages.push(await login(browser, name));
    const [alex, sam, casey, jordan] = pages;
    const origin = new URL(alex.url()).origin;
    const groupId = (await post(alex, "/groups", { name: "Recipient waiver acceptance" })).id;
    for (const [index, name] of ["sam", "casey", "jordan"].entries()) {
      await post(alex, `/groups/${groupId}/invitations`, { username: name });
      await post(pages[index + 1], `/groups/${groupId}/join`, {});
    }
    const memberIds = await Promise.all(pages.map(async page =>
      (await (await page.request.get(origin + "/api/session")).json()).viewer.id));
    const expenseId = (await post(sam, `/groups/${groupId}/expenses`, {
      description: "Food waiver walkthrough", total_minor: 10000, participant_ids: memberIds, remainder_policy: "PAYER",
    })).id;
    const getDetail = async () => (await sam.request.get(origin + `/api/expenses/${expenseId}`)).json();
    const shareId = (await getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex").id;
    const paymentId = (await post(alex, `/shares/${shareId}/payments`, { amount_minor: 1800 })).id;
    await post(sam, `/payments/${paymentId}/confirm`, { amount_minor: 1800 });
    const disputeId = (await post(alex, `/shares/${shareId}/disputes`, { amount_minor: 500, reason: "Please reconsider this $5 food charge." })).id;
    for (const body of ["First explanation", "Second explanation"]) await post(sam, `/disputes/${disputeId}/responses`, { body });
    const address = `/groups/${groupId}?expense=${expenseId}&share=${shareId}&view=resolution`;
    await Promise.all(pages.map(page => page.goto(address)));
    for (const page of pages) await showPayments(page);
    for (const page of pages) await expect(share(page)).toContainText("Remaining: $7.00");
    return { pages, alex, sam, casey, jordan, origin, expenseId, shareId, disputeId, address, getDetail };
  } catch (error) {
    await Promise.all(pages.map(page => page.context().close()));
    throw error;
  }
}

async function fillWaiver(page: Page, amount: string, reason: string) {
  const choose = page.getByRole("button", { name: "Choose recipient waiver", exact: true });
  if (await choose.count()) await choose.click();
  await share(page).getByLabel("Waiver amount (USD)").fill(amount);
  await share(page).getByLabel("Waiver reason").fill(reason);
}

test("recipient waiver separates cash and balance and never closes the dispute", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    for (const page of [f.alex, f.casey, f.jordan]) await expect(share(page).getByLabel("Waiver amount (USD)")).toHaveCount(0);
    await fillWaiver(f.sam, "5.00", "Sam voluntarily waives this $5 receivable.");
    await expect(share(f.sam)).toContainText("Remaining balance: $7.00 → $2.00");
    await share(f.sam).getByRole("button", { name: "Confirm $5.00 waiver", exact: true }).click();
    await expect(share(f.sam)).toContainText("Waiver: $5.00");
    for (const page of [f.alex, f.casey, f.jordan]) {
      await page.bringToFront();
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(share(page)).toContainText("Waiver: $5.00");
    }
    await Promise.all([f.alex.reload(), f.sam.reload()]);
    for (const page of [f.alex, f.sam]) {
      await expect(page).toHaveURL(new URL(f.address, f.origin).toString());
      await expect(share(page)).toContainText("Confirmed cash: $18.00");
      await expect(share(page)).toContainText("Remaining: $2.00");
      await expect(thread(page)).toContainText("Dispute · Open");
      await expect(thread(page)).toContainText("Claimed when opened: $5.00");
      await expect(thread(page).locator(".dispute-response")).toHaveCount(2);
      await page.locator(".waiver-records > summary").click();
      await expect(page.getByRole("region", { name: "Alex's waiver history", exact: true })).toContainText("Sam voluntarily waives this $5 receivable.");
      await expect(page.locator(".detail .balance")).toContainText("$52.00");
    }
    const detail = await f.getDetail();
    expect(detail.allocations.map((a: { amount_minor: number }) => a.amount_minor)).toEqual([2500, 2500, 2500, 2500]);
    expect(detail.shares.filter((s: { debtor: string }) => s.debtor !== "Alex")
      .map((s: { outstanding_minor: number }) => s.outstanding_minor)).toEqual([2500, 2500]);
    await fillWaiver(f.sam, "2.00", "Waive the remaining two dollars.");
    await share(f.sam).getByRole("button", { name: "Confirm $2.00 waiver", exact: true }).click();
    await expect(share(f.sam)).toContainText("Remaining: $0.00");
    await f.alex.reload();
    await expect(share(f.alex).getByText("Settled", { exact: true })).toBeVisible();
    await expect(share(f.alex)).toContainText("Confirmed cash: $18.00");
    await expect(share(f.alex)).toContainText("Waiver: $7.00");
    await expect(thread(f.alex)).toContainText("Dispute · Open");
    await thread(f.alex).getByLabel("Response", { exact: true }).fill("The waiver did not close my dispute.");
    await thread(f.alex).getByRole("button", { name: "Add response", exact: true }).click();
    await expect(thread(f.alex).locator(".dispute-response")).toHaveCount(3);
    await expect(f.alex.locator(".detail .title")).toContainText("Open");
    await expect(share(f.sam).getByLabel("Waiver amount (USD)")).toHaveCount(0);
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});

test("a committed full waiver with a lost response recovers the same key after reload", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    let loseResponse = true;
    const keys: (string | undefined)[] = [];
    await f.sam.route(`**/api/shares/${f.shareId}/waivers`, async route => {
      keys.push(route.request().headers()["idempotency-key"]);
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      if (loseResponse) { loseResponse = false; await route.abort("failed"); }
      else await route.fulfill({ response });
    });
    await fillWaiver(f.sam, "7.00", "Recover exactly one full waiver.");
    await share(f.sam).getByRole("button", { name: "Confirm $7.00 waiver", exact: true }).click();
    await expect(share(f.sam).getByRole("button", { name: "Retry waiver", exact: true })).toBeVisible();
    await f.sam.reload();
    await expect(share(f.sam)).toContainText("Remaining: $0.00");
    await share(f.sam).getByRole("button", { name: "Retry waiver", exact: true }).click();
    await expect(share(f.sam).getByRole("button", { name: "Retry waiver", exact: true })).toHaveCount(0);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    const detail = await f.getDetail();
    const saved = detail.shares.find((s: { debtor: string }) => s.debtor === "Alex");
    expect([saved.confirmed_minor, saved.waived_minor, saved.outstanding_minor]).toEqual([1800, 700, 0]);
    expect(saved.waivers).toHaveLength(1);
    expect(saved.payments).toHaveLength(1);
    expect(saved.dispute.status).toBe("OPEN");
    expect(detail.audit.filter((a: { kind: string }) => a.kind === "SHARE_WAIVED")).toHaveLength(1);
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});

test("a failed refresh after acknowledged waiver does not offer to resubmit it", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await fillWaiver(f.sam, "5.00", "Saved even when the next read fails.");
    await f.sam.route(`**/api/expenses/${f.expenseId}`, route => route.fulfill({
      status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Injected read failure" }),
    }));
    await share(f.sam).getByRole("button", { name: "Confirm $5.00 waiver", exact: true }).click();
    await expect(f.sam.getByRole("status")).toContainText("Waiver recorded.");
    await expect(share(f.sam).getByRole("button", { name: "Retry waiver", exact: true })).toHaveCount(0);
    await expect(share(f.sam).getByLabel("Waiver amount (USD)")).toHaveValue("");
    await f.sam.unroute(`**/api/expenses/${f.expenseId}`);
    await f.sam.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(share(f.sam)).toContainText("Remaining: $2.00");
    const saved = (await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex");
    expect(saved.waivers).toHaveLength(1);
  } finally { await Promise.all(f.pages.map(page => page.context().close())); }
});
