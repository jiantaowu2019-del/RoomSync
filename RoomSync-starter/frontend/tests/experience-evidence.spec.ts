import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { showcaseFixture } from "./showcase-fixture";

test.setTimeout(120000);
test("matched synthetic product screenshots", async ({ browser }) => {
  test.skip(!process.env.ROOMSYNC_EVIDENCE_PHASE, "Evidence capture is explicitly requested, not a daily screenshot assertion.");
  const phase = process.env.ROOMSYNC_EVIDENCE_PHASE!;
  if (!["before","after"].includes(phase)) throw new Error("Unknown evidence phase.");
  const fixture = await showcaseFixture(browser);
  const directory = fileURLToPath(new URL(`../../docs/evidence/product-experience/${phase}/`, import.meta.url));
  await mkdir(directory, { recursive: true });
  const routes = [
    ["home", fixture.sam, "/"],
    ["group", fixture.sam, `/groups/${fixture.groupId}`],
    ["expense", fixture.sam, `/groups/${fixture.groupId}?expense=${fixture.expenseId}`],
    ["share", fixture.sam, `/groups/${fixture.groupId}?expense=${fixture.expenseId}&share=${fixture.jordanShareId}`],
    ["resolution", fixture.casey, `/groups/${fixture.groupId}?expense=${fixture.expenseId}&share=${fixture.shareId}&view=resolution&proposal=${fixture.proposalId}&action=consent`],
    ["inbox", fixture.casey, "/notifications"],
    ["empty", fixture.sam, `/groups/${fixture.emptyGroupId}`],
    ["closed", fixture.sam, `/groups/${fixture.groupId}?expense=${fixture.closedId}&share=${fixture.closedShareId}&view=resolution`],
  ] as const;
  try {
    for (const [viewport, width, height] of [["desktop", 1440, 1000], ["mobile", 390, 844]] as const) {
      for (const [name, page, address] of routes) {
        await page.setViewportSize({ width, height });
        await page.goto(address);
        if(phase==="after") await expect(page.getByRole("navigation", { name: "Main navigation", exact: true })).toBeVisible();
        else await expect(page.getByRole("button",{name:"Sign out",exact:true}).or(page.getByRole("heading",{name:"Private notifications",exact:true}))).toBeVisible();
        if (name === "inbox") await expect(page.getByRole("heading", { name: /Pending actions|To do/ })).toBeVisible();
        await expect(page.getByRole("button", { name: "Refresh", exact: true }).or(page.getByRole("button", { name: "Refresh notifications", exact: true }))).toBeEnabled();
        if(phase==="after") {
          if(name==="home"||name==="inbox") await expect(page.locator(".task-row").filter({hasText:"Weekly groceries"}).first()).toBeVisible();
          else if(name==="group") await expect(page.locator(".expense-item")).toHaveCount(2);
          else if(name!=="empty") await expect(page.locator(".detail")).toBeVisible();
        }
        await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0);});
        await page.screenshot({ path: `${directory}/${name}-${viewport}.png`, fullPage: true, animations: "disabled" });
      }
    }
    expect((await fixture.read()).outstanding_minor).toBe(5400);
  } finally { await Promise.all(fixture.pages.map(p => p.context().close())); }
});
