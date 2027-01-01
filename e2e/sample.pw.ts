import {openTool} from "./openTool";
import { test, expect } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

test("fresh sample courses have independent coverage and a student-only SQLite kit", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.locator(".book-switch").click();
  const created = page.waitForResponse("**/api/samples/gallery");
  await page.getByRole("button", { name: "New sample course" }).click();
  const { id } = await (await created).json();
  await expect(page.locator(".ProseMirror").first()).toContainText("The courier is at the door");
  for (const label of ["U1 L1 Lab 1", "U1 L1 Form 1", "U4 L2 Sum 1"]) {
    await expect(page.locator(".section-pill span", { hasText: label })).toBeVisible();
  }
  const exercise = page.locator(".ProseMirror h3").filter({ hasText: "A proposed shortcut" });
  await expect(exercise.locator(".section-pill")).toHaveText("U1 L1 Exercise 1");
  await page.emulateMedia({ media: "print" });
  await expect(exercise.locator(".section-pill")).toBeHidden();
  expect(await exercise.evaluate((el) => getComputedStyle(el, "::before").content)).toContain("Exercise 1.1.1:");
  await page.emulateMedia({ media: "screen" });
  const editor = page.locator(".ProseMirror").first();
  await expect(editor.locator("h1")).toHaveCount(7);
  await expect(editor.locator("h2")).toHaveCount(8);
  await expect(editor.locator("h3")).toHaveCount(56);
  await expect(editor.locator("h4")).toHaveCount(0);
  const pills = page.locator(".ProseMirror .section-pill");
  await expect(pills.first()).toHaveText("Prologue");
  await expect(pills.nth(1)).toHaveText("Orientation");
  await expect(pills.nth(2)).toHaveText("Unit 1");
  for (const [label, tone] of [
    ["Prologue", "supplement"],
    ["Unit 1", "structure"],
    ["U1 L1 Lab 1", "practice"],
    ["U1 L1 Form 1", "assessment"],
    ["Instructor Note", "instructor"],
  ]) {
    await expect(pills.filter({ hasText: label }).first()).toHaveAttribute("data-section-tone", tone);
  }
  await pills.first().click();
  const selection = await page.evaluate(() => window.getSelection()?.toString());
  expect(selection).toContain("The courier is at the door");
  expect(selection).not.toContain("Field kit");
  await pills.first().click();
  await pills.first().click({ button: "right" });
  await page.getByLabel("Heading role").selectOption("custom");
  await page.getByLabel("Custom role").fill("Opening Scene");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/docs/" + id) && r.request().method() === "PUT");
  await page.getByRole("button", { name: "Apply role" }).click();
  await expect(pills.first()).toHaveText("Opening Scene");
  await saved;
  await page.reload();
  await expect(pills.first()).toHaveText("Opening Scene");
  await expect(pills.nth(2)).toHaveText("Unit 1");
  const diagrams = page.locator(".ProseMirror img[src]");
  await expect(diagrams).toHaveCount(3);
  for (const diagram of await diagrams.all()) {
    await diagram.scrollIntoViewIfNeeded();
    await expect.poll(() => diagram.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await openTool(page,"Outcomes");
  await expect(page.locator(".workshop")).toContainText("8 of 8 linked at all four stages");
  await openTool(page,"Learner");
  await expect(page.getByLabel("Stop after section")).toContainText("Opening Scene");
  const another = await (await request.post("/api/samples/gallery", { data: {} })).json();
  // Earlier tests may already have created copies in this isolated library.
  const copy = Number(id.match(/-(\d+)$/)?.[1] ?? 1);
  expect(another.id).toBe("relational-database-design-" + (copy + 1));
  for (const doc of [id, another.id]) {
    const desk = await (await request.post("/api/workshop/" + doc, { data: { op: "inspect" } })).json();
    expect(desk.links).toHaveLength(48);
    expect(desk.checkpoint).toBeTruthy();
  }
  const kit = unzipSync(await (await request.get("/api/samples/gallery/kit")).body());
  expect(Object.keys(kit).sort()).toEqual([
    "course.md",
    "gallery.sql",
    "gallery.sqlite",
    "tour.sql",
    "tour.txt",
    "workbook.sql",
  ]);
  const student = strFromU8(kit["course.md"]);
  expect(student).not.toMatch(/Instructor notes|instructor\/loan|\{\{totalHours\}\}/);
  expect(student).toContain("Prologue: Two prints called Low Tide");
  expect(student).toContain("Lab 1.1.1: Resolve the packing slip");
  expect(student).toContain("Exercise 1.1.1: A proposed shortcut");
  expect(student).toContain("Sum 4.2.1:");
  expect(student.match(/^# /gm)).toHaveLength(7);
  expect(student.match(/^## Lesson /gm)).toHaveLength(8);
  expect(student.match(/^### /gm)).toHaveLength(48);
  expect(student.match(/^erDiagram/gm)).toHaveLength(3);
  expect(strFromU8(kit["gallery.sqlite"].slice(0, 15))).toBe("SQLite format 3");
});

test("Preview and its printable document use dotted activity numbers", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Activity numbers", mode: "curriculum" } })
  ).json();
  const markdown =
    "---\ntitle: Activity numbers\nmode: curriculum\ncurriculum-level: course\n---\n\n# Unit content {.unit}\n\n## Keys {.lesson}\n\n### Identify {.exercise}\n\n### Build {.lab}\n\n### Check {.assessment .formative}\n\n### Submit {.assessment .summative}";
  await request.put("/api/docs/" + id, { data: { markdown } });
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  await expect(page.locator(".section-pill").last()).toHaveText("U1 L1 Sum 1");
  await page.getByRole("tab", { name: "Preview" }).click();
  const body = page.frameLocator('iframe[title="The finished document"]').locator("body");
  for (const label of ["Exercise 1.1.1: Identify", "Lab 1.1.1: Build", "Form 1.1.1: Check", "Sum 1.1.1: Submit"])
    await expect(body).toContainText(label);
  await expect(body.locator("h1").filter({ hasText: "Unit 1: Unit content" })).toHaveCount(1);
  await expect(body.locator("h2").filter({ hasText: "Lesson 1.1: Keys" })).toHaveCount(1);
  await expect(body.locator("h3").filter({ hasText: "Exercise 1.1.1: Identify" })).toHaveCount(1);
  await expect(body).not.toContainText("U1 L1");
  await page.emulateMedia({ media: "print" });
  await expect(body).toContainText("Exercise 1.1.1: Identify");
});

test("the immediate parts of a curriculum document start at H1", async ({ request }) => {
  for (const [level, kind] of [
    ["course", "unit"],
    ["unit", "lesson"],
    ["lesson", "topic"],
  ]) {
    const context = {
      title: "Design",
      mode: "curriculum",
      level,
      purpose: "",
      audience: "",
      styleNotes: "",
      outline: [],
    };
    const response = await request.post("/api/outline", { data: { context, action: "propose", markdown: "" } });
    expect(response.ok()).toBeTruthy();
    const { sections } = await response.json();
    expect(sections).toContainEqual(expect.objectContaining({ level: 1, kind }));
  }
});
