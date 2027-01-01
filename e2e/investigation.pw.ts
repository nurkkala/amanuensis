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
  await page.getByRole("button", { name: "Contents", exact: true }).click();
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
  await page.getByRole("button", { name: "Contents", exact: true }).click();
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

test("a collapsed check flags missing access and sends only after confirmation and an explicit ask", async ({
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
  const notice = desk.locator(".desk-permission");
  const review = desk.getByRole("button", { name: "Review model access" });
  const question = desk.getByLabel("Question about findings");
  const send = desk.getByRole("button", { name: "Ask about findings" });
  await expect(question).toBeHidden();
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Local model access required");
  await expect(notice).toContainText("controlled");
  await expect(notice).toContainText("Nothing sent");
  await expect(send).toHaveCount(0);
  await review.click();
  const dialog = page.getByRole("dialog", { name: "Model access" });
  await dialog.getByText("Done", { exact: true }).click();
  await expect(question).toHaveValue("Are my students ready for this lab?");
  await expect(review).toBeVisible();
  await expect(send).toHaveCount(0);
  const behind = desk.getByRole("button", { name: "Behind the scenes" });
  const verifyGap = async () => {
    const first = (await desk.locator(".desk-reader-controls .btn").boundingBox())!;
    const second = (await behind.boundingBox())!;
    expect(second.x >= first.x + first.width + 10 || second.y >= first.y + first.height + 8).toBe(true);
  };
  await verifyGap();
  const draft = "Where should students practice first?";
  await question.fill(draft);
  await desk.getByText("Review available material").click();
  await desk.getByLabel("Learning outcome coverage").uncheck();
  await desk.getByText("Review available material").click();
  await desk.getByLabel("Maximum reads per question").selectOption("2");
  await review.click();
  await dialog.getByText(/I control this model/).click();
  await dialog.getByText("Done", { exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(question).toHaveValue(draft);
  await expect(send).toBeEnabled();
  await verifyGap();
  expect(calls).toEqual([]);
  const posted = page.waitForRequest("**/api/investigate");
  await send.click();
  const packet = (await posted).postDataJSON();
  expect(packet).toMatchObject({ question: draft, limit: 2 });
  expect(packet.facts).not.toContainEqual(expect.objectContaining({ tool: "checkOutcomeCoverage" }));
  await expect(desk.locator(".desk-reader")).toContainText("Reads · findPrerequisites");
  expect(calls).toHaveLength(1);
});

test("local follow-ups stay on the lab, model follow-ups share only the reviewed exchange", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) calls.push(r.url());
  });
  await page.goto("/?doc=" + id);
  const ask = page.locator("#workspace-ask");
  await ask.fill("Have they practiced what this lab requires?");
  await ask.press("Enter");
  const desk = page.locator(".investigation");
  await desk.getByLabel("Task to check").selectOption({ label: "Test the curator's proposals" });
  await page.locator(".ProseMirror h1").first().click();
  await page.keyboard.press("ControlOrMeta+k");
  for (const [q, expected] of [
    ["Where did they practice that?", "associative table"],
    ["What about concept load?", "relevant terms"],
    ["What changed?", "match the opening check"],
  ]) {
    await ask.fill(q);
    await expect(page.locator(".desk-input")).toContainText("Follow up locally");
    await ask.press("Enter");
    await expect(desk.locator(".desk-recheck")).toContainText(expected);
  }
  expect(calls).toEqual([]);
  await desk.getByText("Ask a model about these findings").click();
  await desk.getByText("Review available material").click();
  await desk.getByLabel("Learning outcome coverage").uncheck();
  await desk.getByText("Review available material").click();
  await desk.getByLabel("Maximum reads per question").selectOption("1");
  await desk.getByText("Ask about findings", { exact: true }).click();
  await expect(desk.locator(".desk-reader")).toContainText("Reads · findPrerequisites");
  await desk.getByLabel("Question about findings").fill("Which part would you practice first?");
  const next = page.waitForRequest("**/api/investigate");
  await desk.getByRole("button", { name: "Ask follow-up" }).click();
  const packet = (await next).postDataJSON();
  expect(packet.facts).not.toContainEqual(expect.objectContaining({ tool: "checkOutcomeCoverage" }));
  expect(packet).toMatchObject({
    limit: 1,
    history: [{ question: "Have they practiced what this lab requires?", answer: expect.stringMatching(/Demo/) }],
  });
  await expect(desk.locator(".desk-reader [role=status]")).toHaveCount(2);
  await page.locator(".flow-toggle").click();
  await page.locator(".live-flow .live-caption button").click();
  await expect(
    page.locator(".expanded.live-flow .live-diagram").getByText("Model answer", { exact: true }),
  ).toHaveCount(2);
  await page.keyboard.press("Escape");
  await desk.getByText("Start fresh").click();
  await expect(page.locator(".live-flow .live-caption")).toContainText("Local");
  await expect(desk.locator(".desk-reader [role=status]")).toHaveCount(0);
});

for (const kind of ["graph", "dependencies", "evidence", "alignment"]) {
  test(kind + " compares with the opening check after an edit and undo", async ({ page, request }) => {
    const { id } = await (
      await request.post("/api/docs", { data: { title: "Check " + kind, mode: "curriculum" } })
    ).json();
    await request.put("/api/docs/" + id, {
      data: {
        markdown:
          "---\ntitle: Check\nmode: curriculum\nreferences:\n  - id: smith\n    title: The garden\n    type: book\n---\n\n# Plants {.lesson}\n\nLearning outcomes:\n\n- Identify a flower.\n\n## First {.topic}\n\nAster means a flower.\n\n## Second {.topic}\n\nStudy the aster [@smith].\n\n## Third {.topic}\n\nStudy a leaf.",
      },
    });
    await page.goto("/?doc=" + id);
    const main = page.locator(".ProseMirror").first();
    const ask = page.locator("#workspace-ask");
    const second = main.getByText("Study the aster", { exact: false }).first();
    const first = main.getByText("Aster means", { exact: false }).first();
    const outcome = main.getByText("Identify a flower.", { exact: true }).first();
    const focus = kind === "alignment" ? outcome : kind === "evidence" ? second : first;
    await focus.click();
    await ask.fill(
      kind === "alignment"
        ? "Is every outcome taught and assessed?"
        : kind === "evidence"
          ? "Is this claim well supported?"
          : kind === "graph"
            ? "Which sections use asters?"
            : "What depends on this section?",
    );
    await ask.press("Enter");
    const log = page.locator(".desk-log");
    await expect(log).toContainText(
      kind === "alignment"
        ? "at least one confirmed link"
        : kind === "graph"
          ? "is defined in"
          : kind === "evidence"
            ? "saved evidence items"
            : "other section",
    );
    await (kind === "alignment" ? outcome : second).click();
    await page.keyboard.press("Home");
    await page.keyboard.insertText("Now ");
    const diff = log.locator(".desk-recheck");
    await expect(diff).toContainText(kind === "alignment" ? "4 cleared · 4 new" : "1 removed · 1 new");
    await ask.fill("What changed?");
    await ask.press("Enter");
    await expect(diff.locator("details[open]")).toContainText("Now ");
    await (kind === "alignment" ? main.getByText("Now Identify", { exact: false }).first() : second).click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(diff).toContainText("match the opening check");
  });
}
