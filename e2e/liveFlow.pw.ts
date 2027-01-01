import { test, expect, type Locator } from "@playwright/test";

async function checkLegend(dialog: Locator) {
  const legend = dialog.getByRole("group", { name: "Graph legend" });
  const colors = new Set<string>();
  for (const [id, kind] of [
    ["tool", "tool"],
    ["findEarlierPractice", "analysis"],
    ["inspectPassage", "text"],
    ["answer", "result"],
    ["optional", "model"],
  ]) {
    const key = legend.locator(".lf-" + kind);
    const color = await key.evaluate((el) => getComputedStyle(el, "::before").borderLeftColor);
    colors.add(color);
    const node = dialog.locator('[data-id="' + id + '"] button');
    await expect(node).toHaveCSS("border-left-color", color);
    await expect(node).toHaveCSS("border-left-width", "8px");
  }
  expect(colors.size).toBe(5);
  const swatch = (el: Element) => getComputedStyle(el, "::before").borderLeftColor;
  expect(await dialog.locator(".lf-overline").evaluate(swatch)).toBe(
    await legend.locator(".lf-analysis").evaluate(swatch),
  );
  expect(
    await legend.locator(".lf-external").evaluate((el) => getComputedStyle(el, "::before").backgroundImage),
  ).toContain("repeating-linear-gradient");
}

test("Live flow distinguishes suggestions, local findings and the model's actual reads", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) calls.push(r.url());
  });
  await page.goto("/?doc=" + id);
  const title = "Test the curator";
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByLabel("Find a passage").fill(title);
  await page.locator(".contents nav button").filter({ hasText: title }).first().click();
  await page.locator(".ProseMirror h3").filter({ hasText: title }).locator(".section-pill").click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Selection");
  await expect(page.locator('[data-starter="revise"]')).toHaveText("Revise selection");
  await expect(page.locator('[data-starter="readiness"]')).toHaveText("Are my students ready for this lab?");
  const graph = page.locator(".live-flow");
  await expect(graph).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Live flow", exact: true });
  await toggle.click();
  await expect(graph).toContainText("Available here");
  await expect(graph).toContainText("Lab readiness");
  const ask = page.locator("#workspace-ask");
  await ask.fill("are student ready for this?");
  await expect(graph).toContainText("Preview");
  await expect(graph).toContainText("Lab readiness");
  await expect(page.locator(".desk-input")).toContainText("Open locally · Lab readiness");
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(1);
  await page.locator(".desk-send").click();
  await expect(graph).toContainText("Local");
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(12);
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-lab.png" });
  await graph.getByText("Earlier practice", { exact: true }).click();
  await expect(graph.locator(".live-detail")).toContainText(/associative table/i);
  await graph.getByLabel("Close step details").click();
  await graph.getByText("Expand ↗").click();
  const explorer = page.locator(".expanded.live-flow");
  const canvas = explorer.locator(".live-diagram");
  const detail = explorer.locator(".live-detail");
  await expect(canvas.locator(".react-flow__edge-path")).toHaveCount(19);
  await canvas.getByText("Earlier practice", { exact: true }).click();
  await expect(detail).toContainText("associative table");
  await expect(detail).toContainText("A mention can be incidental");
  await checkLegend(explorer);
  await expect(detail.locator(".lf-terms tbody tr").first()).toContainText("No match");
  await expect(detail.locator(".lf-terms .heading-cite").first()).toContainText("U2");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-expanded.png" });
  await detail.getByText("Technical details").click();
  await expect(detail).toContainText("findEarlierPractice");
  await canvas.getByText("Question interpretation").click();
  await expect(detail).toContainText("local readiness rule");
  await explorer.getByText("All capabilities", { exact: true }).click();
  await expect(canvas.locator(".lf-active")).toHaveCount(7);
  await canvas.getByText("Earlier practice", { exact: true }).click();
  await expect(detail).toContainText("associative table");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-all.png" });
  await explorer.getByText("Overview", { exact: true }).click();
  await expect(canvas.locator(".lf-category")).toHaveCount(8);
  await expect(canvas.locator(".lf-category .lf-peer")).toHaveCount(3);
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-overview.png", animations: "disabled" });
  await explorer.getByText("Overview", { exact: true }).click();
  await canvas.locator('[data-id="peer-graph"] button').click();
  await expect(detail).toContainText("Where did I introduce this idea?");
  await explorer.getByLabel("Find a capability").fill("concept load");
  await explorer.locator(".lf-results button").first().click();
  await expect(detail).toContainText("Am I introducing too much");
  await explorer.getByText("This request", { exact: true }).click();
  await expect(canvas.getByText("Question interpretation")).toBeVisible();
  await canvas.getByText("Ask a model about these findings", { exact: true }).click();
  await detail.getByRole("button", { name: /Review model access and findings/ }).click();
  await expect(page.locator(".desk-reader")).toHaveAttribute("open", "");
  expect(calls).toEqual([]);
  const desk = page.locator(".investigation");
  await desk.getByText("Review available material").click();
  await desk.getByLabel("Passage text").uncheck();
  const packet = page.waitForRequest("**/api/investigate");
  await desk.getByText("Ask about findings", { exact: true }).click();
  const body = (await packet).postDataJSON();
  expect(body.facts.map((f: { tool: string }) => f.tool)).not.toContain("inspectPassage");
  expect(body).not.toHaveProperty("check");
  await expect(graph).toContainText("Running");
  await expect(desk).toContainText("findPrerequisites → findEarlierPractice", { timeout: 12000 });
  await expect(graph).toContainText("Done · Read sequence");
  await expect(graph.getByText("Demo", { exact: true })).toHaveCount(3);
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(5);
  await expect(graph).not.toContainText("Definitions");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-reads.png" });
  await graph.getByText("Expand ↗").click();
  await expect(canvas.locator('[data-id="inspectPassage"]')).toContainText("Excluded");
  await expect(canvas.locator('[data-id="findDefinitions"]')).toContainText("Not requested");
  await expect(canvas.locator('[data-id="findEarlierPractice"]')).toContainText("Requested");
  await expect(canvas.getByText("Model answer", { exact: true })).toBeVisible();
  await explorer.getByText("Latest ↓").click();
  await expect(canvas.getByText("Model answer", { exact: true })).toBeInViewport();
  await expect(detail).toContainText("2 requested");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-combined.png", animations: "disabled" });
  await page.keyboard.press("Escape");
  await graph.getByText("Prerequisites", { exact: true }).click();
  await graph.getByText("Inspect exchange ↗").click();
  await expect(page.locator(".bs-list .bs-row.on")).toContainText("findPrerequisites");
  await page.getByText("‹ Back", { exact: true }).click();
  await expect(graph).toContainText("Done · Read sequence");
  await ask.fill("Where did they practice?");
  await page.locator(".desk-send").click();
  await expect(graph).toContainText("Local");
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(2);
  expect(calls).toHaveLength(1);
  await page.setViewportSize({ width: 760, height: 820 });
  await expect(graph.locator(".live-diagram")).toBeHidden();
  await expect(ask).toBeInViewport();
  await graph.getByText("Expand ↗").click();
  const expanded = page.locator(".expanded.live-flow");
  await expect(expanded.locator(".live-diagram")).toBeVisible();
  await expanded.getByText("Earlier practice", { exact: true }).click();
  await expect(expanded.locator(".live-detail")).toContainText(/associative table/i);
  await expanded.getByRole("button", { name: "Explore connections for foreign key" }).click();
  await expect(page.getByLabel("Find a concept")).toHaveValue("foreign key");
  expect(calls).toHaveLength(1);
  await toggle.click();
  await expect(graph).toHaveCount(0);
});

