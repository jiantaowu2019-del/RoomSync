import { composer, people, showPayments, viewShare, overview, memberSummary, supportingDiscussion } from "./navigation";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.setTimeout(100_000);

async function post(page: Page, path: string, data: object) {
  const origin = new URL(page.url()).origin;
  const result = await page.request.post(origin + "/api" + path, {
    data, headers: { Origin: origin, "Idempotency-Key": crypto.randomUUID() },
  });
  expect(result.ok(), await result.text()).toBe(true);
  return result.status() === 204 ? null : result.json();
}

async function fixture(browser: Browser) {
  const pages: Page[] = [];
  try {
    for (const username of ["alex", "sam", "casey", "jordan"]) {
      const page = await browser.newPage(); pages.push(page);
      await page.goto("/");
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password").fill(`demo-${username}-test-123`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
    }
    const [alex, sam, casey, jordan] = pages;
    const origin = new URL(alex.url()).origin;
    const groupId = (await post(alex, "/groups", { name: "Complete MVP acceptance " + crypto.randomUUID().slice(0, 8) })).id;
    for (const [index, username] of ["sam", "casey", "jordan"].entries()) {
      await post(alex, `/groups/${groupId}/invitations`, { username });
      await post(pages[index + 1], `/groups/${groupId}/join`, {});
    }
    const members = await Promise.all(pages.map(async p => (await (await p.request.get(origin + "/api/session")).json()).viewer.id));
    const description = "MVP food " + crypto.randomUUID().slice(0, 8);
    const expenseId = (await post(sam, `/groups/${groupId}/expenses`, {
      description, total_minor: 10000, participant_ids: members, remainder_policy: "PAYER",
    })).id;
    const getDetail = async () => (await (await sam.request.get(origin + `/api/expenses/${expenseId}`)).json());
    const shares = (await getDetail()).shares;
    const shareId = shares.find((s: { debtor: string }) => s.debtor === "Alex").id;
    const paymentId = (await post(alex, `/shares/${shareId}/payments`, { amount_minor: 1800 })).id;
    await post(sam, `/payments/${paymentId}/confirm`, { amount_minor: 1800 });
    const address = `/groups/${groupId}?expense=${expenseId}&share=${shareId}&view=resolution`;
    await Promise.all(pages.map(p => p.goto(address)));
    for (const page of pages) await showPayments(page);
    await expect(share(alex)).toContainText("Remaining: $7.00");
    return { pages, alex, sam, casey, jordan, groupId, expenseId, shareId, shares, members, description, address, origin, getDetail };
  } catch (error) { await Promise.all(pages.map(p => p.context().close())); throw error; }
}

