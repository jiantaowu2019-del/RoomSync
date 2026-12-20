import { composer, people, records, overview, viewShare, memberSummary } from "./navigation";
import { expect, test, type Browser, type Page } from "@playwright/test";
test.setTimeout(60000);
async function signIn(browser: Browser, username: string, freezeTime = false) {
    const page = await browser.newPage();
    if (freezeTime) {
        await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
        await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
    }
    await page.goto("/");
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password").fill(`demo-${username}-test-123`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
    return page;
}
async function setupGroup(alex: Page, name: string, members: string[]) {
    await alex.goto("/groups?view=new");
    await alex.getByLabel("Group name").fill(name);
    await alex.getByRole("button", { name: "Create group", exact: true }).click();
    await expect(alex.getByRole("heading", { name, exact: true })).toBeVisible();
    await people(alex);
    for (const member of members) {
        await alex.getByLabel("Invite username").fill(member);
        await alex.getByRole("button", { name: "Send invitation", exact: true }).click();
        await expect(alex.getByRole("status")).toHaveText("Invitation saved.");
    }
}
async function accept(page: Page, name: string) {
    await page.goto("/");
    await page.getByRole("button", { name: "Accept invitation to " + name, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}
async function fillExpense(page: Page, description: string, total: string) {
    if (!await page.getByLabel("Description", { exact: true }).count())
        await composer(page);
    await page.getByLabel("Description", { exact: true }).fill(description);
    await page.getByLabel("Total (USD)", { exact: true }).fill(total);
}
async function openExpense(page: Page, description: string) {
    await page.goto(new URL(page.url()).pathname);
    await page.locator(".expense-item").filter({ hasText: description }).click();
    await expect(page.getByRole("heading", { name: description, exact: true })).toBeVisible();
}
function share(page: Page, name: string) {
    return page.getByRole("region", { name: name + "'s share" });
}
test("four members settle the expense one share at a time", async ({ browser }) => {
    const [alex, sam, casey, jordan] = await Promise.all(["alex", "sam", "casey", "jordan"].map(name => signIn(browser, name)));
    try {
        const group = "Four-member house";
        const description = "November groceries";
        await setupGroup(alex, group, ["sam", "casey", "jordan"]);
        await Promise.all([sam, casey, jordan].map(page => accept(page, group)));
        await alex.getByRole("button", { name: "Refresh", exact: true }).click();
        await composer(alex);
        await expect(alex.getByRole("checkbox", { name: "Jordan" })).toBeVisible();
        await expect(alex.getByRole("checkbox", { name: "Alex (payer)" })).toBeChecked();
        await expect(alex.getByRole("checkbox", { name: "Alex (payer)" })).toBeDisabled();
        await expect(alex.getByRole("checkbox", { name: "Sam" })).not.toBeChecked();
        await fillExpense(alex, description, "120.00");
        await alex.getByRole("button", { name: "Select all group members" }).click();
        await expect(alex.getByRole("region", { name: "Allocation preview" }).getByText("$30.00", { exact: true })).toHaveCount(4);
        await expect(alex.getByRole("radio")).toHaveCount(0);
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(alex.locator(".balance")).toContainText("$90.00");
        for (const [name, debtor, remaining] of [
            ["Sam", sam, "$60.00"], ["Casey", casey, "$30.00"], ["Jordan", jordan, "$0.00"],
        ] as const) {
            await openExpense(debtor, description);
            await viewShare(debtor, name);
            const totalBeforeReport = await alex.locator(".balance strong").innerText();
            await expect(share(debtor, name).getByRole("link", { name: "Go to payment" }))
                .toHaveAttribute("href", "https://pay.example.test/u/alex");
            await share(debtor, name).getByRole("button", { name: "Report $30.00 paid" }).click();
            await expect(share(debtor, name)).toContainText("Payment reported");
            await expect(debtor.locator(".balance")).toContainText(totalBeforeReport);
            await openExpense(alex, description);
            await viewShare(alex, name);
            await share(alex, name).getByRole("button", { name: "Confirm $30.00 received" }).click();
            await expect(alex.locator(".balance")).toContainText(remaining);
            await expect(share(alex, name)).toContainText("Settled");
            await expect(alex.locator(".detail .title")).toContainText(name === "Jordan" ? "Settled" : "Open");
            if (name === "Sam") {
                await overview(alex);
                await expect(memberSummary(alex, "Casey")).toContainText("Remaining: $30.00");
                await expect(memberSummary(alex, "Jordan")).toContainText("Remaining: $30.00");
            }
        }
    }
    finally {
        await Promise.all([alex, sam, casey, jordan].map(page => page.context().close()));
    }
});
test("preview matches saved allocations and observers see rejection activity", async ({ browser }) => {
    const [alex, sam, casey, jordan] = await Promise.all(["alex", "sam", "casey", "jordan"].map(name => signIn(browser, name)));
    try {
        const group = "Selected participants house";
        await setupGroup(alex, group, ["sam", "casey", "jordan"]);
        await Promise.all([accept(sam, group), accept(casey, group)]);
        await alex.getByRole("button", { name: "Refresh", exact: true }).click();
        await composer(alex);
        await expect(alex.getByRole("checkbox", { name: "Casey" })).toBeVisible();
        await expect(alex.getByRole("checkbox", { name: "Jordan" })).toHaveCount(0);
        await accept(jordan, group);
        await alex.getByRole("button", { name: "Refresh", exact: true }).click();
        await composer(alex);
        await expect(alex.getByRole("checkbox", { name: "Jordan" })).toBeVisible();
        const preview = alex.getByRole("region", { name: "Allocation preview" });
        const saved = alex.getByRole("region", { name: "Amount per person" });
        await fillExpense(alex, "Even remainder", "120.03");
        await alex.getByRole("button", { name: "Select all group members" }).click();
        await expect(preview.locator("li")).toHaveText(["Alex$30.03", "Sam$30.00", "Casey$30.00", "Jordan$30.00"]);
        await alex.getByRole("radio", { name: "Distribute as evenly as possible" }).check();
        const even = ["Alex$30.01", "Sam$30.01", "Casey$30.01", "Jordan$30.00"];
        await expect(preview.locator("li")).toHaveText(even);
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(saved.locator(".allocation-values")).toHaveText(even);
        await fillExpense(alex, "Three-person dinner", "90.02");
        await expect(alex.getByRole("button", { name: "Add expense", exact: true })).toBeDisabled();
        await alex.getByRole("button", { name: "Select all group members" }).click();
        await alex.getByRole("checkbox", { name: "Jordan" }).uncheck();
        const payerRemainder = ["Alex$30.02", "Sam$30.00", "Casey$30.00"];
        await expect(preview.locator("li")).toHaveText(payerRemainder);
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(saved.locator(".allocation-values")).toHaveText(payerRemainder);
        await openExpense(sam, "Three-person dinner");
        await viewShare(sam, "Sam");
        await share(sam, "Sam").getByRole("button", { name: "Report $30.00 paid" }).click();
        await openExpense(jordan, "Three-person dinner");
        await expect(jordan.getByText("You were not included in this split. You can still read this household record.")).toBeVisible();
        await viewShare(jordan, "Sam");
        await expect(share(jordan, "Sam")).toContainText("Payment reported");
        await expect(jordan.getByRole("button", { name: /Confirm|Reject report|Report .* paid/ })).toHaveCount(0);
        await expect(jordan.getByRole("link", { name: "Go to payment" })).toHaveCount(0);
        await openExpense(alex, "Three-person dinner");
        await viewShare(alex, "Sam");
        await share(alex, "Sam").getByRole("button", { name: "Reject report" }).click();
        await expect(alex.getByText("Visible to group members.")).toBeVisible();
        await alex.getByLabel("Rejection reason").fill("Wrong receipt");
        await alex.getByRole("button", { name: "Submit rejection" }).click();
    await expect(alex.getByRole("button",{name:"Submit rejection",exact:true})).toHaveCount(0);
        await expect(share(alex, "Sam")).toContainText("Wrong receipt");
        await openExpense(jordan, "Three-person dinner");
        await viewShare(jordan, "Sam");
        await expect(share(jordan, "Sam")).toContainText("Wrong receipt");
        await records(jordan);
        await expect(jordan.locator(".activity")).toContainText("Alex rejected report");
        await overview(alex);
        await fillExpense(alex, "One cent", "0.01");
        await alex.getByRole("checkbox", { name: "Sam" }).check();
        await expect(preview.locator("li")).toHaveText(["Alex$0.01", "Sam$0.00"]);
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(saved.locator(".allocation-values")).toHaveText(["Alex$0.01", "Sam$0.00"]);
        await expect(alex.getByRole("region", { name: "Expense settlement breakdown" })).toContainText("no payable shares");
        await expect(alex.locator(".detail .page-header")).toContainText("Settled");
    }
    finally {
        await Promise.all([alex, sam, casey, jordan].map(page => page.context().close()));
    }
});
test("retrying a committed group expense after a reload reuses its request key", async ({ browser }) => {
    const [alex, sam] = await Promise.all(["alex", "sam"].map(name => signIn(browser, name)));
    try {
        const group = "Retry house";
        const description = "Expense with a lost response";
        await setupGroup(alex, group, ["sam"]);
        await accept(sam, group);
        await alex.getByRole("button", { name: "Refresh", exact: true }).click();
        await composer(alex);
        const submitExpense = async () => {
            await fillExpense(alex, description, "12.34");
            await alex.getByRole("checkbox", { name: "Sam" }).check();
            await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        };
        const keys: (string | undefined)[] = [];
        await alex.route("**/api/groups/*/expenses", async (route) => {
            if (route.request().method() !== "POST")
                return route.continue();
            keys.push(route.request().headers()["idempotency-key"]);
            if (keys.length > 1)
                return route.continue();
            const response = await route.fetch();
            expect(response.status()).toBe(201);
            await route.abort("failed");
        });
        await submitExpense();
        await expect(alex.getByRole("alert")).toContainText("Unable to reach RoomSync");
        await alex.reload();
        await expect(alex.getByRole("heading", { name: "New expense", exact: true })).toBeVisible();
        const rows = alex.locator(".expense-item").filter({ hasText: description });
        expect((await (await alex.request.get(new URL(alex.url()).pathname.replace("/groups/", "/api/groups/") + "/expenses")).json()).filter((r: {
            description: string;
        }) => r.description === description)).toHaveLength(1);
        await submitExpense();
        await expect(alex.getByRole("heading", { name: description, exact: true })).toBeVisible();
        await expect(rows).toHaveCount(1);
        await viewShare(alex, "Sam");
        await records(alex);
        await expect(alex.locator(".activity")).toContainText("expense created");
        await overview(alex);
        expect(keys[0]).toBeTruthy();
        expect(keys[1]).toBe(keys[0]);
        await submitExpense();
        await expect(rows).toHaveCount(2);
        expect(keys[2]).not.toBe(keys[0]);
    }
    finally {
        await Promise.all([alex, sam].map(page => page.context().close()));
    }
});
test("Sam can fund either a four-member or a two-member expense", async ({ browser }) => {
    const [alex, sam, casey, jordan] = await Promise.all(["alex", "sam", "casey", "jordan"].map(name => signIn(browser, name)));
    try {
        const group = "Sam's expense group";
        await setupGroup(alex, group, ["sam", "casey", "jordan"]);
        await Promise.all([sam, casey, jordan].map(page => accept(page, group)));
        await sam.getByRole("button", { name: "Refresh", exact: true }).click();
        await composer(sam);
        await expect(sam.getByRole("checkbox", { name: "Jordan", exact: true })).toBeVisible();
        const payer = sam.getByRole("checkbox", { name: "Sam (payer)", exact: true });
        const alexOption = sam.getByRole("checkbox", { name: "Alex", exact: true });
        await expect(payer).toBeChecked();
        await expect(payer).toBeDisabled();
        await expect(alexOption).toBeEnabled();
        await expect(alexOption).not.toBeChecked();
        await expect(sam.getByText("At least 2 people, including the payer.", { exact: false })).toBeVisible();
        const preview = sam.getByRole("region", { name: "Allocation preview" });
        const allAmounts = ["Sam$25.26", "Alex$25.25", "Casey$25.25", "Jordan$25.25"];
        await fillExpense(sam, "Sam paid for four", "101.01");
        await sam.getByRole("button", { name: "Select all group members" }).click();
        await expect(sam.getByRole("radio", { name: "Payer covers remainder" })).toBeChecked();
        await expect(preview.locator("li")).toHaveText(allAmounts);
        await sam.getByRole("button", { name: "Add expense", exact: true }).click();
        await openExpense(alex, "Sam paid for four");
        await expect(alex.locator(".expense-facts")).toContainText("Expense total $101.01");
        await expect(alex.locator(".expense-facts")).toContainText("Paid by Sam");
        await expect(alex.getByRole("region", { name: "Amount per person" }).locator(".allocation-values")).toHaveText(allAmounts);
        await expect(alex.locator(".balance")).toHaveText("Total outstanding $75.75");
        for (const name of ["Alex", "Casey", "Jordan"]) {
            await expect(memberSummary(alex, name)).toContainText("Remaining: $25.25");
        }
        await expect(share(alex, "Sam")).toHaveCount(0);
        await fillExpense(sam, "Sam paid with Casey", "101.01");
        await sam.getByRole("checkbox", { name: "Casey", exact: true }).check();
        await expect(alexOption).not.toBeChecked();
        await expect(sam.getByRole("button", { name: "Add expense", exact: true })).toBeEnabled();
        const twoAmounts = ["Sam$50.51", "Casey$50.50"];
        await expect(preview.locator("li")).toHaveText(twoAmounts);
        await sam.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(sam.getByRole("heading", { name: "Sam paid with Casey", exact: true })).toBeVisible();
        for (const observer of [alex, jordan]) {
            await openExpense(observer, "Sam paid with Casey");
            await expect(observer.getByRole("region", { name: "Amount per person" }).locator(".allocation-values")).toHaveText(twoAmounts);
            await expect(observer.getByText("You were not included in this split. You can still read this household record.")).toBeVisible();
            await expect(observer.getByRole("button", { name: /Report .* paid|Confirm .* received|Reject report/ })).toHaveCount(0);
        }
    }
    finally {
        await Promise.all([alex, sam, casey, jordan].map(page => page.context().close()));
    }
});
test("foreground polls and returning to the page update other accounts without losing a draft", async ({ browser }) => {
    const [alex, sam] = await Promise.all(["alex", "sam"].map(n => signIn(browser, n, true)));
    try {
        await setupGroup(alex, "Cross-account updates", ["sam"]);
        await sam.clock.runFor(12000);
        await sam.getByRole("button", { name: "Accept invitation to Cross-account updates", exact: true }).click();
        await expect(sam.getByRole("heading", { name: "Cross-account updates", exact: true })).toBeVisible();
        await alex.clock.runFor(12000);
        await expect(alex.getByRole("heading", { name: "People", exact: true })).toBeVisible();
        await expect(alex.locator(".people-list")).toContainText("Sam");
        await composer(alex);
        await fillExpense(alex, "Selected expense", "60.00");
        await alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(alex.locator(".balance")).toContainText("$30.00");
        const selected = alex.url();
        await fillExpense(alex, "Newer expense", "60.00");
        await alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        await expect(alex.getByRole("heading", { name: "Newer expense", exact: true })).toBeVisible();
        await composer(alex);
        await fillExpense(alex, "Unsubmitted draft", "23.01");
        await alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
        await alex.getByRole("radio", { name: "Distribute as evenly as possible" }).check();
        await openExpense(sam, "Selected expense");
        await viewShare(sam, "Sam");
        await sam.getByRole("button", { name: "Report $30.00 paid", exact: true }).click();
        await expect(sam.getByRole("region", { name: "Sam's share", exact: true })).toContainText("Waiting for Alex to confirm receipt.");
        await alex.clock.runFor(12000);
        await expect(alex.getByLabel("Description", { exact: true })).toHaveValue("Unsubmitted draft");
        await expect(alex.getByLabel("Total (USD)", { exact: true })).toHaveValue("23.01");
        await expect(alex.getByRole("checkbox", { name: "Sam", exact: true })).toBeChecked();
        await expect(alex.getByRole("radio", { name: "Distribute as evenly as possible" })).toBeChecked();
        await alex.goto(selected);
        await viewShare(alex, "Sam");
        await expect(alex.getByRole("button", { name: "Confirm $30.00 received", exact: true })).toBeVisible();
        await sam.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
        await alex.getByRole("button", { name: "Confirm $30.00 received", exact: true }).click();
        await expect(alex.locator(".detail .title")).toContainText("Settled");
        await sam.clock.runFor(12000);
        await expect(sam.locator(".detail .title")).toContainText("Open");
        await sam.evaluate(() => { Reflect.deleteProperty(document, "visibilityState"); document.dispatchEvent(new Event("visibilitychange")); });
        await expect(sam.locator(".detail .title")).toContainText("Settled");
        await expect(sam).toHaveURL(new RegExp(new URL(selected).search.replace("?", "\\?") + "&share="));
        await composer(alex);
        await expect(alex.getByLabel("Description", { exact: true })).toHaveValue("Unsubmitted draft");
        await expect(alex.getByRole("radio", { name: "Distribute as evenly as possible" })).toBeChecked();
    }
    finally {
        await Promise.all([alex, sam].map(p => p.context().close()));
    }
});
test("group shortcuts open and focus dedicated mobile composer and ledger", async ({ browser }) => {
    const [alex, sam] = await Promise.all(["alex", "sam"].map(n => signIn(browser, n)));
    try {
        await setupGroup(alex, "Mobile shortcuts", ["sam"]);
        await accept(sam, "Mobile shortcuts");
        await alex.setViewportSize({ width: 390, height: 844 });
        await alex.goto(new URL(alex.url()).pathname);
        await expect(alex.getByRole("link", { name: "Add expense", exact: true })).toBeInViewport();
        await alex.getByRole("link", { name: "Add expense", exact: true }).click();
        await expect(alex.getByRole("heading", { name: "New expense", exact: true })).toBeFocused();
        await expect(alex).toHaveURL(/view=new$/);
        await alex.getByRole("link", { name: "Expenses", exact: true }).click();
        await expect(alex.getByRole("heading", { name: "Mobile shortcuts", exact: true })).toBeFocused();
        await expect(alex.getByRole("heading", { name: "Group expenses", exact: true })).toBeInViewport();
    }
    finally {
        await Promise.all([alex, sam].map(p => p.context().close()));
    }
});
test("group addresses support reload, back navigation and isolated group actions", async ({ browser }) => {
    const [alex, sam] = await Promise.all(["alex", "sam"].map(n => signIn(browser, n)));
    try {
        const addresses: string[] = [];
        for (const [name, bill] of [["sss", "Only sss expense"], ["ss", "Only ss expense"]]) {
            await setupGroup(alex, name, ["sam"]);
            await accept(sam, name);
            addresses.push(new URL(alex.url()).pathname);
            await fillExpense(alex, bill, "60.00");
            await alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
            await alex.getByRole("button", { name: "Add expense", exact: true }).click();
            await expect(alex.getByRole("heading", { name: bill, exact: true })).toBeVisible();
        }
        await alex.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Groups", exact: true }).click();
        await alex.locator(".group-card").filter({ has: alex.getByText("sss",{exact:true}) }).click();
        await expect(alex).toHaveURL(new URL(addresses[0], alex.url()).toString());
        await expect(alex.locator(".expense-list")).toContainText("Only sss expense");
        await expect(alex.locator(".expense-list")).not.toContainText("Only ss expense");
        await alex.locator(".expense-item").click();
        const exact = alex.url();
        await alex.reload();
        await expect(alex).toHaveURL(exact);
        await expect(alex.getByRole("heading", { name: "Only sss expense", exact: true })).toBeVisible();
        await alex.goBack();
        await expect(alex).toHaveURL(new URL(addresses[0], alex.url()).toString());
        await alex.goBack();
        await expect(alex.getByRole("heading", { name: "Groups", exact: true })).toBeVisible();
        await alex.locator(".group-card").filter({ has: alex.getByText("ss",{exact:true}) }).click();
        await expect(alex.locator(".expense-list")).toContainText("Only ss expense");
        await expect(alex.locator(".expense-list")).not.toContainText("Only sss expense");
        await people(alex);
        await alex.getByLabel("Invite username").fill("casey");
        const invited = alex.waitForResponse(r => r.url().endsWith(addresses[1] + "/invitations") && r.request().method() === "POST");
        await alex.getByRole("button", { name: "Send invitation", exact: true }).click();
        expect((await invited).status()).toBe(204);
        const casey = await signIn(browser, "casey");
        try {
            await expect(casey.getByRole("button", { name: "Accept invitation to ss", exact: true })).toBeVisible();
            await expect(casey.getByRole("button", { name: "Accept invitation to sss", exact: true })).toHaveCount(0);
        }
        finally {
            await casey.context().close();
        }
        await fillExpense(alex, "Second ss expense", "10.00");
        await alex.getByRole("checkbox", { name: "Sam", exact: true }).check();
        const saved = alex.waitForResponse(r => r.url().endsWith(addresses[1] + "/expenses") && r.request().method() === "POST");
        await alex.getByRole("button", { name: "Add expense", exact: true }).click();
        expect((await saved).status()).toBe(201);
        await sam.goto(addresses[0]);
        await expect(sam.locator(".expense-list")).not.toContainText("Second ss expense");
        await sam.goto(addresses[1]);
        await expect(sam.locator(".expense-list")).toContainText("Second ss expense");
    }
    finally {
        await Promise.all([alex, sam].map(p => p.context().close()));
    }
});
test("outsiders and pending invitees cannot read direct group pages", async ({ browser }) => {
    const [alex, sam, jordan] = await Promise.all(["alex", "sam", "jordan"].map(n => signIn(browser, n)));
    try {
        await setupGroup(alex, "Private direct group", ["sam"]);
        const groupUrl = new URL(alex.url()).pathname;
        for (const visitor of [sam, jordan]) {
            expect((await visitor.goto(groupUrl))?.status()).toBe(200);
            await expect(visitor.getByRole("alert")).toContainText("do not have access");
            await expect(visitor.getByRole("heading", { name: "Private direct group", exact: true })).toHaveCount(0);
            await expect(visitor.getByLabel("Description")).toHaveCount(0);
            await expect(visitor.locator(".activity")).toHaveCount(0);
            await visitor.reload();
            await expect(visitor.getByRole("alert")).toContainText("unavailable");
            await visitor.getByRole("link", { name: "Back to Home", exact: true }).click();
            await expect(visitor.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
        }
        await sam.getByRole("button", { name: "Accept invitation to Private direct group", exact: true }).click();
        await expect(sam).toHaveURL(new URL(groupUrl, sam.url()).toString());
        await expect(sam.getByRole("heading", { name: "Private direct group", exact: true })).toBeVisible();
        await jordan.getByRole("button", { name: "Jordan", exact: true }).click();
        await jordan.getByRole("button", { name: "Sign out", exact: true }).click();
        await jordan.goto(groupUrl);
        await expect(jordan.getByRole("heading", { name: "Sign in to RoomSync", exact: true })).toBeVisible();
        await jordan.getByLabel("Username").fill("sam");
        await jordan.getByLabel("Password").fill("demo-sam-test-123");
        await jordan.getByRole("button", { name: "Sign in", exact: true }).click();
        await expect(jordan).toHaveURL(new URL(groupUrl, jordan.url()).toString());
        await expect(jordan.getByRole("heading", { name: "Private direct group", exact: true })).toBeVisible();
    }
    finally {
        await Promise.all([alex, sam, jordan].map(p => p.context().close()));
    }
});
test("long group titles wrap with their controls on desktop and mobile", async ({ browser }) => {
    const alex = await signIn(browser, "alex");
    try {
        const name = "Roommates " + "VeryLongGroupName".repeat(8);
        await setupGroup(alex, name, []);
        await alex.goto(new URL(alex.url()).pathname);
        for (const width of [320, 390, 768, 1440]) {
            await alex.setViewportSize({ width, height: 844 });
            await alex.evaluate(() => scrollTo(0, 0));
            const title = alex.getByRole("heading", { name, exact: true });
            await expect(title).toBeVisible();
            const a = await title.boundingBox(), b = await alex.getByRole("link", { name: "Invite someone", exact: true }).first().boundingBox();
            expect(a).not.toBeNull();
            expect(b).not.toBeNull();
            expect(a!.x + a!.width <= b!.x || b!.y >= a!.y + a!.height).toBe(true);
            expect(await alex.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await alex.getByRole("link", { name: "People & settings", exact: true }).click();
            await expect(alex.getByRole("heading", { name: "People", exact: true })).toBeFocused();
            await alex.getByRole("link", { name: "Expenses", exact: true }).click();
            await expect(title).toBeFocused();
        }
    }
    finally {
        await alex.context().close();
    }
});