test("a free-form question shows a single direct call without invented checks", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  await page.getByRole("button", { name: "Live flow", exact: true }).click();
  const ask = page.locator("#workspace-ask");
  await ask.fill("How could I make this story more surprising?");
  const graph = page.locator(".live-flow");
  await expect(graph).toContainText("Conversation");
  await ask.press("Enter");
  await expect(graph).toContainText("Done · 1 model call", { timeout: 12000 });
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(1);
  await expect(graph).not.toContainText("Prerequisites");
});

test("dark overview opens a related tool only on demand and respects narrow screens", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/?doc=" + id);
  const ask = page.locator("#workspace-ask");
  await ask.fill("Are students ready for this lab?");
  await ask.press("Enter");
  await page.getByLabel("Task to check").selectOption({ label: "Test the curator's proposals" });
  await page.locator(".flow-toggle").click();
  await page.locator(".live-flow .live-caption button").click();
  const dialog = page.locator(".expanded.live-flow");
  await dialog.locator('[data-id="findEarlierPractice"] button').click();
  await expect(dialog.locator(".lf-terms")).toBeVisible();
  await checkLegend(dialog);
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-dark.png", animations: "disabled" });
  await dialog.getByText("All capabilities", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 800 });
  await dialog.getByText("Overview", { exact: true }).click();
  await dialog.getByLabel("Zoom out").click();
  await expect(dialog.locator(".lf-inspector")).toBeInViewport();
  await expect(dialog.locator(".lf-category")).toHaveCount(8);
  await expect(dialog.locator(".lf-legend .lf-key:visible")).toHaveCount(7);
  await expect(dialog.locator('[data-id="group-Passage text"]')).toHaveClass(/lf-text/);
  await expect(dialog.locator(".lf-legend .lf-topic")).toBeInViewport();
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-narrow.png", animations: "disabled" });
  await dialog.getByLabel("Find a capability").fill("Concept load");
  await dialog.locator(".lf-results button").first().click();
  await dialog.getByText("Open Concept load ↗").click();
  await expect(page.getByLabel("Concept load by section")).toBeVisible();
  await expect(page.locator(".workshop article h4")).toContainText("Test the curator");
});
