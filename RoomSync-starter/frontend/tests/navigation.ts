import { expect, type Page } from "@playwright/test";

export async function overview(page: Page) {
  const link = page.getByRole("link", { name: "Back to expense overview", exact: true });
  if (await link.count()) await link.click();
  await expect(page.getByRole("region", { name: "Member share summaries", exact: true })).toBeVisible();
}
export async function viewShare(page: Page, name: string, resolution = false) {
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
  if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
}
