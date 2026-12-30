import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("follow a concept from Explore into Atlas and back to the definition", async ({ page, request }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Concept graph", mode: "curriculum" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown: readFileSync("examples/relational-design/course.md", "utf8") } });
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/?classic=1");
  const editor = page.locator(".ProseMirror").first();
  await expect(editor).toContainText("The courier");
  await expect(editor.locator("h1").first().locator(".heading-label")).toHaveCount(0);
  await editor.locator("p").filter({ hasText: "Primary key means" }).first().click();
  await page.getByRole("tab", { name: "Explore", exact: true }).click();
  const side = page.locator(".desk-content .atlas");
  await side.getByLabel("Find concept").fill("key");
  await expect(side).toContainText("No standalone definition");
  const arrow = ".react-flow__edge-path[marker-end]";
  await expect(side.locator(arrow).first()).toHaveAttribute("d", /^M.+C/);

  await side.getByText("Expand in Atlas").click();
  const wide = page.locator(".workshop .atlas");
  await expect(wide.locator(arrow)).toHaveCount(4);

  await wide.locator(".atlas-map").getByRole("button", { name: "foreign key", exact: true }).click();
  await expect(wide).toContainText("a column or group of columns");
  await wide.getByRole("button", { name: "Impact", exact: true }).click();
  await expect(wide.locator(".atlas-map")).toContainText("transaction");
  await expect(wide.locator(arrow).first()).toBeVisible();
  if (process.env.ATLAS_GUIDE) await wide.locator(".atlas-map").screenshot({ path: "docs/images/atlas-impact.png" });
  await wide.getByRole("button", { name: "Passages", exact: true }).click();
  await expect(wide.locator(".atlas-map")).toContainText("Defines");

  await wide.getByRole("button", { name: "Open in Write", exact: true }).first().click();
  await expect(page.locator(".workshop")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("h3")?.textContent))
    .toContain("Which table carries the reference");
});

test("follow a definition across local documents", async ({ page, request }) => {
  const docs = [];
  for (const [title, body] of [
    ["Primer", "Use a quasiparticle."],
    ["Glossary", "Quasiparticle means a collective excitation."],
  ]) {
    const { id } = await (await request.post("/api/docs", { data: { title, mode: "technical" } })).json();
    await request.put("/api/docs/" + id, {
      data: { markdown: "---\ntitle: " + title + "\nmode: technical\n---\n\n# " + title + "\n\n" + body },
    });
    docs.push(id);
  }
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), docs[0]);
  await page.goto("/?classic=1");
  await expect(page.locator(".ProseMirror").first()).toContainText("Use a quasiparticle");
  await page.getByRole("button", { name: "Trace", exact: true }).click();
  await page.locator(".workshop").getByRole("button", { name: "Atlas", exact: true }).click();
  await page.getByRole("button", { name: "Index library", exact: true }).click();
  const wide = page.locator(".workshop .atlas");
  await expect(wide).toContainText("Library connections");
  await wide.getByLabel("Find concept").fill("quasiparticle");
  await expect(wide.locator(".atlas-map")).toContainText("Uses");
  await wide.getByRole("button", { name: "Open in Write", exact: true }).first().click();
  await expect(page.locator(".ProseMirror").first()).toContainText("collective excitation");
  await expect
    .poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("h1")?.textContent))
    .toContain("Glossary");
});
