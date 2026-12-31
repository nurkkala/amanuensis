import { expect, test } from "@playwright/test";
import { exactTime } from "../src/lib/when";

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

test("returning to a document remembers the last passage locally", async ({ request, page }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Return", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Intro\n\nAn introduction.\n\n# Second\n\nA longer explanation." },
  });
  await page.goto("/?doc=" + id);
  const doc = page.locator(".ProseMirror").first();
  await doc.getByText("A longer explanation.").click();
  await expect(page.locator(".companion h2").first()).toContainText("Second");
  await page.reload();
  await doc.getByText("An introduction.").click();
  const visit = page.locator(".desk-thought small");
  await expect(visit).toHaveText("Last visit · just now");
  const time = visit.locator("time");
  const { locale, timeZone } = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions());
  const exact = exactTime(Date.parse((await time.getAttribute("datetime"))!), locale, timeZone);
  await time.hover();
  await expect(page.getByRole("tooltip")).toHaveText(exact);
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toBeHidden();
  await time.focus();
  await expect(page.getByRole("tooltip")).toHaveText(exact);
  await page.getByRole("button", { name: /Return to passage/ }).click();
  await expect(page.locator(".companion h2").first()).toContainText("Second");
});

test("Revise paragraph explains missing local access and keeps the draft until an explicit send", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Local writer", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown: "# Keys\n\nA longer explanation." } });
  await page.route("**/api/settings", async (route) => {
    const settings = await (await route.fetch()).json();
    settings.roles.writer = "local";
    await route.fulfill({ json: settings });
  });
  const calls: string[] = [];
  await page.route("**/api/transform", (route) => {
    calls.push(route.request().postDataJSON().selection);
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"Shorter."}\n\ndata: {"type":"done"}\n\n',
    });
  });
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror").first().getByText("A longer explanation.").click();
  await page.getByRole("button", { name: "Revise paragraph" }).click();
  const notice = page.locator(".desk-permission");
  await expect(notice).toContainText("Nothing sent.");
  await expect(notice).toContainText("controlled");
  const input = page.getByLabel("Ask Amanuensis", { exact: true });
  const draft = await input.inputValue();
  await input.fill("Where do I introduce primary keys?");
  await expect(notice).toHaveCount(0);
  await input.fill(draft);
  await input.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Model access" });
  await expect(dialog).toBeVisible();
  await dialog.getByText("Done", { exact: true }).click();
  await notice.getByRole("button").click();
  await dialog.getByText(/I control this model/).click();
  await dialog.getByText("Done", { exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(input).toHaveValue(draft);
  await expect(page.getByLabel("Passage to include")).toHaveValue("Paragraph");
  expect(calls).toEqual([]);
  await input.press("Enter");
  await expect(page.locator(".desk-revision")).toContainText("Shorter.");
  expect(calls).toEqual(["A longer explanation."]);
});
