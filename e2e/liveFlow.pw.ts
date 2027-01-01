import { browseTools } from "./openTool";
import { test, expect, type Locator } from "@playwright/test";

async function checkCardLayout(dialog: Locator) {
  const problems = await dialog.locator(".react-flow__node button").evaluateAll((cards) => {
    const widths = new Map<string, number>();
    return cards.flatMap((card) => {
      const rect = card.getBoundingClientRect();
      const icon = card.querySelector(".lf-badge")!.getBoundingClientRect();
      const row = card.closest(".lf-category")
        ? "categories"
        : card.closest('[data-id="answer"]')
          ? "main"
          : String(Math.round(rect.top));
      const width = widths.get(row);
      widths.set(row, rect.width);
      const collision = Array.from(card.querySelectorAll("small,span")).some((el) => {
        const text = el.getBoundingClientRect();
        return text.right > icon.left && text.top < icon.bottom && text.bottom > icon.top;
      });
      return collision || icon.right > rect.right + 1 || (width && Math.abs(width - rect.width) > 1)
        ? [card.textContent]
        : [];
    });
  });
  expect(problems).toEqual([]);
}

async function checkLegend(dialog: Locator) {
  const legend = dialog.getByRole("group", { name: "Graph legend" });
  const sizes = await legend.locator(".lf-key").evaluateAll((keys) =>
    keys.map((key) => {
      const style = getComputedStyle(key, "::before");
      return [style.width, style.height, style.boxSizing, style.padding].join(" ");
    }),
  );
  expect(new Set(sizes).size).toBe(1);
  await checkCardLayout(dialog);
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
  await expect(graph.getByText("Concept load", { exact: true })).toBeInViewport({ ratio: 0.98 });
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
  const legend = explorer.getByRole("group", { name: "Graph legend" });
  const analysis = legend.getByRole("button", { name: "Analysis", exact: true });
  await expect(analysis).toHaveAttribute("aria-current", "true");
  await expect(legend.getByRole("button", { name: "Local code" })).toHaveAttribute("aria-current", "true");
  await analysis.click();
  await expect(canvas.locator(".lf-hit")).toHaveCount(6);
  await expect(explorer.locator(".lf-report")).toContainText("6 cards selected");
  await canvas.locator('[data-id="optional"] button').click();
  await expect(legend.getByRole("button", { name: "Model", exact: true })).toHaveAttribute("aria-current", "true");
  const optional = legend.getByRole("button", { name: "Optional AI" });
  await expect(optional).toHaveAttribute("aria-current", "true");
  await expect(analysis).toHaveAttribute("aria-pressed", "true");
  await optional.click();
  await expect(canvas.locator(".lf-hit")).toHaveCount(await canvas.locator(".lf-badge-optional").count());
  await optional.click();
  await expect(canvas.locator(".lf-hit")).toHaveCount(0);
  await canvas.getByText("Earlier practice", { exact: true }).click();
  const ai = explorer.getByRole("button", { name: "Show AI involvement" });
  await ai.click();
  await expect(explorer.locator(".lf-report")).toContainText("No model calls recorded");
  await expect(
    canvas.locator('[data-id="tool"] .lf-muted').getByRole("img", { name: "Local code" }),
  ).toBeVisible();
  await expect(canvas.locator('[data-id="optional"]').getByRole("img", { name: "Optional AI" })).toBeVisible();
  await expect(canvas.locator(".lf-emphasis")).toHaveCount(0);
  await ai.click();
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
  await expect(canvas.locator(".lf-category .lf-badge")).toHaveCount(51);
  await checkCardLayout(explorer);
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
  await canvas.getByText("Demo", { exact: true }).last().click();
  await expect(detail).toContainText("Simulated locally");
  await ai.click();
  await expect(explorer.locator(".lf-report")).toContainText("No model calls recorded · 3 demo");
  await detail.getByText("Inputs and output").click();
  await expect(detail.locator("pre").first()).toContainText("are student ready for this?");
  await expect(detail.locator("pre").last()).not.toBeEmpty();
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
  await expect(graph).toContainText("Done · 1 demo call", { timeout: 12000 });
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
  await checkCardLayout(dialog);
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-narrow.png", animations: "disabled" });
  await dialog.getByLabel("Find a capability").fill("Concept load");
  await dialog.locator(".lf-results button").first().click();
  await dialog.getByText("Open Concept load ↗").click();
  await expect(page.getByLabel("Concept load by section")).toBeVisible();
  await expect(page.locator(".workshop article h4")).toContainText("Test the curator");
});

