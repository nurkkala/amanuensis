import { expect, test } from "@playwright/test";

test("a coordinated request waits for approval and accepts feedback on a plan", async ({ page, request }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Plans", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown: "# Keys\n\nKeys are unique.\n\n# More\n\nExamples." } });
  const calls: unknown[] = [];
  await page.route("**/api/compose", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        summary: "Plan " + calls.length,
        edits: [{ index: 0, reason: "Clarify", replacement: "# Keys\n\nRevised." }],
      },
    });
  });
  await page.goto("/?doc=" + id);
  const input = page.getByLabel("Ask Amanuensis", { exact: true });
  const ask = "Move the key example to section 2 and update affected exercises.";
  await input.fill(ask);
  await input.press("Enter");
  await expect(page.getByLabel("Revision request")).toHaveValue(ask);
  expect(calls).toHaveLength(0);
  await page.getByRole("button", { name: "Generate plan" }).click();
  await page.getByText("Refine this plan").click();
  await page.getByLabel("Plan follow-up").fill("Keep my examples.");
  await page.getByText("Request another preview").click();
  await expect(page.locator(".production")).toContainText("Plan 2");
  expect(JSON.stringify(calls[1])).toContain("previousPlan");
  await expect(page.locator(".ProseMirror").first()).toContainText("Keys are unique.");
});
