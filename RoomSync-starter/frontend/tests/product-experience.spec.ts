import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { command, showcaseFixture } from "./showcase-fixture";
import { composer, overview, people, records, supportingDiscussion, viewShare } from "./navigation";
test.setTimeout(120000);
async function login(browser: Browser, username: string) {
    const page = await browser.newPage();
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password").fill(`demo-${username}-test-123`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
    return page;
}
const refresh = async (page: Page) => { await page.bringToFront(); await page.getByRole("button", { name: "Refresh", exact: true }).click(); };
const confirmation = async (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Confirm action", exact: true }).click();
const local = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const source = (page: Page) => page.getByRole("region", { name: "Alex's share", exact: true });
const decision = (page: Page, id: number) => page.getByRole("region", { name: `Proposal #${id}`, exact: true });
test("connected four-session product journey uses UI for every core command", async ({ browser }) => {
    const pages: Page[] = [];
    try {
        for (const name of ["alex", "sam", "casey", "jordan"])
            pages.push(await login(browser, name));
        const [alex, sam, casey, jordan] = pages;
        const name = "Connected household " + crypto.randomUUID().slice(0, 8);
        await alex.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Groups", exact: true }).click();
        await alex.getByRole("link", { name: "Create group", exact: true }).click();
        await alex.getByLabel("Group name").fill(name);
        await alex.getByRole("button", { name: "Create group", exact: true }).click();
        await expect(alex.getByRole("heading", { name, exact: true })).toBeVisible();
        const gid = Number(new URL(alex.url()).pathname.split("/").at(-1));
        await alex.getByRole("link", { name: "Invite someone", exact: true }).first().click();
        for (const [index, username] of ["sam", "casey", "jordan"].entries()) {
            await alex.getByLabel("Invite username").fill(username);
            await alex.getByRole("button", { name: "Send invitation", exact: true }).click();
            await expect(alex.getByRole("status")).toHaveText("Invitation saved.");
            const invitee = pages[index + 1];
            await refresh(invitee);
            await invitee.getByRole("button", { name: `Accept invitation to ${name}`, exact: true }).click();
            await expect(invitee.getByRole("heading", { name, exact: true })).toBeVisible();
        }
        await refresh(sam);
        await sam.getByRole("link", { name: "Add expense", exact: true }).click();
        await sam.getByLabel("Description", { exact: true }).fill("Connected groceries");
        await sam.getByLabel("Total (USD)", { exact: true }).fill("100.00");
        await sam.getByRole("button", { name: "Select all group members" }).click();
        await expect(sam.getByRole("region", { name: "Allocation preview" }).getByText("$25.00", { exact: true })).toHaveCount(4);
        await sam.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(sam.getByRole("heading", { name: "Connected groceries", exact: true })).toBeVisible();
        const eid = Number(new URL(sam.url()).searchParams.get("expense"));
        const read = async () => (await (await sam.request.get(`/api/expenses/${eid}`)).json());
        await alex.goto(`/groups/${gid}?expense=${eid}`);
        await viewShare(alex, "Alex");
        const sid = (await read()).shares.find((s: {
            debtor: string;
        }) => s.debtor === "Alex").id;
        const keys: string[] = [];
        await alex.route(`**/api/shares/${sid}/payments`, async (route) => {
            keys.push(route.request().headers()["idempotency-key"]);
            const saved = await route.fetch();
            expect(saved.status()).toBe(201);
            if (keys.length === 1)
                await route.abort("failed");
            else
                await route.fulfill({ response: saved });
        });
        await alex.getByLabel("Payment amount (USD)").fill("18.00");
        await alex.getByRole("button", { name: "Report $18.00 paid", exact: true }).click();
        await expect(alex.getByRole("alert")).toContainText("Unable to reach RoomSync");
        await alex.reload();
        await alex.getByRole("button", { name: "Retry report $18.00", exact: true }).click();
        expect(keys).toHaveLength(2);
        expect(keys[1]).toBe(keys[0]);
        expect((await read()).outstanding_minor).toBe(7500);
        await sam.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Home", exact: true }).click();
        await sam.getByRole("button", { name: "Refresh", exact: true }).click();
        await sam.locator(".task-row").filter({ hasText: "Review Alex's payment report" }).filter({ hasText: name }).click();
        await expect(sam.locator(`[id^="action-receipt-"]`)).toBeFocused();
        await sam.getByRole("button", { name: "Confirm $18.00 received", exact: true }).click();
        await expect(source(sam)).toContainText("Remaining: $7.00");
        expect((await read()).outstanding_minor).toBe(5700);
        await overview(sam);
        await viewShare(sam, "Casey");
        await sam.getByLabel("Due date and time", { exact: true }).fill(local(new Date(Date.now() - 86400000)));
        await sam.getByLabel("Due date reason", { exact: true }).fill("Synthetic collection notice before an extension.");
        await sam.getByRole("button", { name: "Save due date", exact: true }).click();
        await expect.poll(async () => (await (await casey.request.get("/api/notifications")).json()).notifications.some((n: {
            expense_id: number;
            kind: string;
        }) => n.expense_id === eid && n.kind === "COLLECTION"), { timeout: 15000 }).toBe(true);
        await casey.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: /^Inbox/ }).click();
        await casey.getByRole("tab", { name: /^Updates/ }).click();
        await casey.getByRole("listitem").filter({ hasText: "Review an overdue share" }).filter({ hasText: "Connected groceries" }).getByRole("link", { name: "Open related record", exact: true }).click();
        await expect(casey.locator('[id^="action-payment-"]')).toBeFocused();
        await casey.getByLabel("Requested later date and time").fill(local(new Date(Date.now() + 10 * 86400000)));
        await casey.getByLabel("Extension reason (visible to authorized members)").fill("Need a little longer.");
        await casey.getByRole("button", { name: "Request extension", exact: true }).click();
        await expect(casey.getByRole("region", { name: "Casey's due date" })).toContainText("Pending recipient decision");
        await refresh(sam);
        await sam.getByLabel("Extension decision", { exact: true }).selectOption("Approve");
        await sam.getByLabel("Extension decision reason", { exact: true }).fill("Agreed later date.");
        await sam.getByRole("button", { name: "Decide extension", exact: true }).click();
        await expect(sam.getByRole("form",{name:"Decide extension",exact:true})).toHaveCount(0);
        await expect(sam.getByRole("region", { name: "Casey's due date" })).toContainText("Agreed later date.");
        expect((await read()).outstanding_minor).toBe(5700);
        await refresh(alex);
        await alex.getByRole("link", { name: "Question this share", exact: true }).click();
        await alex.getByLabel("Disputed amount (USD)").fill("5.00");
        await alex.getByLabel("Dispute reason").fill("Please reconsider the personal items.");
        await alex.getByRole("button", { name: "Open dispute", exact: true }).click();
        await expect(alex.getByRole("region", { name: "Resolution progress" })).toContainText("Original disputed amount: $5.00");
        await overview(sam);
        await viewShare(sam, "Alex", true);
        await sam.getByRole("button", { name: "Choose recipient waiver", exact: true }).click();
        await sam.getByLabel("Waiver amount (USD)").fill("3.00");
        await sam.getByLabel("Waiver reason").fill("Voluntary contribution.");
        await sam.getByRole("button", { name: "Confirm $3.00 waiver", exact: true }).click();
        await expect(sam.getByRole("region", { name: "Resolution progress" })).toContainText("Current balance: $4.00");
        await refresh(alex);
        await alex.getByRole("button", { name: "Prepare redistribution proposal", exact: true }).click();
        await alex.getByLabel("Proposal reason (visible to authorized members)").fill("Exact two-dollar redistribution with personal consent.");
        for (const [member, amount] of [["Alex", "-2.00"], ["Casey", "1.00"], ["Jordan", "1.00"]])
            await alex.getByLabel(`${member} change (USD)`).fill(amount);
        await alex.getByRole("checkbox", { name: /I reviewed the exact changes/ }).check();
        await alex.getByRole("button", { name: /^Publish proposal for dispute/ }).click();
        await confirmation(alex);
        await expect(alex.locator(".proposal")).toHaveCount(1);
        const pid = (await read()).proposals[0].id;
        const address = `/groups/${gid}?expense=${eid}&share=${sid}&view=resolution&proposal=${pid}`;
        for (const page of [alex, sam, casey]) {
            await page.goto(address);
            const form = decision(page, pid).getByRole("form", { name: "Record vote", exact: true });
            await form.getByLabel("Your public vote").selectOption("YES");
            await form.getByRole("button", { name: "Record vote", exact: true }).click();
            await expect(page.getByRole("status")).toContainText("Action recorded");
        }
        expect((await read()).shares[0].outstanding_minor).toBe(400);
        await refresh(alex);
        const accept = decision(alex, pid).getByRole("form", { name: "Record resolution decision", exact: true });
        await accept.getByRole("combobox").selectOption("I accept these terms");
        await accept.getByRole("button").click();
        await confirmation(alex);
        for (const page of [casey, jordan]) {
            await page.goto(address + "&action=consent");
            await expect(page.locator(`#action-consent-${pid}`)).toBeFocused();
            const consent = decision(page, pid).getByRole("form", { name: "Record personal consent", exact: true });
            await consent.getByRole("combobox").selectOption("I accept this exact increase");
            await consent.getByRole("button").click();
            await confirmation(page);
            await expect(decision(page, pid)).toContainText("Your personal consent: Accepted");
        }
        expect((await read()).shares.map((s: {
            outstanding_minor: number;
        }) => s.outstanding_minor)).toEqual([200, 2600, 2600]);
        expect((await read()).outstanding_minor).toBe(5400);
        await jordan.reload();
        await expect(decision(jordan, pid)).toContainText("Executed once");
        await expect(jordan.getByRole("status").filter({ hasText: "This proposal is executed" })).toBeVisible();
        await refresh(alex);
        await supportingDiscussion(alex);
        await alex.getByRole("button", { name: "Resolve dispute", exact: true }).click();
        await confirmation(alex);
        await expect(alex.getByRole("region", { name: /^Dispute #/ })).toContainText("Resolved");
        await people(alex);
        await alex.getByText("Leave this group", { exact: true }).click();
        await alex.getByRole("button", { name: "Exit group", exact: true }).click();
        await confirmation(alex);
        await expect(alex).toHaveURL(new RegExp(`/history\\?history_group=${gid}$`));
        await alex.locator(".expense-item").filter({ hasText: "Connected groceries" }).click();
        const downloadEvent = alex.waitForEvent("download");
        await alex.getByRole("link", { name: "Export all your authorized history", exact: true }).click();
        const download = await downloadEvent;
        const history = JSON.parse(await readFile((await download.path())!, "utf8"));
        expect(history.expenses.some((e: {
            id: number;
        }) => e.id === eid)).toBe(true);
        expect(JSON.stringify(history)).not.toContain("password_hash");
        await sam.goto(`/groups/${gid}?view=people`);
        await sam.getByLabel("Invite username").fill("alex");
        await sam.getByRole("button", { name: "Send invitation", exact: true }).click();
        await expect(sam.getByRole("status")).toHaveText("Invitation saved.");
        await alex.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Home", exact: true }).click();
        await refresh(alex);
        await alex.getByRole("button", { name: `Accept invitation to ${name}`, exact: true }).click();
        await expect(alex.getByRole("heading", { name, exact: true })).toBeVisible();
        await alex.goto(address);
        await expect(source(alex)).toContainText("Remaining: $2.00");
        expect((await read()).shares[0].id).toBe(sid);
        await jordan.goto(`/groups/${gid}?expense=99999999&share=${sid}`);
        await expect(jordan.getByRole("alert")).toContainText("unavailable");
        await expect(jordan.locator(".detail")).toHaveCount(0);
        await expect(jordan.getByRole("link", { name: "Back to Home", exact: true })).toBeVisible();
    }
    finally {
        await Promise.all(pages.map(p => p.context().close()));
    }
});
test("AUD-001 zero allocation never names a nonpayer as payer", async ({ browser }) => {
    const f = await showcaseFixture(browser);
    try {
        const session = await (await f.alex.request.get("/api/session")).json(), sam = await (await f.sam.request.get("/api/session")).json();
        const eid = (await command(f.alex, `/groups/${f.groupId}/expenses`, { description: "One cent reviewed", total_minor: 1, participant_ids: [session.viewer.id, sam.viewer.id], remainder_policy: "PAYER" })).id;
        await f.sam.goto(`/groups/${f.groupId}?expense=${eid}`);
        const member = f.sam.getByRole("region", { name: "Member share summaries" }).getByRole("listitem").filter({ has: f.sam.getByText("Sam", { exact: true }) });
        await expect(member).toContainText("No amount due");
        await expect(member).not.toContainText("Expense payer");
        await expect(member.getByRole("link")).toHaveCount(0);
        await expect(f.sam.getByRole("region", { name: "Expense settlement breakdown" })).toContainText("no payable shares");
    }
    finally {
        await Promise.all(f.pages.map(p => p.context().close()));
    }
});
test("AUD-002 settled issue explains waiver ineligibility; uncertain waiver retains exact recovery", async ({ browser }) => {
    const f = await showcaseFixture(browser);
    try {
        // This supersedes the fixture's unexecuted proposal, using the existing waiver command.
        let lose = true;
        const keys: string[] = [];
        await f.sam.goto(`/groups/${f.groupId}?expense=${f.expenseId}&share=${f.shareId}&view=resolution`);
        await f.sam.getByRole("button", { name: "Choose recipient waiver", exact: true }).click();
        await f.sam.getByLabel("Waiver amount (USD)").fill("4.00");
        await f.sam.getByLabel("Waiver reason").fill("Conclude the receivable, retain the issue.");
        await f.sam.route(`**/api/shares/${f.shareId}/waivers`, async (route) => { keys.push(route.request().headers()["idempotency-key"]); const response = await route.fetch(); expect(response.status()).toBe(201); if (lose) {
            lose = false;
            await route.abort("failed");
        }
        else
            await route.fulfill({ response }); });
        await f.sam.getByRole("button", { name: "Confirm $4.00 waiver", exact: true }).click();
        await expect(f.sam.getByRole("button", { name: "Retry waiver", exact: true })).toBeVisible();
        await f.sam.reload();
        await expect(f.sam.getByRole("button", { name: "Recover previous waiver", exact: true })).toBeVisible();
        await f.sam.getByRole("button", { name: "Retry waiver", exact: true }).click();
        await expect(f.sam.getByRole("button", { name: "Retry waiver", exact: true })).toHaveCount(0);
        await expect(f.sam.getByRole("button", { name: "Choose recipient waiver", exact: true })).toHaveCount(0);
        await expect(f.sam.getByText("Nothing remains to waive.", { exact: false })).toBeVisible();
        expect(keys[1]).toBe(keys[0]);
        expect((await f.read()).shares[0].waivers).toHaveLength(2);
        await expect(f.sam.getByRole("region", { name: "Resolution progress" })).toContainText("Open");
    }
    finally {
        await Promise.all(f.pages.map(p => p.context().close()));
    }
});
test("AUD-003 changed review terms clear acknowledgement; unknown publication retries the same payload", async ({ browser }) => {
    const f = await showcaseFixture(browser);
    try {
        await command(f.alex, `/proposals/${f.proposalId}/withdraw`, {});
        await f.alex.goto(`/groups/${f.groupId}?expense=${f.expenseId}&share=${f.shareId}&view=resolution`);
        await f.alex.getByRole("button", { name: "Prepare redistribution proposal", exact: true }).click();
        const form = f.alex.getByRole("form", { name: `Publish proposal for dispute #${f.disputeId}`, exact: true });
        await form.getByLabel("Proposal reason (visible to authorized members)").fill("Exact revised terms.");
        for (const [name, amount] of [["Alex", "-2.00"], ["Casey", "1.00"], ["Jordan", "1.00"]])
            await form.getByLabel(`${name} change (USD)`).fill(amount);
        const ack = form.getByRole("checkbox");
        await ack.check();
        await form.getByLabel("Alex change (USD)").fill("-3.00");
        await expect(ack).not.toBeChecked();
        await form.getByLabel("Casey change (USD)").fill("2.00");
        await ack.check();
        // A changed authoritative balance invalidates review while retaining draft amounts.
        await command(f.sam, `/shares/${f.shareId}/waivers`, { amount_minor: 1, reason: "New context before publication." });
        await refresh(f.alex);
        await expect(ack).not.toBeChecked();
        await expect(form.getByLabel("Alex change (USD)")).toHaveValue("-3.00");
        await f.alex.reload();
        await expect(ack).not.toBeChecked();
        await expect(form.getByLabel("Casey change (USD)")).toHaveValue("2.00");
        const requests: {
            key: string;
            payload: string | null;
        }[] = [];
        await f.alex.route(`**/api/disputes/${f.disputeId}/proposals`, async (route) => { requests.push({ key: route.request().headers()["idempotency-key"], payload: route.request().postData() }); const saved = await route.fetch(); expect(saved.status()).toBe(201); if (requests.length === 1)
            await route.abort("failed");
        else
            await route.fulfill({ response: saved }); });
        await ack.check();
        await form.getByRole("button", { name: /^Publish proposal/ }).click();
        await confirmation(f.alex);
        await expect(form.getByRole("button", { name: /^Retry publish/ })).toBeVisible();
        await command(f.sam, `/shares/${f.shareId}/waivers`, { amount_minor: 1, reason: "Changed after uncertain commit." });
        await f.alex.reload();
        await expect(form.getByLabel("Alex change (USD)")).toBeDisabled();
        await form.getByRole("button", { name: /^Retry publish/ }).click();
        await expect(form.getByRole("button", { name: /^Retry publish/ })).toHaveCount(0);
        expect(requests).toHaveLength(2);
        expect(requests[1]).toEqual(requests[0]);
        expect((await f.read()).proposals).toHaveLength(2);
    }
    finally {
        await Promise.all(f.pages.map(p => p.context().close()));
    }
});
