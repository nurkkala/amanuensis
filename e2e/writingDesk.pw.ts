import { expect, test } from "@playwright/test";

test("the writing desk traces terms locally, previews edits and keeps the classic editor available", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  const aside = page.locator(".companion");
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const shot = async (name: string) => {
    if (process.env.DESK_SHOT) await page.screenshot({ path: "/tmp/desk-" + name + ".png" });
  };
  await expect(main).toContainText("The courier");
  await expect(aside).toContainText("Review manuscript");
  await expect(page.getByText("Evidence map", { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByLabel("Find a passage")).toBeVisible();
  await shot("open");
  await page.getByLabel("Find a passage").fill("Put candidate keys on trial");
  await page.locator(".contents nav").getByText("Put candidate keys on trial").click();
  await expect(aside).toContainText("Put candidate keys on trial");
  await expect(aside.getByText("Follow this term →")).toBeVisible();
  await expect(main.locator("h3").filter({ hasText: "Put candidate keys on trial" })).toBeInViewport();
  await shot("topic");
  let calls = 0;
  await page.route("**/api/chat", (route) => {
    calls++;
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"One suggestion here."}\n\ndata: {"type":"done"}\n\n',
    });
  });
  await field.fill("Where do I introduce primary keys?");
  await field.press("Enter");
  await expect(aside.locator(".atlas-center")).toHaveText("primary key");
  await expect(aside.locator(".react-flow__edge").first()).toBeVisible();
  expect(calls).toBe(0);
  await shot("graph");
  await aside.getByText("Expand ↗").click();
  await page.locator(".modal-body .atlas-map").getByRole("button", { name: "Put candidate keys on trial" }).click();
  await aside.getByText("‹ Back to conversation").click();
  await page.getByText("Course overview", { exact: false }).first().click();
  await expect(aside).toContainText("Select and defend a primary key");
  await aside.getByText("Show linked passages ↗").first().click();
  await expect(page.locator(".modal-body .react-flow__edge").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await aside.getByText("‹ Back to conversation").click();
  await aside.getByText("Review manuscript").click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Document");
  await field.press("Enter");
  await expect(aside).toContainText("One suggestion here.");
  const followup = page.waitForRequest("**/api/chat");
  await field.fill("How could I address that?");
  await field.press("Enter");
  expect((await followup).postDataJSON().messages).toHaveLength(3);
  await aside.getByText("New conversation").click();
  await aside.getByTitle("Conversation history").click();
  await aside.locator("summary").first().click();
  await aside.getByText("Continue conversation").click();
  await expect(aside).toContainText("How could I address that?");
  await aside.getByText("New conversation").click();
  await aside.getByRole("button", { name: "Find a task" }).click();
  await page.getByText("Plan a private unit", { exact: true }).click();
  await expect(page.getByPlaceholder("Private unit name")).toBeEnabled();
  await expect(field).toBeHidden();
  await aside.getByText("‹ Back to conversation").click();
  await main.getByText("The courier is at the door.", { exact: false }).first().click();
  await page.route("**/api/transform", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"The courier arrives."}\n\ndata: {"type":"done"}\n\n',
    }),
  );
  await field.fill("Please shorten this paragraph.");
  await field.press("Enter");
  await expect(aside.locator(".diff-view del").first()).toBeVisible();
  await expect(main).toContainText("The courier is at the door.");
  await shot("preview");
  await aside.getByText("Apply revision").click();
  await expect(main).toContainText("The courier arrives.");
  await expect(main).not.toContainText("The courier is at the door.");
  await page.getByText("Classic", { exact: true }).click();
  await expect(page.getByRole("tab", { name: "Explore" })).toBeVisible();
  await expect(main).toContainText("The courier arrives.");
  expect(errors).toEqual([]);
});

