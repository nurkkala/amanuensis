import { expect, type Page } from "@playwright/test";
import { tools, type CapabilityId } from "../src/lib/capabilities";

export async function browseTools(page: Page) {
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("button", { name: "Browse all tools", exact: true }).click();
}

export async function openTool(page: Page, id: CapabilityId) {
  if (await page.locator(".workshop").isVisible()) {
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.locator(".workshop")).toHaveCount(0);
  }
  await browseTools(page);
  await page.getByLabel("Search tools", { exact: true }).fill(tools[id].name);
  await page.locator('[data-tool="' + id + '"]').click();
}
