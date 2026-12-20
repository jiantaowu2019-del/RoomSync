import { expect, type Page } from "@playwright/test";

export async function overview(page: Page) {
  const link = page.getByRole("link", { name: "Back to expense overview", exact: true });
  if(new URL(page.url()).searchParams.has("share")) { await expect(link).toBeVisible();await link.click(); }
  await expect(page.getByRole("region", { name: "Member share summaries", exact: true })).toBeVisible();
}
export async function viewShare(page: Page, name: string, resolution = false) {
  await expect(page.locator(".detail")).toBeVisible();
  const own = page.getByRole("region", { name: `${name}'s share`, exact: true });
  if (!await own.count()) {
    await overview(page);
    await page.getByRole("link", { name: `View ${name}'s share`, exact: true }).or(page.getByRole("link", { name: `You (${name})'s share`, exact: true })).click();
  }
  const current = new URL(page.url()).searchParams.get("view") === "resolution";
  if (current !== resolution) await page.getByRole("link", { name: resolution ? "Resolution workspace" : "Payments and share details", exact: true }).click();
  await expect(own).toBeVisible();
}
export function memberSummary(page: Page, name: string) {
  return page.getByRole("region", { name: "Member share summaries", exact: true }).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
}
export async function supportingDiscussion(page: Page) {
  for (const details of await page.locator(".discussion-records").all()) {
    if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
  }
}

export async function showPayments(page: Page) {
  const details = page.locator(".payment-schedule");
  if(new URL(page.url()).searchParams.get("view")!=="resolution")return;
  await expect(details).toBeVisible();
  if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
}

export async function composer(page: Page) {
  const group = /^\/groups\/[1-9][0-9]*/.exec(new URL(page.url()).pathname)?.[0];
  if (!group) throw new Error("The composer requires group context.");
  await page.goto(group+"?view=new");
  await expect(page.getByLabel("Description",{exact:true})).toBeVisible();
}
export async function people(page: Page) {
  const group = /^\/groups\/[1-9][0-9]*/.exec(new URL(page.url()).pathname)?.[0];
  if (!group) throw new Error("People requires group context.");
  await page.goto(group+"?view=people");
  await expect(page.getByRole("heading",{name:"People",exact:true})).toBeVisible();
}
export async function records(page: Page) {
  const details=page.locator(".record-actions");
  if(await details.getAttribute("open")===null) await details.locator(":scope > summary").click();
}
