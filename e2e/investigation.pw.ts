import { test, expect } from "@playwright/test";

test("check lab preparation locally, inspect optional reads, then preview, insert and undo a warm-up", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  const called: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) called.push(r.url());
  });
  await page.goto("/?doc=" + id);
  const title = "Test the curator";
  await page.getByLabel("Find a passage").fill(title);
  await page.locator(".contents nav button").filter({ hasText: title }).first().click();
  await page.locator('[data-starter="readiness"]').click();
  const desk = page.locator(".investigation");
  await expect(desk).toContainText("exercise on “associative table”");
  await desk.getByText("Supporting passages").click();
  await expect(desk).toContainText("Inferred from From a line to a table");
  await desk.getByText("Supporting passages").click();
  await desk.getByText(/Show connections/).click();
  await expect(desk.locator(".react-flow__edge-path").first()).toHaveAttribute("d", /^M/);
  await desk.getByText(/Show connections/).click();
  await desk.getByText("Ask a model about these findings").click();
  expect(called).toEqual([]);
  const packet = page.waitForRequest("**/api/investigate");
  await desk.getByText("Ask about findings", { exact: true }).click();
  expect(Object.keys((await packet).postDataJSON()).sort()).toEqual(["facts", "focus", "question"]);
  await expect(desk).toContainText("findPrerequisites → findEarlierPractice", { timeout: 12000 });
  await desk.getByText("Behind the scenes", { exact: true }).click();
  await expect(page.locator(".bs-list")).toContainText("findPrerequisites");
  await page.getByText("‹ Back", { exact: true }).click();
  const editor = page.locator(".ProseMirror").first();
  await page.route("**/api/transform", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({
          type: "text",
          text: "### Place a print {.exercise}\n\nRequires: Associative table\n\nDraw two placements.",
        }) +
        '\n\ndata: {"type":"done"}\n\n',
    }),
  );
  await desk.getByText("Preview an exercise before this task").click();
  await expect(page.locator(".desk-revision")).toContainText("Place a print");
  await expect(editor).not.toContainText("Place a print");
  await page.getByText("Insert draft", { exact: true }).click();
  await expect(editor).toContainText("Place a print");
  await expect(desk).toContainText("1 cleared");
  const body = await editor.innerText();
  expect(body.indexOf("Place a print")).toBeLessThan(body.indexOf(title));
  await page.keyboard.press("ControlOrMeta+z");
  await expect(desk).toContainText("exercise on “associative table”");
});
test("typed local questions about writing, alignment and impact keep the author in the manuscript", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const ask = page.locator("#workspace-ask");
  await page.getByLabel("Find a passage").fill("Two artists, one name");
  await page.locator(".contents nav button").filter({ hasText: "Two artists, one name" }).first().click();
  await expect(page.locator(".companion h2")).toContainText("Two artists, one name");
  for (const [question, expected] of [
    ["Are these learning outcomes covered?", "all four confirmed links"],
    ["What depends on this lesson?", "other sections"],
    ["How can I make this lesson easier to read?", "30 words"],
  ]) {
    await ask.fill(question);
    await expect(page.locator(".desk-input")).toContainText("Open locally");
    await ask.press("Enter");
    await expect(page.locator(".investigation")).toContainText(expected);
  }
});

test("a readability check follows a manual change and keeps a proposed edit on the checked paragraph", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Readability trial", mode: "technical" } })
  ).json();
  const original = "The museum keeps " + "one very large object and ".repeat(6) + "a shelf.";
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Gallery\n\n" + original + "\n\nKeep this sentence." },
  });
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  await main.getByText("The museum keeps", { exact: false }).click();
  const ask = page.locator("#workspace-ask");
  await ask.fill("Is this easy to read?");
  await ask.press("Enter");
  const desk = page.locator(".investigation");
  await expect(desk).toContainText("Paragraph · Gallery");
  await expect(desk).toContainText("1 of 1");
  await main.getByText("Keep this sentence.").click();
  await page.route("**/api/transform", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"The museum keeps six large objects and a shelf."}\n\ndata: {"type":"done"}\n\n',
    }),
  );
  const sent = page.waitForRequest("**/api/transform");
  await desk.getByText("Preview a clearer version").click();
  expect((await sent).postDataJSON().selection.trim()).toBe(original);
  await page.locator(".desk-revision").getByRole("button", { name: "Apply", exact: true }).click();
  await expect(main).toContainText("Keep this sentence.");
  await expect(desk).toContainText("1 cleared");
  await main.getByText("The museum keeps six", { exact: false }).click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" " + original);
  // The comparison is with the opening snapshot. Restoring the original
  // issue should bring it back without counting it as a new issue.
  await expect(desk).toContainText("0 cleared · 0 new · 1 remaining");
  await page.keyboard.insertText(" " + original.replace("The museum", "The gallery"));
  await expect(desk).toContainText("0 cleared · 1 new · 2 remaining");
});

test("a local check stays available before model trust and refuses to send its facts", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.route("**/api/settings", async (route) => {
    const settings = await (await route.fetch()).json();
    settings.roles.writer = "local";
    await route.fulfill({ json: settings });
  });
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) calls.push(r.url());
  });
  await page.goto("/?doc=" + id);
  const ask = page.locator("#workspace-ask");
  await ask.fill("Are my students ready for this lab?");
  await ask.press("Enter");
  const desk = page.locator(".investigation");
  await desk.getByLabel("Task to check").selectOption({ label: "Test the curator's proposals" });
  await expect(desk).toContainText("associative table");
  await desk.getByText("Ask a model about these findings").click();
  await expect(desk).toContainText("Nothing sent");
  await desk.getByText("Review model access").click();
  await expect(page.getByRole("dialog", { name: "Model access" })).toBeVisible();
  expect(calls).toEqual([]);
});
