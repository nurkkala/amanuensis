import { expect, test, type Page } from "@playwright/test";
import { browseTools, openTool } from "./openTool";

function arrows(page: Page, scope = "Workspace") {
  const group = page.getByRole("group", { name: scope + " navigation" });
  return {
    back: group.getByRole("button", { name: "Back" }),
    forward: group.getByRole("button", { name: "Forward" }),
  };
}
test.beforeEach(async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?doc=" + id);
  await expect(page.locator(".companion")).toContainText("Review manuscript");
});
async function visit(page: Page, name: string) {
  await page.locator(".contents-toggle").click();
  await page.getByLabel("Find a passage").fill(name);
  await page.locator(".contents nav").getByText(name).click();
  await expect(page.locator(".current-location")).toContainText(name);
  await expect(page.locator(".ProseMirror h3").filter({ hasText: name }).first()).toBeInViewport();
}

test("Back and Forward follow passage jumps through edits and a new branch clears Forward", async ({ page }) => {
  const { back, forward } = arrows(page);
  await expect(back).toBeDisabled();
  const a = "Start with one row",
    b = "Which table carries the reference";
  await visit(page, a);
  await visit(page, b);
  await back.click();
  await expect(page.locator(".current-location")).toContainText(a);
  await expect(page.locator(".ProseMirror h3").filter({ hasText: a }).first()).toBeInViewport();
  await page.keyboard.type("Edited ");
  await forward.click();
  await expect(page.locator(".current-location")).toContainText(b);
  await expect(page.locator(".ProseMirror h3").filter({ hasText: b }).first()).toBeInViewport();
  await back.click();
  await expect(page.locator(".current-location")).toContainText("Edited " + a);
  await visit(page, "Put candidate keys on trial");
  await expect(forward).toBeDisabled();
  await page.reload();
  await expect(back).toBeDisabled();
});

test("workspace navigation restores views and sidebar destinations without submitting a prompt", async ({
  page,
}) => {
  const { back, forward } = arrows(page);
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) calls.push(r.url());
  });
  await openTool(page, "graph");
  const graph = page.getByLabel("Find a concept");
  await expect(graph).toBeVisible();
  await graph.fill("primary key");
  await openTool(page, "scenes");
  await expect(page.locator(".companion-head:visible")).toContainText("Behind the scenes");
  await back.click();
  await expect(graph).toHaveValue("primary key");
  await back.click();
  await expect(graph).toHaveCount(0);
  await forward.click();
  await expect(graph).toBeVisible();
  await page.getByRole("tab", { name: "Preview" }).click();
  await back.click();
  await expect(graph).toBeVisible();
  await forward.click();
  await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
  await back.click();
  await page.getByRole("tab", { name: "Markdown" }).click();
  await expect(page.locator(".markdown-view")).toBeVisible();
  await back.click();
  await expect(graph).toBeVisible();
  await forward.click();
  await expect(page.locator(".markdown-view")).toBeVisible();
  expect(calls).toEqual([]);
});

test("map navigation follows tools independently from the workspace", async ({ page }) => {
  await browseTools(page);
  await page.getByLabel("Search tools").fill("Lab readiness");
  await page.getByText("View as map").click();
  const { back, forward } = arrows(page, "Live flow");
  await expect(back).toBeDisabled();
  const tool = page.locator(".lf-inspector h3");
  await page.locator(".lf-category button").getByText("Explore connections").click();
  await expect(tool).toHaveText("Explore connections");
  await back.click();
  await expect(tool).toHaveText("Lab readiness");
  await forward.click();
  await expect(tool).toHaveText("Explore connections");
  await back.click();
  await page.locator(".lf-category button").getByText("Concept load").click();
  await expect(forward).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(arrows(page).back).toBeDisabled();
});

test("concept and evidence maps retrace selections and keep search typing out of the trail", async ({ page }) => {
  await openTool(page, "graph");
  const concept = page.getByLabel("Find a concept");
  await concept.fill("");
  await concept.pressSequentially("key");
  const side = page.locator(".companion .desk-graph");
  await side.locator(".atlas-map").getByRole("button", { name: "primary key", exact: true }).first().click();
  await expect(concept).toHaveValue("primary key");
  await arrows(page, "Concept").back.click();
  await expect(concept).toHaveValue("key");
  await arrows(page, "Concept").forward.click();
  await expect(concept).toHaveValue("primary key");
  await openTool(page, "All");
  await page
    .locator(".evidence-tools")
    .getByText(/Structure/)
    .click();
  await arrows(page, "Evidence").back.click();
  await expect(page.locator(".evidence-tools").getByText(/^All ·/)).toHaveAttribute("aria-pressed", "true");
  await arrows(page, "Evidence").forward.click();
  await expect(page.locator(".evidence-tools").getByText(/Structure/)).toHaveAttribute("aria-pressed", "true");
});

test("Help is a keyboard-accessible icon and only selecting a search result adds a stop", async ({ page }) => {
  const { back, forward } = arrows(page);
  const help = page.getByRole("button", { name: "Help", exact: true });
  await expect(help).toHaveAttribute("title", "Help");
  await expect(help.locator("svg")).toBeVisible();
  await expect(help).toHaveText("");
  await help.press("Enter");
  await expect(page.getByRole("button", { name: "User guide" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Find in manuscript" }).click();
  await page.locator(".write-find input").fill("Which table carries the reference");
  await expect(page.locator(".write-current").first()).toBeInViewport();
  await expect(back).toBeDisabled();
  await page.getByText("Select match", { exact: true }).click();
  await back.click();
  await expect(page.locator(".ProseMirror h1").first()).toBeInViewport();
  await forward.click();
  await expect(page.locator(".current-location")).toContainText("Which table carries the reference");
  if (process.env.FLOW_SHOTS) await page.locator(".topbar").screenshot({ path: "/tmp/am-topbar.png" });
});

test("privacy stays visible on the right of the grouped toolbar", async ({ page }) => {
  const bar = page.locator(".topbar");
  const privacy = bar.locator(".privacy-switch");
  for (const width of [1440, 1040, 780, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(privacy).toBeInViewport({ ratio: 1 });
    await expect.poll(() => bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect
      .poll(() =>
        bar.evaluate(
          (el) =>
            el.getBoundingClientRect().right - el.querySelector(".privacy-switch")!.getBoundingClientRect().right,
        ),
      )
      .toBeLessThan(20);
    if (process.env.FLOW_SHOTS) await bar.screenshot({ path: "/tmp/am-bar-" + width + ".png" });
  }
});