function share(page: Page) { return page.getByRole("region", { name: "Alex's share", exact: true }); }
function discussion(page: Page) { return page.getByRole("region", { name: "Alex's dispute", exact: true }); }
function proposal(page: Page, id: number) { return page.getByRole("region", { name: `Proposal #${id}`, exact: true }); }
async function refresh(page: Page) {
  await page.bringToFront();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
}
async function openDispute(page: Page, amount: string) {
  await discussion(page).getByLabel("Disputed amount (USD)").fill(amount);
  await discussion(page).getByLabel("Dispute reason").fill("Please review my recorded share.");
  await discussion(page).getByRole("button", { name: "Open dispute", exact: true }).click();
  await expect(discussion(page).getByLabel("Disputed amount (USD)")).toHaveCount(0);
}
async function recordVote(page: Page, id: number) {
  const form = proposal(page, id).getByRole("form", { name: "Record vote", exact: true });
  await form.getByLabel("Your public vote").selectOption("YES");
  const response = page.waitForResponse(r => r.url().endsWith(`/api/proposals/${id}/votes`) && r.request().method() === "POST");
  await form.getByRole("button", { name: "Record vote", exact: true }).click();
  expect((await response).status()).toBe(201);
}
async function agree(page: Page, id: number, acknowledged = true) {
  const form = proposal(page, id).getByRole("form", { name: "Record personal consent", exact: true });
  await form.getByRole("combobox").selectOption("I accept this exact increase");
  await form.getByRole("button", { name: "Record personal consent", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
  if (acknowledged) await expect(proposal(page, id)).toContainText("Your personal consent: Accepted");
}

test("four sessions integrate waiver, closed history, voting, personal consent and redistribution", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await openDispute(f.alex, "5.00");
    await refresh(f.sam);
    for (const body of ["First receipt explanation.", "Second receipt explanation."]) {
      await discussion(f.sam).getByLabel("Response", { exact: true }).fill(body);
      await discussion(f.sam).getByRole("button", { name: "Add response", exact: true }).click();
    }
    await f.sam.getByRole("button", { name: "Choose recipient waiver", exact: true }).click();
    await share(f.sam).getByLabel("Waiver amount (USD)").fill("3.00");
    await share(f.sam).getByLabel("Waiver reason").fill("Voluntary partial concession.");
    await share(f.sam).getByRole("button", { name: "Confirm $3.00 waiver", exact: true }).click();
    await expect(share(f.sam)).toContainText("Remaining: $4.00");
    await refresh(f.alex);
    await expect(share(f.alex)).toContainText("Remaining: $4.00");
    await discussion(f.alex).getByRole("button", { name: "Resolve dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(discussion(f.alex)).toContainText("Resolved · Read-only");
    await openDispute(f.alex, "4.00");
    await discussion(f.alex).getByRole("button", { name: "Withdraw dispute", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(discussion(f.alex)).toContainText("Withdrawn · Read-only");
    await openDispute(f.alex, "4.00");
    const source = (await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex");
    const did = source.active_dispute_id;
    await refresh(f.sam);
    await f.sam.getByRole("button", { name: "Prepare redistribution proposal", exact: true }).click();
    const form = f.sam.getByRole("form", { name: `Publish proposal for dispute #${did}`, exact: true });
    await form.getByLabel("Proposal reason (visible to authorized members)").fill("Reduce Alex by $2; Casey and Jordan explicitly consider $1 each.");
    for (const [name, delta] of [["Alex", "-2.00"], ["Casey", "1.00"], ["Jordan", "1.00"]]) {
      await form.getByLabel(`${name} change (USD)`).fill(delta);
    }
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: `Publish proposal for dispute #${did}`, exact: true }).click();
    await f.sam.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(f.sam.locator(".proposal")).toHaveCount(1);
    const pid = (await f.getDetail()).proposals[0].id;
    for (const page of [f.alex, f.sam, f.casey]) { await refresh(page); await recordVote(page, pid); }
    await refresh(f.alex);
    await expect(proposal(f.alex, pid)).toContainText("Group vote: APPROVED");
    await expect(share(f.alex)).toContainText("Remaining: $4.00");
    expect((await f.getDetail()).shares.map((s: { outstanding_minor: number }) => s.outstanding_minor)).toEqual([400, 2500, 2500]);
    const acceptance = proposal(f.alex, pid).getByRole("form", { name: "Record resolution decision", exact: true });
    await acceptance.getByRole("combobox").selectOption("I accept these terms");
    await acceptance.getByRole("button", { name: "Record resolution decision", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(acceptance).toHaveCount(0);
    for (const page of [f.casey, f.jordan]) { await refresh(page); await agree(page, pid); }
    await expect(proposal(f.jordan, pid)).toContainText("EXECUTED");
    for (const page of f.pages) {
      await page.reload();
      await expect(share(page)).toContainText("Confirmed cash: $18.00");
      await expect(share(page)).toContainText("Waiver: $3.00");
      await expect(share(page)).toContainText("Redistribution: −$2.00");
      await expect(share(page)).toContainText("Remaining: $2.00");
      await supportingDiscussion(page);
      await expect(discussion(page).locator(".dispute-response")).toHaveCount(2);
      await overview(page);
      await expect(memberSummary(page, "Casey")).toContainText("Remaining: $26.00");
      await viewShare(page, "Alex", true);
      await expect(page.locator(".detail .balance")).toContainText("$54.00");
      await expect(page).toHaveURL(new URL(f.address, f.origin).toString());
    }
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("persistent in-app reminders deep-link to the expense and extensions reschedule without changing balances", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    const due = f.sam.getByRole("region", { name: "Alex's due date", exact: true });
    const past = new Date(Date.now() - 86_400_000);
    const local = new Date(past.getTime() - past.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    await due.getByLabel("Due date and time", { exact: true }).fill(local);
    await due.getByLabel("Due date reason", { exact: true }).fill("Synthetic overdue acceptance check.");
    await due.getByRole("button", { name: "Save due date", exact: true }).click();
    await expect.poll(async () => {
      const box = await (await f.alex.request.get(f.origin + "/api/notifications")).json();
      return box.notifications.filter((n: { kind: string; expense_id: number }) => n.kind === "COLLECTION" && n.expense_id === f.expenseId).length;
    }, { timeout: 15_000 }).toBe(1);
    const box = await (await f.alex.request.get(f.origin + "/api/notifications")).json();
    const notice = box.notifications.find((n: { kind: string; expense_id: number }) => n.kind === "COLLECTION" && n.expense_id === f.expenseId);
    await f.alex.getByRole("link", { name: /^Inbox/ }).click();
    await expect(f.alex.getByRole("heading", { name: "Inbox",exact:true })).toBeVisible();
    await f.alex.getByRole("tab",{name:/^Updates/}).click();
    const item = f.alex.getByRole("listitem").filter({has:f.alex.getByRole("form",{name:`Mark notification #${notice.id} read`,exact:true})});
    await expect(item).toContainText("A recorded share is due.");
    await item.getByRole("link", { name: "Open related record", exact: true }).click();
    await expect(f.alex).toHaveURL(new URL(`/groups/${f.groupId}?expense=${f.expenseId}&share=${f.shareId}&action=payment`, f.origin).toString());
    await viewShare(f.alex, "Alex", true);
    await showPayments(f.alex);
    await showPayments(f.alex);
    const extension = f.alex.getByRole("region", { name: "Alex's due date", exact: true });
    const future = new Date(Date.now() + 10 * 86_400_000);
    const later = new Date(future.getTime() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    await extension.getByLabel("Requested later date and time").fill(later);
    await extension.getByLabel("Extension reason (visible to authorized members)").fill("Request more time for this synthetic obligation.");
    await extension.getByRole("button", { name: "Request extension", exact: true }).click();
    await expect(extension).toContainText("Pending recipient decision");
    await refresh(f.sam);
    await due.getByLabel("Extension decision", { exact: true }).selectOption("Approve");
    await due.getByLabel("Extension decision reason", { exact: true }).fill("Approved the proposed later date.");
    await due.getByRole("button", { name: "Decide extension", exact: true }).click();
    await expect(due.getByRole("form",{name:"Decide extension",exact:true})).toHaveCount(0);
    await expect(due).toContainText("Approved the proposed later date.");
    await refresh(f.alex);
    await expect(extension).toContainText("Approved the proposed later date.");
    await expect(share(f.alex)).toContainText("Remaining: $7.00");
    const saved = (await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor === "Alex");
    expect(saved.extensions[0].accepted).toBe(true);
    expect(saved.due_history).toHaveLength(2);
    expect(new Date(saved.due_at).getTime()).toBeGreaterThan(Date.now());
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("exit retains only direct history, permits historical settlement and exports authorized JSON", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await openDispute(f.alex, "5.00");
    const unrelated = (await post(f.sam, `/groups/${f.groupId}/expenses`, {
      description: "Unrelated future-only scope", total_minor: 9000, participant_ids: f.members.slice(1), remainder_policy: "PAYER",
    })).id;
    await people(f.alex);
    await f.alex.getByText("Leave this group",{exact:true}).click();
    await f.alex.getByRole("button", { name: "Exit group", exact: true }).click();
    await f.alex.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
    await expect(f.alex).toHaveURL(f.origin + `/history?history_group=${f.groupId}`);
    await f.alex.locator(".expense-item").filter({hasText:f.description}).click();
    await expect(f.alex).toHaveURL(new URL(`/history?expense=${f.expenseId}&history_group=${f.groupId}`, f.origin).toString());
    await expect(f.alex.getByText("You are viewing directly involved pre-exit history.", { exact: false })).toBeVisible();
    await viewShare(f.alex, "Alex", true);
    await showPayments(f.alex);
    await expect(discussion(f.alex).getByLabel("Disputed amount (USD)")).toHaveCount(0);
    await share(f.alex).getByLabel("Payment amount (USD)").fill("1.00");
    await share(f.alex).getByRole("button", { name: "Report $1.00 paid", exact: true }).click();
    await expect(share(f.alex)).toContainText("Awaiting confirmation: $1.00");
    await refresh(f.sam);
    await share(f.sam).getByRole("button", { name: "Confirm $1.00 received", exact: true }).click();
    await expect(share(f.sam)).toContainText("Remaining: $6.00");
    await refresh(f.alex);
    await expect(share(f.alex)).toContainText("Remaining: $6.00");
    const downloadEvent = f.alex.waitForEvent("download");
    await f.alex.getByRole("link", { name: "Export all your authorized history", exact: true }).click();
    const download = await downloadEvent;
    const content = JSON.parse(await readFile((await download.path())!, "utf8"));
    const record = content.expenses.find((e: { id: number }) => e.id === f.expenseId);
    expect(record).toBeTruthy();
    expect(content.expenses.some((e: { id: number }) => e.id === unrelated)).toBe(false);
    expect(record.shares.find((s: { debtor: string }) => s.debtor === "Alex").confirmed_minor).toBe(1900);
    expect(JSON.stringify(content)).not.toContain("password_hash");
    expect(JSON.stringify(content)).not.toContain("payment_url");
    await f.alex.goto(`/groups/${f.groupId}?expense=${unrelated}`);
    await expect(f.alex.getByRole("alert")).toContainText("do not have access");
    await expect(f.alex.getByRole("heading", { name: "Unrelated future-only scope" })).toHaveCount(0);
    await people(f.sam);
    await f.sam.getByLabel("Invite username").fill("alex");
    await f.sam.getByRole("button", { name: "Send invitation", exact: true }).click();
    await expect(f.sam.getByRole("status")).toContainText("Invitation saved.");
    const invitation=(await (await f.alex.request.get(f.origin+"/api/groups")).json()).find((g: { id: number }) => g.id===f.groupId);
    await f.alex.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Home",exact:true}).click();
    const joined=f.alex.waitForResponse(r => r.url().endsWith(`/api/groups/${f.groupId}/join`) && r.request().method()==="POST");
    await f.alex.getByRole("button", { name: /^Accept invitation to Complete MVP acceptance/ }).click();
    const acceptance=await joined;
    expect(acceptance.status()).toBe(204);
    expect(acceptance.request().postDataJSON().invitation_id).toBe(invitation.invitation_id);
    await f.alex.goto(f.address);
    await expect(share(f.alex)).toContainText("Remaining: $6.00");
    expect((await f.getDetail()).shares.find((s: { debtor: string }) => s.debtor==="Alex").id).toBe(f.shareId);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("lost final consent recovers one redistribution after reload", async ({ browser }) => {
  const f = await fixture(browser);
  try {
    const did = (await post(f.alex, `/shares/${f.shareId}/disputes`, { amount_minor: 500, reason: "Consent retry acceptance." })).id;
    const pid = (await post(f.sam, `/disputes/${did}/proposals`, {
      reason: "Exact two-dollar redistribution.", terms: f.shares.map((s: { id: number; debtor: string }) => ({ share_id: s.id, delta_minor: s.debtor === "Alex" ? -200 : 100 })),
    })).id;
    for (const page of [f.alex, f.sam, f.casey]) await post(page, `/proposals/${pid}/votes`, { choice: "YES" });
    await post(f.alex, `/proposals/${pid}/acceptance`, { accepted: true });
    await post(f.jordan, `/proposals/${pid}/consents`, { accepted: true });
    await f.casey.reload();
    let lose = true;
    const keys: (string | undefined)[] = [];
    await f.casey.route(`**/api/proposals/${pid}/consents`, async route => {
      keys.push(route.request().headers()["idempotency-key"]);
      const response = await route.fetch(); expect(response.status()).toBe(201);
      if (lose) { lose = false; await route.abort("failed"); } else await route.fulfill({ response });
    });
    await agree(f.casey, pid, false);
    await expect(proposal(f.casey, pid).getByRole("button", { name: "Retry record personal consent", exact: true })).toBeVisible();
    await f.casey.reload();
    await expect(proposal(f.casey, pid)).toContainText("EXECUTED");
    await proposal(f.casey, pid).getByRole("button", { name: "Retry record personal consent", exact: true }).click();
    await expect(proposal(f.casey, pid).getByRole("button", { name: "Retry record personal consent", exact: true })).toHaveCount(0);
    expect(keys).toHaveLength(2); expect(keys[1]).toBe(keys[0]);
    const saved = await f.getDetail();
    expect(saved.audit.filter((a: { kind: string }) => a.kind === "PROPOSAL_EXECUTED")).toHaveLength(1);
    expect(saved.shares.find((s: { debtor: string }) => s.debtor === "Casey").outstanding_minor).toBe(2600);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});

test("an unfinished expense save cannot reset a later draft", async ({ browser }) => {
  const f = await fixture(browser);
  await overview(f.sam);
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  let committed!: () => void;
  const saved = new Promise<void>(resolve => { committed = resolve; });
  try {
    await f.sam.route(`**/api/groups/${f.groupId}/expenses`, async route => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(201); committed();
      await delayed; await route.fulfill({ response });
    });
    await composer(f.sam);
    await f.sam.getByLabel("Description", { exact: true }).fill("First acknowledged expense");
    await f.sam.getByLabel("Total (USD)", { exact: true }).fill("12.34");
    await f.sam.getByRole("checkbox", { name: "Casey", exact: true }).check();
    await f.sam.getByRole("button", { name: "Add expense", exact: true }).click();
    await saved;
    await expect(f.sam.getByLabel("Description", { exact: true })).toBeDisabled();
    await expect(f.sam.getByLabel("Total (USD)", { exact: true })).toBeDisabled();
    release();
    await expect(f.sam.getByRole("heading",{name:"First acknowledged expense",exact:true})).toBeVisible();
    await composer(f.sam);
    await expect(f.sam.getByLabel("Description", { exact: true })).toBeEnabled();
    await expect(f.sam.getByLabel("Total (USD)", { exact: true })).toHaveValue("");
    await f.sam.getByLabel("Description", { exact: true }).fill("Keep the second draft");
    await f.sam.getByLabel("Total (USD)", { exact: true }).fill("10.01");
    await f.sam.getByRole("checkbox", { name: "Casey", exact: true }).check();
    await expect(f.sam.getByRole("button", { name: "Add expense", exact: true })).toBeEnabled();
    await f.sam.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(f.sam.getByLabel("Description", { exact: true })).toHaveValue("Keep the second draft");
    await expect(f.sam.getByLabel("Total (USD)", { exact: true })).toHaveValue("10.01");
    await expect(f.sam.getByRole("region", { name: "Allocation preview" }).locator("li")).toHaveText(["Sam$5.01", "Casey$5.00"]);
  } finally { release(); await Promise.all(f.pages.map(p => p.context().close())); }
});

test("a former participant returns from mock payment to the authorized historical expense", async ({ browser }) => {
  const f=await fixture(browser);
  try {
    const eid=(await post(f.alex,`/groups/${f.groupId}/expenses`,{
      description:"Historical mock payment return",total_minor:6000,participant_ids:f.members.slice(0,2),remainder_policy:"PAYER",
    })).id;
    const read=async () => (await (await f.alex.request.get(f.origin+`/api/expenses/${eid}`)).json());
    const sid=(await read()).shares[0].id;
    const first=(await post(f.sam,`/shares/${sid}/payments`,{amount_minor:1000})).id;
    await post(f.alex,`/payments/${first}/confirm`,{amount_minor:1000});
    await post(f.sam,`/groups/${f.groupId}/exit`,{});
    await f.sam.goto(`/history?expense=${eid}&share=${sid}`);
    const own=f.sam.getByRole("region",{name:"Sam's share",exact:true});
    await own.getByLabel("Payment amount (USD)").fill("5.00");
    await f.sam.context().route("https://pay.example.test/**",route => route.fulfill({contentType:"text/html",body:"Mock handoff only"}));
    const popupEvent=f.sam.waitForEvent("popup");
    await own.getByRole("link",{name:"Go to payment",exact:true}).click();
    const popup=await popupEvent;
    await popup.close();
    await f.sam.bringToFront();
    await f.sam.evaluate(() => window.dispatchEvent(new Event("focus")));
    const dialog=f.sam.getByRole("dialog",{name:"Did you transfer $5.00 to Alex?",exact:true});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link",{name:"Review original expense",exact:true})).toHaveAttribute("href",`/history?expense=${eid}&share=${sid}`);
    await dialog.getByRole("button",{name:"Transferred, report $5.00",exact:true}).click();
    await expect(f.sam).toHaveURL(new URL(`/history?expense=${eid}&share=${sid}`,f.origin).toString());
    await expect(own).toContainText("Awaiting confirmation: $5.00");
    await expect(own).toContainText("Remaining: $20.00");
    expect((await read()).shares[0].payments).toHaveLength(2);
    await expect(f.sam.getByRole("alert")).toHaveCount(0);
  } finally { await Promise.all(f.pages.map(p => p.context().close())); }
});
