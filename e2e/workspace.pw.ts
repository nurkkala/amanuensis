import { audit } from "./accessibility";
import { test, expect, type Page } from "@playwright/test";
async function open(page: Page) {
  const { id } = await (
    await page.request.post("/api/docs", {
      data: { title: "Desk test", mode: "curriculum" },
    })
  ).json();
  const markdown =
    "---\ntitle: Desk test\nmode: curriculum\n---\n\n## Foundations {.unit}\n\n### First {.lesson}\n\nFirst idea.\n\nKeep this passage.\n\nThird idea.\n\n### Second {.lesson}\n\nNever move this.\n\n### Third {.lesson}\n\nLast idea.";
  expect((await page.request.put("/api/docs/" + id, { data: { markdown } })).ok()).toBeTruthy();
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/?classic=1");
  const editor = page.locator(".ProseMirror").first();
  await expect(editor).toContainText("First idea.");
  await editor.getByText("First idea.").click();
  return editor;
}
test("preview and apply nonadjacent paragraph and lesson merges", async ({ page }) => {
  const editor = await open(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  let source = "";
  await page.route("**/api/transform", (route) => {
    const { selection, instruction } = route.request().postDataJSON();
    source = selection;
    const text = instruction.includes("these lessons")
      ? "### Joint lesson {.lesson}\n\nShared material."
      : "One integrated paragraph.";
    return route.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n',
    });
  });
  for (const type of ["paragraphs", "lessons"]) {
    if (type === "lessons") await editor.getByText("One integrated paragraph.").click();
    await button("Combine " + type).click();
    const items = page.locator(".desk-picks input");
    await expect(items.nth(0)).toBeChecked();
    await items.nth(2).check();
    await button("Preview merge").click();
    await expect(button("Replace selection")).toBeEnabled();
    expect(source).not.toContain("Never move");
    await expect(editor).not.toContainText("Joint lesson");
    if (type === "paragraphs") {
      expect(source).not.toContain("Keep this");
      expect(source).toContain("Third idea.");
      await expect(editor).toContainText("First idea.");
    } else {
      expect(source).toContain("### Third");
      expect(source).toContain("One integrated paragraph.");
    }
    await button("Replace selection").click();
    await expect(editor).toContainText(type === "paragraphs" ? "One integrated paragraph." : "Joint lesson");
    await expect(editor).toContainText(type === "paragraphs" ? "Keep this passage." : "Never move this.");
  }
  await expect(editor).not.toContainText("Last idea.");
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toContainText("Last idea.");
  await expect(editor).toContainText("One integrated paragraph.");
});
test("scope questions to a lesson and route manuscript feedback to the queue", async ({ page }) => {
  const editor = await open(page);
  const aside = page.locator("aside.assistant");
  const button = (name: string) => aside.getByRole("button", { name, exact: true });
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByLabel("Ask Amanuensis", { exact: true });
  await expect(input).toBeFocused();
  await page.getByLabel("Scope", { exact: true }).selectOption("Lesson");
  await input.fill("What needs more detail?");
  for (const name of ["Explore", "Publish", "Write"]) await aside.getByRole("tab", { name, exact: true }).click();
  await expect(input).toHaveValue("What needs more detail?");
  const question = page.waitForRequest("**/api/chat");
  await button("Ask").click();
  const sent = (await question).postDataJSON();
  expect(sent.markdown).toContain("Third idea.");
  expect(sent.markdown).not.toContain("Never move this.");
  await expect(aside).toContainText("demo mode");
  await page.route("**/api/docreview", (route) =>
    route.fulfill({
      json: {
        overall: "Improve the sequence.",
        strengths: [],
        issues: [
          {
            section: "First",
            issue: "Unclear example",
            suggestion: "Add a diagram",
            priority: "high",
          },
        ],
      },
    }),
  );
  await button("Manuscript suggestions").click();
  await page.getByLabel("Reviewer perspective").selectOption("Educator");
  const request = page.waitForRequest("**/api/docreview");
  await button("Get suggestions").click();
  const body = (await request).postDataJSON();
  expect(body.reviewer).toBe("Educator");
  expect(body.markdown).toContain("Last idea.");
  await expect(aside).toContainText("Improve the sequence.");
  await aside.getByText("Unclear example").click();
  await button("Defer").click();
  await expect(aside.getByText("Unclear example")).toHaveCount(0);
  await page.getByLabel("Finding status").selectOption("Deferred");
  await aside.getByText("Unclear example").click();
  await button("Go to text").click();
  await expect(editor).toBeFocused();
});
test("project scope includes chapter bodies in order only when selected", async ({ page }) => {
  await open(page);
  const id = await page.evaluate(() => localStorage.getItem("am-doc"));
  const mate = await (await page.request.post("/api/docs", { data: { title: "Another chapter" } })).json();
  await page.request.put("/api/docs/" + mate.id, {
    data: { markdown: "---\ntitle: Companion\n---\n\nOther chapter content." },
  });
  for (const [order, key] of [mate.id, id].entries()) {
    expect(
      (
        await page.request.post("/api/workshop/" + key, {
          data: { op: "join", project: "Reading order", order },
        })
      ).ok(),
    ).toBeTruthy();
  }
  await page.reload();
  const scope = page.getByLabel("Scope", { exact: true });
  await scope.selectOption("Project");
  await page.getByLabel("AI action").selectOption("Review");
  await expect(scope).toHaveValue("Project");
  const send = page.waitForRequest("**/api/docreview");
  await page.getByRole("button", { name: "Get suggestions" }).click();
  expect((await send).postDataJSON().markdown).toMatch(/Other chapter content\.[\s\S]*Last idea\./);
  await expect(page.locator(".desk-content")).toContainText("Demo mode");
});

