import { test, expect } from "@playwright/test";

const event = (text: string) => ({
  contentType: "text/event-stream",
  body: "data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n',
});

test("a review becomes individual suggestions with bounded previews and saved progress", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Review example", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: {
      markdown:
        "# Opening\n\nThe fox jumps.\n\nThe frog leaps.\n\n## Context\n\nDo not touch this.\n\n# Closing\n\nThe end.",
    },
  });
  const calls: { selection: string; instruction: string }[] = [];
  let chats = 0;
  await page.route("**/api/chat", (r) => {
    chats++;
    return r.fulfill(
      event("1. **Opening** — Give the fox a color.\n2. **Closing** — Add a question.\n\nWhich one first?"),
    );
  });
  await page.route("**/api/transform", (r) => {
    const data = r.request().postDataJSON();
    calls.push(data);
    return r.fulfill(event(data.selection.replace("The fox", "The red fox")));
  });
  await page.goto("/?doc=" + id);
  const field = page.locator("#workspace-ask");
  const main = page.locator(".ProseMirror").first();
  const panel = page.locator(".review-steps");
  await field.fill("Review my entire document.");
  await expect(page.getByLabel("Passage to include")).toHaveValue("Document");
  await field.press("Enter");
  const work = page.getByRole("button", { name: "Work through suggestions" });
  await expect(work).toBeVisible();
  await expect(page.getByText("Preview a revision", { exact: true })).toHaveCount(0);
  await field.fill("Apply that suggestion.");
  await expect(page.getByRole("button", { name: "Send request" })).toBeDisabled();
  await work.click();
  await expect(panel).toContainText("0 of 2 done");
  const preview = panel.getByText("Preview revision");
  await expect(preview).toBeDisabled();
  await panel.getByText(/Go to “Opening”/).click();
  await expect(panel.locator(".review-target")).toContainText("The frog leaps.");
  await expect(panel.locator(".review-target")).not.toContainText("Do not touch this.");
  expect(calls).toHaveLength(0);
  await panel.getByLabel("What should change?").fill("Make the fox red.");
  await preview.click();
  await expect(page.getByText("Apply revision", { exact: true })).toBeEnabled();
  await expect(field).toHaveValue("");
  expect(calls[0].selection.trim()).toBe("The fox jumps.\n\nThe frog leaps.");
  expect(calls[0].instruction).toContain("Make the fox red.");
  expect(calls[0].instruction).not.toContain("Closing");
  await page.getByText("Discard", { exact: true }).click();
  await expect(panel).toContainText("0 of 2 done");
  await expect(main).toContainText("The fox jumps.");
  await main.getByText("The fox jumps.").click();
  await expect(panel.locator(".review-target")).toContainText("Current paragraph");
  await preview.click();
  await page.getByText("Apply revision", { exact: true }).click();
  expect(calls[1].selection.trim()).toBe("The fox jumps.");
  await expect(main).toContainText("The red fox jumps.");
  await expect(main).toContainText("The frog leaps.");
  await expect(main).toContainText("Do not touch this.");
  await expect(panel).toContainText("1 of 2 done");
  await expect(panel.getByLabel("What should change?")).toHaveValue(/Closing/);
  await panel.getByText("Plan changes across sections…").click();
  await expect(page.getByLabel("Revision request")).toHaveValue(/Closing/);
  await page.keyboard.press("Escape");
  await panel.getByText("Mark done").click();
  await expect(panel).toContainText("All suggestions reviewed");
  await expect
    .poll(async () => JSON.stringify(await (await request.get("/api/docs/" + id + "/state")).json()))
    .toContain('"reviewDone":[0,1]');
  await page.reload();
  await page.getByTitle("Conversation history").click();
  await page.locator(".desk-log summary").first().click();
  await page.getByText("Continue conversation").click();
  await work.click();
  await expect(panel).toContainText("All suggestions reviewed");
  await panel.getByText("Reopen").click();
  await expect(panel).toContainText("1 of 2 done");
  expect(chats).toBe(1);
  expect(calls).toHaveLength(2);
});

test("ordinary paragraph review actions have separate hit areas and keep the passage scope", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Paragraph review", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Example\n\nOnly this paragraph.\n\nA different paragraph." },
  });
  await page.route("**/api/chat", (r) => r.fulfill(event("Simplify the wording.")));
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror").first().getByText("Only this paragraph.").click();
  const field = page.locator("#workspace-ask");
  await field.fill("How can this paragraph improve?");
  await field.press("Enter");
  const preview = page.getByRole("button", { name: "Preview a revision" });
  await expect(preview).toBeVisible();
  const left = (await preview.boundingBox())!;
  const right = (await page.getByRole("button", { name: "New conversation" }).boundingBox())!;
  expect(Math.max(right.x - left.x - left.width, right.y - left.y - left.height)).toBeGreaterThan(8);
  await preview.click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Previous passage");
  await expect(page.locator(".scope-title")).toContainText("Paragraph");
});
