import { expect, test, type Page, type APIRequestContext } from "@playwright/test";
async function sample(page: Page, request: APIRequestContext) {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  await expect(page.locator(".desk-starters")).toBeVisible();
}
test("the sidebar follows the current passage and routes plain questions without invoking a model", async ({
  page,
  request,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/(chat|compose|transform|research)/.test(r.url()) && r.method() === "POST") calls.push(r.url());
  });
  await sample(page, request);
  for (const [title, id] of [
    ["From records to relations", "Canvas"],
    ["Two artists, one name", "Concept load"],
    ["Start with one row", "path"],
    ["Resolve the packing slip", "readiness"],
    ["Accession policy", "Assessment quality"],
  ]) {
    await page.getByLabel("Find a passage").fill(title);
    await page.locator(".contents nav").getByRole("button", { name: title }).first().click();
    await expect(page.locator(".desk-starters button").first()).toHaveAttribute("data-starter", id);
    await expect(page.locator(".desk-starters button")).toHaveCount(3);
    if (id === "Concept load") {
      await page.locator('[data-starter="Concept load"]').click();
      await expect(page.locator(".load-map [aria-pressed=true]")).toHaveAttribute(
        "aria-label",
        /Put candidate keys on trial/,
      );
      await page.keyboard.press("Escape");
    }
  }
  const ask = page.locator("#workspace-ask");
  const original = await page.locator(".ProseMirror").first().innerText();
  for (let i = 0; i < 4; i++) {
    await ask.fill("Am I throwing too much at students here?");
    await expect(page.locator(".desk-input")).toContainText("Open locally · Concept load");
    await ask.press("Enter");
    const intro = page.locator(".workshop .tool-intro");
    await expect(page.locator(".load-map")).toBeVisible();
    await expect(intro).toHaveJSProperty("open", i < 2);
    if (i === 0) {
      await intro.getByText("User guide").click();
      await expect(page.locator("#manual-test-a-lesson-before-teaching-it")).toBeInViewport();
      await page.getByRole("button", { name: "Close help" }).click();
      await intro.getByText("Show me how").click();
      await expect(page.locator(".tour-head")).toContainText("Spot a jump");
      await page.getByRole("button", { name: "End tour", exact: true }).click();
      await expect(page.locator(".load-map")).toBeVisible();
    }
    await page.keyboard.press("Escape");
  }
  await expect(ask).toHaveValue("");
  expect(await page.locator(".ProseMirror").first().innerText()).toBe(original);
  expect(calls).toEqual([]);
});
test("a dense topic offers one local observation, a worked example, and a way to dismiss it", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "A small course", mode: "curriculum", level: "course" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: {
      markdown:
        "---\ntitle: A small course\nmode: curriculum\ncurriculum-level: course\n---\n\n# First steps {.unit}\n\n## Shapes {.lesson}\n\n### Flat figures {.topic}\n\nTriangle means three sides.\n\nSquare means four equal sides.\n\nPentagon means five sides.\n\nHexagon means six sides.",
    },
  });
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror h3").first().click();
  const tip = page.locator(".desk-thought");
  await expect(tip).toContainText("4 new terms");
  await expect(page.locator(".desk-starters button")).toHaveCount(2);
  await tip.getByText("Show me an example").click();
  await expect(page.locator(".tour-head")).toContainText("Spot a jump");
  await page.getByRole("button", { name: "End tour", exact: true }).click();
  await tip.getByText("Explore concept load", { exact: false }).click();
  await expect(page.locator(".load-map")).toBeVisible();
  await page.keyboard.press("Escape");
  await tip.getByText("Dismiss").click();
  await expect(tip).toHaveCount(0);
  await expect(page.locator(".desk-starters button")).toHaveCount(3);
});
test("a quick tour hands off to a live tool only after consent and preserves an unfinished question", async ({
  page,
  request,
}) => {
  await sample(page, request);
  const ask = page.locator("#workspace-ask");
  await ask.fill("Keep my draft");
  await page.getByText("Browse all tools", { exact: true }).click();
  await page.locator(".tool-categories strong").getByText("Assess", { exact: true }).click();
  await page.getByTitle("Watch Assessment coverage").click();
  const player = page.locator("dialog.tours");
  await expect(player).toContainText("The scene");
  await player.getByText("Next", { exact: true }).click();
  await player.getByText("Next", { exact: true }).click();
  await player.getByText("Finish", { exact: true }).click();
  await expect(page.locator('[data-guide="coverage"]')).toHaveCount(0);
  await player.getByText("Try this on my document").click();
  await expect(page.locator('[data-guide="coverage"]')).toBeVisible();
  await page.getByText("‹ Back to conversation").click();
  await expect(ask).toHaveValue("Keep my draft");
});
test("directory and manual lead to the same demo, with course-only tools hidden for technical prose", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Technical note", mode: "technical" } })
  ).json();
  await page.goto("/?doc=" + id);
  await page.getByText("Browse all tools", { exact: true }).click();
  await expect(page.locator(".tool-categories button")).toHaveCount(6);
  await page.getByLabel("Occasional tool tips").uncheck();
  await page.getByLabel("Search tools").fill("Is this ready to publish?");
  await page.getByTitle("Read about Check before publishing").click();
  const chapter = page.locator("#manual-things-to-check");
  await expect(chapter).toBeInViewport();
  await page.locator("#manual-things-to-check + details summary").click();
  await page.locator('[data-watch="Preflight"]').click();
  await expect(page.locator(".tour-head")).toContainText("Is this ready to publish?");
  await page.getByRole("button", { name: "End tour", exact: true }).click();
  await expect(chapter).toBeInViewport();
  await page.reload();
  await page.getByText("Browse all tools", { exact: true }).click();
  await expect(page.getByLabel("Occasional tool tips")).not.toBeChecked();
});
test("tips wait for an idle visible desk and can be dismissed without saving manuscript text", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Private ideas", mode: "technical" } })
  ).json();
  await page.goto("/?doc=" + id);
  await expect(page.locator(".desk-starters")).toBeVisible();
  const ask = page.locator("#workspace-ask");
  await ask.fill("A private question");
  await page.waitForTimeout(4800);
  await expect(page.locator(".desk-thought")).toHaveCount(0);
  await ask.fill("");
  await ask.blur();
  const tip = page.locator(".desk-thought");
  await expect(tip).toContainText("Replay passage history", { timeout: 7000 });
  await tip.getByText("Dismiss").click();
  await expect(tip).toHaveCount(0);
  const history = await page.evaluate(() => localStorage.getItem("am-tool-discovery"));
  expect(history).not.toContain("Private");
  expect(history).not.toContain("question");
  expect(JSON.parse(history!)).toMatchObject({ skipped: ["Replay"], shown: ["Replay"] });
});