test("an explicit scope never widens when the cursor leaves a lesson", async ({ page }) => {
  const editor = await open(page);
  const scope = page.getByLabel("Scope", { exact: true });
  await scope.selectOption("Lesson");
  await page.getByLabel("Ask Amanuensis", { exact: true }).fill("Evaluate this example.");
  await editor.locator("h2").first().click();
  await expect(page.locator(".desk-composer")).toContainText("Lesson unavailable");
  await expect(page.locator(".desk-composer button[type=submit], .desk-composer .btn-primary").first()).toBeDisabled();
  await scope.selectOption("Unit");
  await expect(page.locator(".desk-composer .btn-primary")).toBeEnabled();
});
test("private outcomes stay separate and cloud release requires positive consent", async ({ page }) => {
  const editor = await open(page);
  await page.getByText("Private unit · outcomes to research").click();
  await page.getByPlaceholder("Private unit name").fill("Private lesson");
  await page.getByLabel("1 · Private learning outcomes").fill("SECRET assess different frameworks");
  await page.getByRole("button", { name: "Add lesson", exact: true }).click();
  await page.getByLabel("Lesson 1", { exact: true }).fill("Scheduling");
  await page.getByLabel("Topics 1").fill("Load balancing");
  await page.getByText("Save privately", { exact: true }).click();
  await expect(page.getByText("Saved on this computer.")).toBeVisible();
  await expect(editor).not.toContainText("SECRET");
  await page.reload();
  await page.getByText("Private unit · outcomes to research").click();
  await page.getByLabel("Saved private units").selectOption({ label: "Private lesson" });
  await expect(page.getByLabel("1 · Private learning outcomes")).toHaveValue(/SECRET/);
  let allowed: boolean | undefined;
  await page.route("**/api/privacy/pending", (r) =>
    r.fulfill({
      json:
        allowed === undefined
          ? {
              id: "test",
              content: "Load balancing",
              destination: "Test",
              headings: true,
              web: true,
            }
          : null,
    }),
  );
  await page.route("**/api/privacy/decision", (r) => {
    allowed = r.request().postDataJSON().allow;
    return r.fulfill({ json: { ok: true } });
  });
  const send = page.getByRole("button", { name: "Send once" });
  await expect(send).toBeDisabled();
  await page.getByLabel(/I have checked/).check();
  await send.click();
  await expect.poll(() => allowed).toBe(true);
});
test("project plan applies and reverses two selected files", async ({ page }) => {
  const editor = await open(page);
  const here = await page.evaluate(() => localStorage.getItem("am-doc"));
  const mate = await (await page.request.post("/api/docs", { data: { title: "Batch mate" } })).json();
  await page.request.put("/api/docs/" + mate.id, { data: { markdown: "## Companion\n\nSecond chapter.\n" } });
  for (const [order, id] of [here, mate.id].entries()) {
    expect(
      (await page.request.post("/api/workshop/" + id, { data: { op: "join", project: "batch-demo", order } })).ok(),
    ).toBeTruthy();
  }
  await page.route("**/api/compose", (route) => {
    const rows = JSON.parse(route.request().postDataJSON().source) as { index: number; text: string }[];
    return route.fulfill({
      json: {
        summary: "both files",
        edits: rows
          .filter((r) => /First idea|Second chapter/.test(r.text))
          .map((r) => ({
            index: r.index,
            replacement: r.text.replace(/First idea|Second chapter/, "Changed here"),
            reason: "Check change",
          })),
      },
    });
  });
  const trace = page.getByRole("button", { name: "Trace", exact: true });
  async function go() {
    await trace.click();
    await page.locator(".workshop").getByRole("button", { name: "Revisions", exact: true }).click();
    await page.getByText("Project revisions · 2 manuscripts").click();
  }
  await go();
  await page.getByLabel("Revision request").fill("Change examples");
  await page.getByRole("button", { name: "Plan across files" }).click();
  await page.locator(".plan-choice").getByText("Apply",{exact:true}).click();
  await page.locator(".plan-choice").getByText("Apply",{exact:true}).click();
  page.on("dialog", (d) => d.accept());
  await page.getByText("Save to 2 files").click();
  await expect(editor).toContainText("Changed here");
  const read = async () => (await (await page.request.get("/api/docs/" + mate.id)).json()).markdown;
  expect(await read()).toContain("Changed here");
  await go();
  await page.getByText(/Reverse last batch/).click();
  await expect(editor).toContainText("First idea");
  expect(await read()).toContain("Second chapter");
});
test("local planning and one-time release use isolated model inputs", async ({ page }) => {
  const editor = await open(page);
  await page.getByRole("button", { name: "Local only", exact: true }).click();
  await page.getByRole("button", { name: /I control this model/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByText("Private unit · outcomes to research").click();
  await page.getByPlaceholder("Private unit name").fill("PRIVATE course");
  await page.getByLabel("1 · Private learning outcomes").fill("PRIVATE OBJECT 789");
  await page.getByRole("button", { name: /Plan lessons/ }).click();
  await expect(page.getByLabel("Lesson 1", { exact: true })).toHaveValue("Concurrency");
  await page.getByText("Save privately", { exact: true }).click();
  await expect(page.getByText("Saved on this computer.")).toBeVisible();
  const research = page.getByRole("button", { name: /Research ↗ Load balancing/ });
  if (process.env.AMANUENSIS_OFFLINE === "1") {
    await expect(research).toBeDisabled();
    return;
  }
  await research.click();
  const warning = page.locator("dialog.police");
  await expect(warning.locator("dd").last()).toHaveText("Load balancing");
  await expect(warning).not.toContainText("PRIVATE");
  await audit(page, "dialog.police");
  if (process.env.PRIVACY_SHOT) await page.screenshot({ path: process.env.PRIVACY_SHOT });
  await page.keyboard.press("Escape");
  await expect(page.locator(".private-unit")).toContainText("cancelled");
  await research.click();
  await warning.getByRole("checkbox").check();
  await warning.getByText("Send once").click();
  await page.getByText("Concurrency / Load balancing").click();
  await expect(page.locator(".private-unit")).toContainText("What determines the balance?");
  await expect(editor).not.toContainText("What determines the balance?");
  await page.getByLabel("My private reading notes").fill("Private synthesis");
  await page.getByLabel("I checked this source").check();
  await page.getByText("Save reading notes").click();
  await expect(page.getByText("Saved on this computer.")).toBeVisible();
  await page.reload();
  await page.getByText("Private unit · outcomes to research").click();
  await page.getByLabel("Saved private units").selectOption({ label: "PRIVATE course" });
  await page.getByText("Concurrency / Load balancing").click();
  await expect(page.getByLabel("My private reading notes")).toHaveValue("Private synthesis");
  await expect(page.getByLabel("I checked this source")).toBeChecked();
});

test("a chat rewrite can remove a redundant paragraph without inserting another copy", async ({ page }) => {
  const editor = await open(page);
  const text = "```insert\n### First {.lesson}\n\nFirst idea.\n\nThird idea.\n```";
  await page.route("**/api/chat", (route) => route.fulfill({
    contentType: "text/event-stream",
    body: "data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n',
  }));
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Scope", { exact: true }).selectOption("Lesson");
  await page.getByLabel("Ask Amanuensis", { exact: true }).fill("Remove repetition.");
  await page.locator("aside.assistant").getByRole("button", { name: "Ask", exact: true }).click();
  const block = page.locator(".insert-block").last();
  await block.getByText("Preview section replacement").click();
  await expect(page.locator(".diff-view del")).toContainText("Keep this passage.");
  await expect(editor).toContainText("Keep this passage.");
  const review=page.locator(".passage-change");
  await review.getByText("Edit",{exact:true}).click();
  await review.getByLabel("Edit proposed passage").fill("First idea.\n\nAn extra idea.");
  await expect(review).toContainText("An extra idea.");
  await review.getByText("Cancel edit").click();
  await review.getByText("Apply",{exact:true}).click();
  await expect(editor).not.toContainText("Keep this passage.");
  await expect(editor.getByText("First idea.")).toHaveCount(1);
  await expect(editor).toContainText("Never move this.");
  await expect(block).toContainText("Already in the document");
  await expect(block.getByText("Insert at cursor")).toHaveCount(0);
  await editor.getByText("First idea.").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toContainText("Keep this passage.");
});
