import { browseTools } from "./openTool";
import { expect, test } from "@playwright/test";

test("the writing desk traces terms locally, previews edits and ignores retired Classic links", async ({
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
  await expect(aside.getByText("Browse all tools", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Evidence map", { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("button", { name: "Contents", exact: true }).click();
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
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page
    .locator(".contents")
    .getByRole("button", { name: /Learning outcomes/ })
    .click();
  await expect(aside).toContainText("Select and defend a primary key");
  await expect(aside.locator(".react-flow__edge")).toHaveCount(4);
  await shot("outcomes");
  await aside.getByRole("button", { name: "Teaching · 2" }).click();
  await expect(aside.getByRole("button", { name: "Start with one row" })).toBeVisible();
  await aside.getByText("Expand graph ↗").click();
  await expect(page.locator(".modal-body .react-flow__edge").first()).toBeVisible();
  await expect(page.locator(".modal-body .react-flow__edge")).toHaveCount(6);
  if (process.env.DESK_SHOT)
    await page.locator(".modal-wide").evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
    });
  await shot("outcomes-expanded");
  await page.locator(".modal-body .atlas-map").getByRole("button", { name: "Teaching · Start with one row" }).click();
  await expect(main.locator("h3").filter({ hasText: "Start with one row" })).toBeInViewport();
  await aside.getByText("‹ Back to conversation").click();
  await browseTools(page);
  await page.locator(".tool-categories").getByText("Improve").click();
  await page.locator('[data-tool="review"]').click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Document");
  await field.press("Enter");
  await expect(aside).toContainText("One suggestion here.");
  const followup = page.waitForRequest("**/api/chat");
  await field.fill("How could I address that?");
  await field.press("Enter");
  expect((await followup).postDataJSON().messages).toHaveLength(3);
  await aside.getByText("New conversation").click();
  const drafts = page.getByTitle("History: earlier versions");
  const chats = aside.getByTitle("Conversation history");
  const bubble = await chats.locator("svg path").getAttribute("d");
  expect(bubble).toBeTruthy();
  expect(bubble).not.toBe(await drafts.locator("svg path").getAttribute("d"));
  await drafts.click();
  await expect(page.getByRole("dialog", { name: "History", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await chats.click();
  await expect(aside.getByRole("heading", { name: "Conversation history" })).toBeVisible();
  await aside.locator(".desk-log summary").first().click();
  await aside.getByText("Continue conversation").click();
  await expect(aside).toContainText("How could I address that?");
  await aside.getByText("New conversation").click();
  await browseTools(page);
  await page.locator(".tool-categories").getByText("Write").click();
  await page.locator('[data-tool="private"]').click();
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
  await aside.locator(".desk-revision").getByRole("button",{name:"Apply",exact:true}).click();
  await expect(main).toContainText("The courier arrives.");
  await expect(main).not.toContainText("The courier is at the door.");
  await expect(page.getByText("Classic", { exact: true })).toHaveCount(0);
  await expect(page.locator(".save-saved")).toContainText(/Saved/);
  await page.goto("/?classic=1&doc="+id);
  await expect(page.getByRole("tab", { name: "Explore" })).toHaveCount(0);
  await expect(field).toBeVisible();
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
  const search = page.getByLabel("Search tools");
  await search.fill("reading order");
  await search.press("Enter");
  await expect(page.locator(".workshop")).toBeVisible();
  await expect(page.getByLabel("Trace tools")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await browseTools(page);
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
  await page.locator(".contents-toggle").click();
  await page.getByRole("button", { name: "Pin contents", exact: true }).click();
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

test("a follow-up stays with the original passage and a partial rewrite is one undo", async ({ page, request }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Revising", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# One\n\nThe red fox jumps.\n\nThe green frog leaps.\n\n# Two\n\nLeave this alone." },
  });
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const event = (text: string) => ({
    contentType: "text/event-stream",
    body: "data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n',
  });
  await page.route("**/api/chat", (r) => r.fulfill(event("Change both colors.")));
  await page.route("**/api/transform", (r) => r.fulfill(event("# One\n\nThe gray fox jumps.\n\nThe blue frog leaps.")));
  await main.getByText("The red fox jumps.").click();
  await field.fill("How could I improve this section?");
  await field.press("Enter");
  await expect(page.locator(".companion")).toContainText("Change both colors.");
  await main.getByText("Leave this alone.").click();
  await field.fill("Do what you just suggested.");
  await expect(page.getByLabel("Passage to include")).toHaveValue("Previous passage");
  const call = page.waitForRequest("**/api/transform");
  await field.press("Enter");
  const body = (await call).postDataJSON();
  expect(body.selection).toContain("The red fox");
  expect(body.selection).not.toContain("Leave this");
  expect(body.instruction).toContain("Change both colors.");
  const changes=page.locator(".desk-revision");
  await expect(changes).toContainText("Change 1 of 2");
  await expect(changes.getByRole("checkbox")).toHaveCount(0);
  await changes.getByText("Apply",{exact:true}).click();
  await expect(main.locator("p")).toHaveText(["The gray fox jumps.", "The green frog leaps.", "Leave this alone."]);
  await expect(changes).toContainText("Change 2 of 2");
  await changes.getByText("Ignore",{exact:true}).click();
  await expect(main.locator("p")).toHaveText(["The gray fox jumps.", "The green frog leaps.", "Leave this alone."]);
  await expect(main).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(main).toContainText("The red fox jumps.");
  await page.getByText("New conversation", { exact: true }).click();
  await expect(page.getByText("Resume · Do what", { exact: false })).toBeVisible();
});

test("merge preview replaces just the chosen paragraphs and leaves the intervening passage in place", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Combining", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown: "# One\n\nAlpha.\n\nLeave this.\n\nBeta." } });
  await page.goto("/?doc=" + id);
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const main = page.locator(".ProseMirror").first();
  await page.route("**/api/transform", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"Both."}\n\ndata: {"type":"done"}\n\n',
    }),
  );
  await field.fill("Actually, combine those two paragraphs.");
  await field.press("Enter");
  await page.getByLabel("1. Alpha.").check();
  await page.getByLabel("3. Beta.").check();
  await page.getByText("Preview merge (2)").click();
  await expect(main.locator("p")).toHaveText(["Alpha.", "Leave this.", "Beta."]);
  await page.locator(".desk-revision").getByRole("button", { name: "Apply",exact:true }).click();
  await expect(main.locator("p")).toHaveText(["Both.", "Leave this."]);
  await expect(main).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(main.locator("p")).toHaveText(["Alpha.", "Leave this.", "Beta."]);
});

