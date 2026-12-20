import { expect, test, type Page } from "@playwright/test";
import { showcaseFixture } from "./showcase-fixture";
test.setTimeout(120000);
const luminance = (hex: string) => {
    const rgb = hex.match(/[0-9a-f]{2}/gi)!.map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
};
const contrast = (a: string, b: string) => { const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (light + 0.05) / (dark + 0.05); };
test("redesigned routes reflow at 320, 390, 768 and 1440; actual semantic tokens have AA text contrast", async ({ browser }) => {
    const f = await showcaseFixture(browser);
    try {
        const longName = "Roommates " + "AQuiteLongUnbrokenHouseholdName".repeat(4);
        // Long synthetic values are created through the same authorized APIs; never alter the fixture's financial records.
        const created = await f.sam.request.post("/api/groups", { data: { name: longName }, headers: { Origin: new URL(f.sam.url()).origin, "Idempotency-Key": crypto.randomUUID() } });
        expect(created.status()).toBe(201);
        const longGroup = (await created.json()).id;
        const routes = ["/", "/groups", "/notifications", "/notifications?stream=updates", "/history", `/groups/${longGroup}`, `/groups/${f.groupId}`, `/groups/${f.groupId}?view=people`, `/groups/${f.groupId}?view=new`, `/groups/${f.groupId}?expense=${f.expenseId}`, `/groups/${f.groupId}?expense=${f.expenseId}&share=${f.jordanShareId}`, `/groups/${f.groupId}?expense=${f.expenseId}&share=${f.shareId}&view=resolution`];
        for (const width of [320, 390, 768, 1440]) {
            await f.sam.setViewportSize({ width, height: 844 });
            for (const route of routes) {
                await f.sam.goto(route);
                await expect(f.sam.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
                await expect(f.sam.getByRole("button", { name: /^Refresh/ })).toBeEnabled();
                await expect.poll(() => f.sam.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
                if (route === `/groups/${f.groupId}`) {
                    await expect(f.sam.getByRole("link", { name: "Add expense", exact: true })).toBeInViewport();
                    await expect(f.sam.getByRole("heading", { name: "Group expenses", exact: true })).toBeInViewport();
                    await expect(f.sam.getByLabel("Invite username")).toHaveCount(0);
                }
            }
        }
        const tokens = await f.sam.evaluate(() => {
            const css = getComputedStyle(document.documentElement);
            return Object.fromEntries(["ink", "canvas", "forest", "muted", "success", "success-bg", "warning", "warning-bg", "info", "info-bg", "danger", "danger-bg", "focus"].map(k => [k, css.getPropertyValue("--" + k).trim()]));
        });
        for (const [fg, bg] of [["ink", "canvas"], ["muted", "canvas"], ["success", "success-bg"], ["warning", "warning-bg"], ["info", "info-bg"], ["danger", "danger-bg"]])
            expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.forest, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tokens.focus, "#FFFFFF")).toBeGreaterThanOrEqual(3);
        await f.casey.goto("/notifications");
        await f.casey.getByText("Reminder preferences", {exact:true}).click();
        const preference=f.casey.getByLabel("Enable private collection reminders");
        await preference.uncheck();await f.casey.getByRole("button", {name:"Save reminder preference",exact:true}).click();
        await expect(f.casey.getByText("Private collection reminders are disabled.",{exact:false})).toBeVisible();
        await expect(preference).not.toBeChecked();
        await preference.check();await f.casey.getByRole("button", {name:"Save reminder preference",exact:true}).click();
        await expect(f.casey.getByText("Private collection reminders are enabled.",{exact:false})).toBeVisible();
        await expect(preference).toBeChecked();
        await f.casey.goto(`/groups/${f.groupId}?expense=${f.expenseId}&share=${f.shareId}&view=resolution&proposal=${f.proposalId}&action=consent`);
        await expect(f.casey.locator(`#action-consent-${f.proposalId}`)).toBeFocused();
        await f.casey.reload();
        await expect(f.casey.locator(`#action-consent-${f.proposalId}`)).toBeFocused();
        await f.casey.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: /^Inbox/ }).click();
        const task = f.casey.locator(".task-row").filter({ hasText: "Review your proposed increase" }).filter({ hasText: "Weekly groceries" });
        await task.click();
        await expect(f.casey.locator(`#action-consent-${f.proposalId}`)).toBeFocused();
        await f.casey.goBack();
        await expect(task).toBeFocused();
    }
    finally {
        await Promise.all(f.pages.map(p => p.context().close()));
    }
});
test("keyboard-only group creation, form error and modal cancellation retain meaningful focus", async ({ browser }) => {
    const page = await browser.newPage();
    try {
        await page.goto("/");
        await page.getByLabel("Username").focus();
        await page.keyboard.type("jordan");
        await page.keyboard.press("Tab");
        await page.keyboard.type("incorrect-test-password");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("alert")).toBeVisible();
        await page.getByLabel("Password").focus();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type("demo-jordan-test-123");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("heading", { name: /^Welcome back,/ })).toBeVisible();
        await page.goto("/groups?view=new");
        const input = page.getByLabel("Group name");
        await input.focus();
        await page.keyboard.type("Keyboard household " + crypto.randomUUID().slice(0, 8));
        await page.keyboard.press("Tab");
        await expect(page.getByRole("button", { name: "Create group", exact: true })).toBeFocused();
        expect(await page.getByRole("button", { name: "Create group", exact: true }).evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("heading", { name: /^Keyboard household/ })).toBeFocused();
        await page.getByRole("link", { name: "People & settings", exact: true }).focus();
        await page.keyboard.press("Enter");
        await page.getByText("Leave this group", { exact: true }).focus();
        await page.keyboard.press("Enter");
        const exit = page.getByRole("button", { name: "Exit group", exact: true });
        await exit.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("dialog")).toBeVisible();
        await expect(page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(exit).toBeFocused();
        await expect(page.getByRole("link", { name: "History", exact: true })).toBeVisible();
    }
    finally {
        await page.context().close();
    }
});