test("Browse all tools opens the full map and preserves the list search", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  await browseTools(page);
  const search = page.getByLabel("Search tools");
  await page.locator(".tool-categories").getByText("Teach", { exact: true }).click();
  await expect(page.locator(".desk-finder")).toContainText("Local code · optional AI");
  if (process.env.FLOW_SHOTS)
    await page
      .locator(".modal:has(.desk-finder)")
      .screenshot({ path: "/tmp/am-teach.png", animations: "disabled" });
  await search.fill("Lab readiness");
  await page.getByText("View as map", { exact: true }).click();
  await expect(page.locator(".lf-category button")).toHaveCount(51);
  await expect(page.locator(".lf-report")).toContainText("51 of 51");
  await expect(page.locator(".lf-inspector")).toContainText("Readiness and all six");
  const legend = page.getByRole("group", { name: "Graph legend" });
  await legend.getByRole("button", { name: "Tool", exact: true }).click();
  await expect(page.locator(".lf-category .lf-hit")).toHaveCount(51);
  const symbols = new Set<string | null>();
  for (const name of ["AI task", "Optional AI", "AI & web"]) {
    const key = legend.getByRole("button", { name, exact: true });
    symbols.add(await key.locator("path").getAttribute("d"));
    await key.click();
    await expect(key).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".lf-category .lf-hit")).toHaveCount(
      await page.locator('.lf-category [aria-label="' + name + '"]').count(),
    );
  }
  expect(symbols.size).toBe(3);
  await page.locator(".lf-category .lf-hit").first().click();
  await expect(legend.getByRole("button", { name: "AI & web" })).toHaveAttribute("aria-current", "true");
  await expect(legend.getByRole("button", { name: "Tool", exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByText("Clear selection", { exact: true }).click();
  await expect(page.locator(".lf-hit")).toHaveCount(0);
  await page.getByText("Show AI involvement").click();
  await expect(page.locator(".lf-category .lf-emphasis").first()).toBeVisible();
  await expect(page.locator(".lf-category .lf-muted").first()).toBeVisible();
  await page.getByText("‹ View as list").click();
  await expect(search).toHaveValue("Lab readiness");
  await search.fill("");
  await expect(page.locator(".tool-group strong")).toHaveText("Teach");
  await expect(page.locator(".live-flow")).toHaveCount(0);
});

test("Browse all tools explains the smaller non-course map", async ({ page, request }) => {
  const docs: { id: string; title: string }[] = await (await request.get("/api/docs")).json();
  const doc = docs.find((d) => d.title === "Evidence trial")!;
  await page.goto("/?doc=" + doc.id);
  await browseTools(page);
  await page.getByText("View as map", { exact: true }).click();
  await expect(page.locator(".lf-category button")).toHaveCount(39);
  await expect(page.locator(".lf-report")).toContainText("39 of 51 tools available. Course-only tools hidden.");
  await expect(page.locator(".lf-category").getByText("Lab readiness")).toHaveCount(0);
  await page.getByLabel("Find a capability").fill("Lab readiness");
  await expect(page.locator(".lf-results")).toHaveText("No matching tools");
});

test("Explore connections separates local analysis from the configured writer and recovers missing settings", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  let loading = true;
  let reachable = false;
  await page.route("**/api/backends/status", (route) =>
    route.fulfill({
      json: [
        {
          id: "local",
          ok: reachable,
          models: reachable ? ["controlled"] : [],
          detail: reachable ? "Connected" : "Ollama unreachable",
          nativeWeb: false,
        },
      ],
    }),
  );
  await page.route("**/api/settings", async (route) => {
    if (loading) {
      loading = false;
      return route.fulfill({ status: 503, json: { error: "Settings not loaded" } });
    }
    const settings = await (await route.fetch()).json();
    settings.roles.writer = "local";
    await route.fulfill({ json: settings });
  });
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(chat|investigate|transform|compose)$/.test(r.url())) calls.push(r.url());
  });
  await page.goto("/?doc=" + id);
  const button = page.locator(".privacy-switch");
  await expect(button).toContainText("Settings unavailable");
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Model access" });
  await dialog.getByText("Retry settings").click();
  await expect(dialog).toContainText("controlled");
  await expect(button).toContainText("AI unavailable");
  await expect(dialog).toContainText("Ollama unreachable");
  reachable = true;
  await dialog.getByText("Check connections").click();
  await expect(dialog).toContainText("Reachable");
  await dialog.getByText("Done", { exact: true }).click();
  await expect(button).toContainText("Confirm AI");
  await browseTools(page);
  await page.getByLabel("Search tools").fill("Explore connections");
  await page.getByText("View as map").click();
  const detail = page.locator(".lf-inspector");
  await expect(detail).toContainText("Explore connections");
  await expect(detail).toContainText("Fixture · controlled");
  await expect(detail).toContainText("Confirmation needed");
  const key = page.locator(".lf-legend").getByRole("button", { name: "Local AI" });
  await expect(key).toHaveAttribute("aria-current", "true");
  await key.click();
  await expect(page.locator(".lf-report")).toContainText("Configured for Local AI");
  await expect(page.locator(".lf-category .lf-hit").getByText("Explore connections")).toBeVisible();
  await detail.getByText("Review model access").click();
  await dialog.getByText(/I control this model/).click();
  await dialog.getByText("Done", { exact: true }).click();
  await expect(detail).toContainText("Confirmed in this tab");
  await detail.getByText("Technical details").click();
  await expect(detail.getByText("findDefinitions", { exact: true })).toBeVisible();
  await expect(detail.getByText("findAffectedPassages", { exact: true })).toBeVisible();
  await expect(detail).toContainText("POST /api/investigate");
  await expect(detail.getByText("Local analysis", { exact: true })).toBeInViewport();
  if (process.env.FLOW_SHOTS) await detail.screenshot({ path: "/tmp/am-inspector.png" });
  expect(calls).toEqual([]);
  await page.reload();
  await expect(button).toContainText("Confirm AI");
});
