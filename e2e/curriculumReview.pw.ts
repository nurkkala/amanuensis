import { test, expect } from "@playwright/test";

test("course tools preview student reading, reasoning and practice load", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  let sent;
  await page.route("**/api/compose", (r) => {
    sent = r.request().postDataJSON();
    return r.fulfill({ json: { markdown: "I cannot find the packing slip." } });
  });
  for (const query of ["concept load", "assessment quality", "curriculum debugger", "simulate this lab"]) {
    await page.goto("/?doc=" + id);
    const field = page.getByLabel("Ask Amanuensis", { exact: true });
    await field.fill(query);
    await field.press("Enter");
    const ui = page.locator(".production");
    if (query === "concept load") {
      await ui.locator(".load-map button").nth(5).click();
      await expect(ui).toContainText("Still waiting");
    } else if (query === "assessment quality") {
      await expect(ui).toContainText("Expected · Evaluate");
      await expect(ui).toContainText("Requested ·");
    } else if (query === "curriculum debugger") {
      await expect(ui).toContainText("checks need attention");
    } else {
      await ui
        .locator("select")
        .last()
        .selectOption({ label: "From records to relations › Two artists, one name › Resolve the packing slip" });
      expect(sent).toBeUndefined();
      await ui.getByText("Try lab", { exact: true }).click();
      await expect(ui).toContainText("I cannot find");
      expect(sent).toMatchObject({ operation: "attempt", source: expect.stringContaining("Resolve the packing slip") });
      expect(sent).not.toHaveProperty("context");
      expect(JSON.stringify(sent)).not.toMatch(/lucky sample|Instructor notes|decomposition/i);
    }
  }
});
test("dragging a lesson changes warnings only in the what-if preview", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const input = page.getByLabel("Ask Amanuensis", { exact: true });
  await input.fill("what-if planning");
  await input.press("Enter");
  const graph = page.getByLabel("Lesson sequence", { exact: true });
  const nodes = graph.locator(".react-flow__node");
  // Vertical SVG paths have zero bounding-box width even when painted.
  const arrow = graph.locator(".react-flow__edge-path").first();
  await expect(arrow).toHaveAttribute("marker-end", /url/);
  await expect.poll(() => arrow.evaluate((p) => (p as SVGPathElement).getTotalLength())).toBeGreaterThan(5);
  await expect(arrow).toHaveCSS("stroke", "rgb(39, 118, 117)");
  const one = nodes.filter({ hasText: "Two artists, one name" }),
    two = nodes.filter({ hasText: "Give every fact a home" });
  await graph.getByRole("combobox").selectOption({ label: "Give every fact a home" });
  await expect(graph.locator("details")).toContainText("grain, primary key");
  await graph.getByRole("combobox").selectOption({ label: "All lessons" });
  await graph.scrollIntoViewIfNeeded();
  await two.dragTo(one, { steps: 15 });
  await expect(graph.getByText("Undo move")).toBeVisible();
  await expect(graph).toContainText("New ·");
  const reversed = graph.locator(".react-flow__edge[aria-label*='grain, primary key'] .react-flow__edge-path");
  await expect(reversed).toHaveCSS("stroke", "rgb(189, 67, 47)");
  await expect
    .poll(() =>
      reversed.evaluate((el) => {
        const p = el as SVGPathElement;
        return p.getPointAtLength(p.getTotalLength()).y - p.getPointAtLength(0).y;
      }),
    )
    .toBeLessThan(0);
  await graph.getByText("Undo move").click();
  await expect(graph).toContainText("0 new");
});
