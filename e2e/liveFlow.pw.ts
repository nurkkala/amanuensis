import { test, expect } from "@playwright/test";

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
  await expect(page.locator(".expanded.live-flow .react-flow__edge-path")).toHaveCount(12);
  await page.keyboard.press("Escape");
  expect(calls).toEqual([]);
  const desk = page.locator(".investigation");
  await desk.getByText("Ask a model about these findings").click();
  await desk.getByText("Ask about findings", { exact: true }).click();
  await expect(graph).toContainText("Running");
  await expect(desk).toContainText("findPrerequisites → findEarlierPractice", { timeout: 12000 });
  await expect(graph).toContainText("Done · Read sequence");
  await expect(graph.getByText("Demo", { exact: true })).toHaveCount(3);
  await expect(graph.locator(".react-flow__edge-path[marker-end]")).toHaveCount(5);
  await expect(graph).not.toContainText("Definitions");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-reads.png" });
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
  await page.keyboard.press("Escape");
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