test("new default follows local evidence and keeps help accessible on a smaller screen", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", {
      data: { mode: "technical", title: "Desk evidence" },
    })
  ).json();
  const markdown =
    "---\ntitle: Desk evidence\nreferences:\n  - id: smith\n    title: A study of parallelism\n    type: book\n---\n\n# Results\n\nThroughput rose 42% [@smith].";
  expect((await request.put("/api/docs/" + id, { data: { markdown } })).ok()).toBeTruthy();
  await page.setViewportSize({ width: 800, height: 970 });
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  const main = page.locator(".ProseMirror").first();
  await expect(main).toContainText("Throughput rose");
  await main.getByText("Throughput rose", { exact: false }).first().click();
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  await expect(field).toBeVisible();
  await field.fill("Show evidence here");
  await field.press("Enter");
  await page.locator(".desk-log .passage-link").first().click();
  await expect(page.locator(".evidence-inspect")).toContainText("A study of parallelism");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const search = page.getByLabel("Search for a task");
  await search.fill("reading order");
  await search.press("Enter");
  await expect(page.locator(".workshop")).toBeVisible();
  await expect(page.getByLabel("Trace tools")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Find a task" }).click();
  await search.fill("activity");
  await search.press("Enter");
  await page.getByText("‹ Back", { exact: true }).click();
  await expect(field).toBeVisible();
});

test("open live model details, expand, check usage and return to the unfinished question", async ({
  page,
  request,
}) => {
  await page.goto("/");
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  await field.fill("What could I clarify here?");
  await page.getByRole("button", { name: "Behind the scenes" }).click();
  await expect(page.locator(".bs-live")).toHaveText("live");
  const response = await request.post("/api/review", {
    data: {
      context: { outline: [] },
      passage: "A number of keys identify each test row.",
    },
  });
  expect(response.ok()).toBeTruthy();
  await expect(page.locator(".bs-detail")).toContainText("A number of keys identify each test row.");
  await expect(page.locator(".bs-detail")).toContainText("Raw output");
  await page.getByTitle("Fill the window").click();
  await expect(page.locator(".backstage.expanded")).toBeVisible();
  await page.getByTitle("Back to the panel").click();
  await page.getByRole("button", { name: "Usage", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Usage" })).toBeVisible();
  await page.getByRole("dialog", { name: "Usage" }).getByRole("button", { name: "Close" }).click();
  await page.keyboard.press("ControlOrMeta+Alt+b");
  await expect(field).toBeVisible();
  await expect(field).toHaveValue("What could I clarify here?");
});

test("dragging a heading moves its body, and undo restores it", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", {
      data: { title: "Moving sections", mode: "general" },
    })
  ).json();
  await request.put("/api/docs/" + id, {
    data: {
      markdown: "# First\n\nAlpha.\n\n## Nested\n\nBeta.\n\n# Second\n\nGamma.",
    },
  });
  await page.goto("/?doc=" + id);
  const rows = page.locator(".leaf");
  const a = rows.filter({ hasText: "First" });
  const b = rows.filter({ hasText: "Second" });
  await b.dragTo(a, { targetPosition: { x: 40, y: 2 } });
  const editor = page.locator(".ProseMirror").first();
  await expect(editor.locator("h1").first()).toContainText("Second");
  await expect(editor.locator("p")).toHaveText(["Gamma.", "Alpha.", "Beta."]);
  await expect(editor).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor.locator("h1").first()).toContainText("First");
});

test("Connections centers and briefly highlights the target in Write, including repeated jumps", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  await expect(page.locator(".ProseMirror").first()).toContainText("The courier");
  await field.fill("Where is grain defined?");
  await field.press("Enter");
  const heading = page.locator(".ProseMirror h3").filter({ hasText: "Start with one row" }).first();
  const centered = async () => {
    await expect
      .poll(() =>
        heading.evaluate((h) => {
          const rect = h.getBoundingClientRect(),
            pane = h.closest(".page-scroll")!.getBoundingClientRect();
          return Math.abs(rect.y + rect.height / 2 - pane.y - pane.height / 2);
        }),
      )
      .toBeLessThan(4);
    await expect(heading).toHaveCSS("background-color", "rgb(255, 234, 82)");
    await expect(heading).toHaveCSS("color", "rgb(36, 29, 0)");
  };
  const graph = page.locator(".companion .atlas-map").first();
  await graph.getByRole("button", { name: "Start with one row" }).click();
  await centered();
  await expect
    .poll(() => heading.evaluate((h) => h.getAnimations().some((a) => a.id === "section-arrival")))
    .toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await heading.evaluate((h) => h.scrollIntoView({ block: "end", behavior: "instant" }));
  await page.getByText("Expand ↗").click();
  await page.locator(".modal-body .atlas-map").getByRole("button", { name: "Start with one row" }).click();
  await centered();
});
