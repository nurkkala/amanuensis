import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

async function setup(request: APIRequestContext, markdown: string) {
  const { id } = await (await request.post("/api/docs", { data: { title: "Tests", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown } });
  return id;
}
async function tool(page: Page, id: string, query: string) {
  await page.goto("/?doc=" + id);
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  await field.fill(query);
  await expect(field).toHaveValue(query);
  await field.press("Enter");
  return page.locator(".production");
}
test("replay and compare claims without applying changes", async ({ request, page }) => {
  const id = await setup(
    request,
    "# Alpha {#fixed}\n\nA key cannot be null.\n\n# Next\n\nMissing identifiers are permitted.",
  );
  await request.post("/api/docs/" + id + "/history", {
    data: { kind: "named", name: "Earlier draft", markdown: "# Original {#fixed}\n\nAll keys are different." },
  });
  const ui = await tool(page, id, "replay history");
  await ui.getByRole("button", { name: "Earlier", exact: true }).click();
  await expect(ui.locator("article")).toContainText("All keys are different.");
  await ui.getByText("Later", { exact: true }).click();
  await expect(ui.locator("article")).toContainText("A key cannot be null.");
  const pair = {
    first: 0,
    second: 1,
    left: "A key cannot be null.",
    right: "Missing identifiers are permitted.",
    reason: "Check the meaning of identifier.",
  };
  await page.route("**/api/compose", (r) =>
    r.fulfill({ json: { pairs: [pair, { ...pair, right: "Invented quote." }] } }),
  );
  await tool(page, id, "contradictions");
  await ui.getByText("Compare meanings").click();
  await expect(ui).toContainText(pair.reason);
  await expect(ui).toContainText("1 unverified");
  await expect(ui).not.toContainText("Invented quote");
});
test("experiment changes resolved lines immediately and keeps the original template", async ({ page, request }) => {
  const id = await setup(
    request,
    "---\nvariables:\n  tasks: 2\n  total: tasks * 6\n---\n\n# Task\n\nTry {{tasks}}.\n\n# Answers\n\nResult = {{total}}",
  );
  const ui = await tool(page, id, "live calculations");
  await ui.locator(".prod-bars button").nth(3).click();
  await expect(ui.locator("article").filter({ hasText: "Live manuscript" })).toContainText("Result = 24");
  await expect(ui).toContainText("total = 24");
  await ui.getByText("Reset sweep").click();
  await expect(ui).toContainText("Result = 12");
});
test("the author can cross-examine reviewers and save a decision without an extra model call", async ({
  page,
  request,
}) => {
  const id = await setup(request, "# Alpha\n\nFocus here.\n\n# Next\n\nExclude this.");
  const calls: string[] = [];
  await page.route("**/api/compose", (r) => {
    calls.push(r.request().postDataJSON().source);
    return r.fulfill({ json: { markdown: "Opinion " + calls.length } });
  });
  const ui = await tool(page, id, "editorial roundtable");
  await ui.getByLabel("Roundtable reading").selectOption("0");
  await ui.getByText("Convene reviewers").click();
  await ui.getByText(/Hear both sides/).click();
  await expect(ui).toContainText("Opinion 7");
  await ui.getByLabel("Author decision").fill("Keep the example.");
  await ui.getByText("Save decision locally").click();
  await expect(ui).toContainText("Keep the example.");
  expect(calls).toHaveLength(7);
  expect(calls.join("")).not.toContain("Exclude this.");
  expect(calls.at(-1)).toContain("Opinion 6");
});

test("a changed cell leads to two selected corrections and an untouched conclusion", async ({ page, request }) => {
  const original =
    "# Results\n\n| Task | Time |\n| --- | --- |\n| Dispatch | 10 ms |\n\nWe measured 10 ms.\n\nTherefore prefer a single core.\n\nIt takes 10 ms.";
  const id = await setup(request, original);
  const path = "/api/workshop/" + id;
  const state = await (await request.post(path, { data: { op: "inspect" } })).json();
  expect(
    (
      await request.post(path, { data: { op: "checkpoint", version: state.courseVersion, base: state.checkpointRev } })
    ).ok(),
  ).toBeTruthy();
  await request.put("/api/docs/" + id, { data: { markdown: original.replace("10 ms", "300 ms") } });
  await tool(page, id, "evidence propagation");
  const panel = page.locator(".course-view");
  await expect(panel).toContainText("Conclusion following");
  await panel.getByLabel("Include match 1").check();
  await panel.getByLabel("Include match 2").check();
  await panel.getByText("Preview selected corrections", { exact: false }).click();
  await expect(page.locator(".ProseMirror").first()).toContainText("We measured 10 ms.");
  await panel.getByRole("button", { name: "Apply correction", exact: true }).click();
  const doc = page.locator(".ProseMirror").first();
  await expect(doc).toContainText("We measured 300 ms.");
  await expect(doc).toContainText("It takes 300 ms.");
  await expect(doc).toContainText("Therefore prefer a single core.");
});
