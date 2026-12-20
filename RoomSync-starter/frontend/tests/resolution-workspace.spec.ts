import { expect, test, type Browser, type Page } from "@playwright/test";
import { composer, overview, viewShare } from "./navigation";

test.setTimeout(100_000);
async function post(page: Page, path: string, data: object) {
  const result = await page.request.post(`/api${path}`, { data,
    headers: { Origin: new URL(page.url()).origin, "Idempotency-Key": crypto.randomUUID() } });
  expect(result.ok(), await result.text()).toBe(true);
  return result.status() === 204 ? null : result.json();
}
async function fixture(browser: Browser) {
  const pages: Page[] = [];
  try {
    for (const name of ["alex", "sam", "casey", "jordan"]) {
      const page = await browser.newPage(); pages.push(page);
      await page.goto("/");
      await page.getByLabel("Username").fill(name);
      await page.getByLabel("Password").fill(`demo-${name}-test-123`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
    }
    const [alex, sam, casey, jordan] = pages;
    const gid = (await post(jordan, "/groups", { name: "A long resolution acceptance group " + crypto.randomUUID() })).id;
    for (let i = 0; i < 3; i++) {
      await post(jordan, `/groups/${gid}/invitations`, { username: ["alex", "sam", "casey"][i] });
      await post(pages[i], `/groups/${gid}/join`, {});
    }
    const members = await Promise.all(pages.map(async p => (await (await p.request.get("/api/session", { maxRetries: 1 })).json()).viewer.id));
    const eid = (await post(sam, `/groups/${gid}/expenses`, {
      description: "Resolution food " + crypto.randomUUID(), total_minor: 10000, participant_ids: members, remainder_policy: "PAYER",
    })).id;
    const read = async () => (await (await alex.request.get(`/api/expenses/${eid}`)).json());
    const sid = (await read()).shares.find((s: { debtor: string }) => s.debtor === "Alex").id;
    const pid = (await post(alex, `/shares/${sid}/payments`, { amount_minor: 1800 })).id;
    await post(sam, `/payments/${pid}/confirm`, { amount_minor: 1800 });
    const address = `/groups/${gid}?expense=${eid}`;
    await Promise.all(pages.map(p => p.goto(address)));
    return { pages, alex, sam, casey, jordan, gid, eid, sid, address, read, members };
  } catch (error) { await Promise.all(pages.map(p => p.context().close())); throw error; }
}
async function openIssue(page: Page) {
  await viewShare(page, "Alex", true);
  await page.getByLabel("Disputed amount (USD)").fill("5.00");
  await page.getByLabel("Dispute reason").fill("Please review the disputed portion.");
  await page.getByRole("button", { name: "Open dispute", exact: true }).click();
  await expect(page.getByRole("region", { name: "Resolution progress" })).toContainText("Original disputed amount: $5.00");
}

test("overview stays compact; share and resolution navigation preserve URLs, back history and drafts", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await expect(f.alex.getByRole("region", { name: "Member share summaries" }).getByRole("listitem")).toHaveCount(4);
    await expect(f.jordan.getByRole("link", { name: "You (Jordan)'s share", exact: true })).toBeVisible();
    await expect(f.alex.getByRole("link", { name: "View Jordan's share", exact: true })).toBeVisible();
    await expect(f.alex.getByRole("link", { name: "You (Jordan)'s share", exact: true })).toHaveCount(0);
    await expect(f.sam.getByRole("link", { name: "You (Sam)'s share", exact: true })).toHaveCount(0);
    await f.jordan.getByRole("link", { name: "You (Jordan)'s share", exact: true }).click();
    await expect(f.jordan.getByRole("heading", { name: "You (Jordan)'s share", exact: true })).toBeVisible();
    await f.jordan.reload();
    await expect(f.jordan.getByRole("heading", { name: "You (Jordan)'s share", exact: true })).toBeVisible();

    await expect(f.alex.locator(".payment, .dispute-panel, .waiver-entry, .due-panel")).toHaveCount(0);
    await expect(f.alex.locator(".activity")).not.toBeVisible();
    await expect(f.alex.locator(".balance")).toContainText("$57.00");
    await composer(f.alex);
    await f.alex.getByLabel("Description", { exact: true }).fill("Keep this unfinished expense");
    await f.alex.getByLabel("Total (USD)", { exact: true }).fill("23.01");
    await f.alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
    await f.alex.getByRole("radio", { name: "Distribute as evenly as possible" }).check();
    await f.alex.goto(f.address);
    await f.alex.getByRole("link", { name: "You (Alex)'s share", exact: true }).click();
    await expect(f.alex).toHaveURL(new RegExp(`expense=${f.eid}&share=${f.sid}$`));
    await expect(f.alex.getByLabel("Description", { exact: true })).not.toBeVisible();
    await f.alex.reload();
    await expect(f.alex.getByRole("region", { name: "Alex's share", exact: true })).toContainText("Remaining: $7.00");
    await overview(f.alex);
    await composer(f.alex);
    await expect(f.alex.getByLabel("Description", { exact: true })).toHaveValue("Keep this unfinished expense");
    await expect(f.alex.getByLabel("Total (USD)", { exact: true })).toHaveValue("23.01");
    await expect(f.alex.getByRole("radio", { name: "Distribute as evenly as possible" })).toBeChecked();
    await f.alex.goto(f.address);
    await openIssue(f.alex);
    await expect(f.alex.locator(".payment-schedule")).not.toHaveAttribute("open", "");
    await expect(f.alex).toHaveURL(new RegExp(`expense=${f.eid}&share=${f.sid}&view=resolution$`));
    expect((await f.read()).proposals).toHaveLength(0);
    await f.alex.getByRole("button", { name: "Prepare redistribution proposal" }).click();
    await f.alex.getByLabel("Proposal reason (visible to authorized members)").fill("Unpublished exact terms");
    await f.alex.getByLabel("Alex change (USD)").fill("-5.00");
    await f.alex.getByLabel("Casey change (USD)").fill("2.50");
    await f.alex.getByLabel("Jordan change (USD)").fill("2.50");
    await f.alex.reload();
    await expect(f.alex.getByLabel("Alex change (USD)")).toHaveValue("-5.00");
    await f.alex.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(f.alex.getByLabel("Proposal reason (visible to authorized members)")).toHaveValue("Unpublished exact terms");
    await overview(f.alex);
    await f.alex.goBack();
    await expect(f.alex.getByLabel("Jordan change (USD)")).toHaveValue("2.50");
    expect((await f.read()).proposals).toHaveLength(0);
    await f.alex.goto(`${f.address}&share=99999999&view=resolution`);
    await expect(f.alex.getByRole("alert")).toContainText("does not belong to the requested view");
    await expect(f.alex.getByRole("region", { name: "Resolution workspace", exact: true })).toHaveCount(0);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("debtor publishes without recipient permission; ordinary group approval never substitutes personal consent", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await openIssue(f.alex);
    const did = (await f.read()).shares.find((s: { id: number }) => s.id === f.sid).active_dispute_id;
    for (const observer of [f.casey, f.jordan]) {
      await viewShare(observer, "Alex", true);
      await expect(observer.getByRole("button", { name: "Prepare redistribution proposal" })).toHaveCount(0);
      await expect(observer.getByRole("button", { name: "Add response", exact: true })).toHaveCount(0);
      await expect(observer.getByRole("button", { name: "Choose recipient waiver" })).toHaveCount(0);
    }
    await f.alex.getByRole("button", { name: "Prepare redistribution proposal" }).click();
    await f.alex.getByLabel("Proposal reason (visible to authorized members)").fill("Alex initiates without Sam approval.");
    for (const [name, delta] of [["Alex", "-5.00"], ["Casey", "2.50"], ["Jordan", "2.50"]]) await f.alex.getByLabel(`${name} change (USD)`).fill(delta);
    await expect(f.alex.getByRole("region", { name: "Proposal preview" })).toContainText("Casey: +$2.50");
    await f.alex.getByLabel("I reviewed the exact changes, recipient and affected members above.").check();
    await f.alex.getByRole("button", { name: `Publish proposal for dispute #${did}`, exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(f.alex.locator(".proposal")).toHaveCount(1);
    const pid = (await f.read()).proposals[0].id;
    await post(f.sam, `/proposals/${pid}/votes`, { choice: "NO" });
    for (const page of [f.alex, f.casey, f.jordan]) await post(page, `/proposals/${pid}/votes`, { choice: "YES" });
    expect((await f.read()).shares.find((s: { id: number }) => s.id === f.sid).outstanding_minor).toBe(700);
    await post(f.alex, `/proposals/${pid}/acceptance`, { accepted: true });
    for (const page of [f.casey, f.jordan]) {
      await viewShare(page, "Alex", true); await page.reload();
      const form = page.getByRole("form", { name: "Record personal consent", exact: true });
      await form.getByRole("combobox").selectOption("I accept this exact increase");
      await form.getByRole("button", { name: "Record personal consent", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
      await expect(page.locator(".proposal")).toContainText("Your personal consent: Accepted");
    }
    const detail = await f.read();
    expect(detail.proposals[0].author_id).toBe(f.members[0]);
    expect(detail.proposals[0].status).toBe("EXECUTED");
    expect(detail.shares.map((s: { outstanding_minor: number }) => s.outstanding_minor)).toEqual([200, 2750, 2750]);
    expect(detail.shares[0].confirmed_minor).toBe(1800);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("recipient waiver and settled-share discussion remain linked in the workspace on mobile", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await openIssue(f.alex);
    await f.sam.setViewportSize({ width: 390, height: 844 });
    await viewShare(f.sam, "Alex", true);
    await f.sam.getByRole("button", { name: "Choose recipient waiver" }).click();
    await f.sam.getByLabel("Waiver amount (USD)").fill("5.00");
    await f.sam.getByLabel("Waiver reason").fill("Voluntary reduction from the resolution workspace.");
    await f.sam.getByRole("button", { name: "Confirm $5.00 waiver", exact: true }).click();
    await expect(f.sam.getByRole("region", { name: "Resolution progress" })).toContainText("Current balance: $2.00");
    const pid = (await post(f.alex, `/shares/${f.sid}/payments`, { amount_minor: 200 })).id;
    await post(f.sam, `/payments/${pid}/confirm`, { amount_minor: 200 });
    await f.alex.reload();
    await expect(f.alex.getByRole("region", { name: "Alex's share", exact: true })).toContainText("Settled");
    await expect(f.alex.getByRole("region", { name: "Resolution progress" })).toContainText("Original disputed amount: $5.00 · Current balance: $0.00");
    await expect(f.alex.getByRole("button", { name: "Open dispute", exact: true })).toHaveCount(0);
    await f.alex.getByLabel("Response", { exact: true }).fill("Still discussing the original issue after settlement.");
    await f.alex.getByRole("button", { name: "Add response", exact: true }).click();
    await expect(f.alex.locator(".dispute-response")).toHaveCount(1);
    await f.sam.reload();
    expect(await f.sam.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await f.read()).proposals).toHaveLength(0);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});


test("legacy resolution stays private and foreign-group workspace links disclose no records", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    const legacy = (await post(f.alex, "/expenses", { description: "Private legacy resolution", total_minor: 6000 })).id;
    const old = await (await f.sam.request.get(`/api/expenses/${legacy}`)).json();
    const address = `/history?expense=${legacy}&share=${old.shares[0].id}&view=resolution`;
    await f.sam.goto(address);
    await f.sam.getByLabel("Disputed amount (USD)").fill("5.00");
    await f.sam.getByLabel("Dispute reason").fill("Original private scope still applies.");
    await f.sam.getByRole("button", { name: "Open dispute", exact: true }).click();
    await expect(f.sam.getByRole("region", { name: "Resolution workspace", exact: true })).toContainText("Only the original two participants");
    await expect(f.sam.getByRole("button", { name: "Prepare redistribution proposal" })).toHaveCount(0);
    await f.casey.goto(address);
    await expect(f.casey.getByRole("alert")).toContainText("unavailable or you do not have access");
    await expect(f.casey.getByRole("region", { name: "Resolution workspace", exact: true })).toHaveCount(0);
    const gid = (await post(f.sam, "/groups", { name: "Private foreign-group route" })).id;
    await f.jordan.goto(`/groups/${gid}?expense=${f.eid}&share=${f.sid}&view=resolution`);
    await expect(f.jordan.getByRole("alert")).toContainText("do not have access");
    await expect(f.jordan.getByRole("region", { name: "Resolution workspace", exact: true })).toHaveCount(0);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});