test("the sample course exposes local assessment coverage, prerequisites and checkpoint impact", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const side = page.locator(".companion");
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const ask = async (text: string) => {
    await field.fill(text);
    await field.press("Enter");
  };
  let calls = 0;
  page.on("request", (r) => {
    if (/\/api\/(chat|transform)$/.test(r.url())) calls++;
  });
  await ask("Show assessment coverage");
  await expect(side.getByLabel("Assessment", { exact: true })).toBeVisible();
  await expect(side.locator(".react-flow__edge").first()).toBeVisible();
  await expect(side).toContainText("Without confirmed assessment");
  await ask("Show learning pathway");
  const destination = side.getByLabel("Destination", { exact: true });
  const value = await destination
    .locator("option")
    .filter({ hasText: "The price of repeating facts" })
    .first()
    .getAttribute("value");
  await destination.selectOption(value!);
  await expect(side.locator(".react-flow__edge").first()).toBeVisible();
  await expect(side).toContainText("primary key");
  await side.locator(".atlas-map").getByRole("button", { name: "Start with one row" }).click();
  await expect(destination).toHaveValue(value!);
  await expect(side).toContainText("Grain means");
  await page.locator(".ProseMirror").getByText("Grain means", { exact: false }).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Another example.");
  await ask("Show change impact");
  await expect(side).toContainText("potentially affected");
  await expect(side.locator(".react-flow__edge").first()).toBeVisible();
  expect(calls).toBe(0);
});

test("the outcomes graph drops stale evidence and a stale follow-up needs a new target", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const side = page.locator(".companion");
  await field.fill("Show learning outcomes");
  await field.press("Enter");
  await side.getByRole("button", { name: "Form · 1" }).click();
  const main = page.locator(".ProseMirror").first();
  const form = main.locator("h3").filter({ hasText: "One lucky sample" }).first();
  await expect(form).toBeInViewport();
  const paragraph = form.locator("xpath=following-sibling::p[1]");
  await paragraph.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Explain.");
  await expect(side).toContainText("Missing confirmed links for Form.");
  await expect(side).toContainText("1 awaiting review");
  await expect(side.locator(".react-flow__edge")).toHaveCount(3);
  await side.getByText("‹ Back to conversation").click();
  await page.route("**/api/chat", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"type":"text","text":"Simplify the language."}\n\ndata: {"type":"done"}\n\n',
    }),
  );
  await field.fill("What do you suggest for this paragraph?");
  await field.press("Enter");
  await expect(side).toContainText("Simplify the language.");
  await paragraph.click();
  await page.keyboard.type("Changed ");
  await field.fill("Apply that suggestion.");
  await expect(side).toContainText("Earlier passage unavailable or changed");
  await expect(side.getByRole("button", { name: "Send request" })).toBeDisabled();
  await page.getByLabel("Passage to include").selectOption("Paragraph");
  await expect(side.getByRole("button", { name: "Send request" })).toBeEnabled();
});
