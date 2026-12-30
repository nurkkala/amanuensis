import axe from "axe-core";
import { expect, type Page } from "@playwright/test";

export async function audit(page: Page, scope: string) {
  await page.evaluate(axe.source);
  const issues = await page.evaluate(async (selector) => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(selector, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return violations.map((v) => ({ rule: v.id, items: v.nodes.map((n) => n.target) }));
  }, scope);
  expect(issues).toEqual([]);
}
