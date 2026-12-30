import { test, expect } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

test("fresh sample courses have independent coverage and a student-only SQLite kit", async ({ page, request }) => {
  await page.goto("/");
  const created = page.waitForResponse("**/api/samples/gallery");
  await page.getByRole("button", { name: "New sample course" }).click();
  const { id } = await (await created).json();
  await expect(page.locator(".ProseMirror").first()).toContainText("The courier is at the door");
  for (const label of ["U1 L1 Lab 1", "U1 L1 Form 1", "U4 L2 Sum 1"]) {
    await expect(page.locator(".section-pill span", { hasText: label })).toBeVisible();
  }
  const diagrams = page.locator(".ProseMirror img[src]");
  await expect(diagrams).toHaveCount(3);
  for (const diagram of await diagrams.all()) {
    await diagram.scrollIntoViewIfNeeded();
    await expect.poll(() => diagram.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByRole("button", { name: "Trace", exact: true }).click();
  await expect(page.locator(".workshop")).toContainText("8 of 8 linked at all four stages");
  const another = await (await request.post("/api/samples/gallery", { data: {} })).json();
  expect(another.id).toBe(id + "-2");
  for (const doc of [id, another.id]) {
    const desk = await (await request.post("/api/workshop/" + doc, { data: { op: "inspect" } })).json();
    expect(desk.links).toHaveLength(48);
    expect(desk.checkpoint).toBeTruthy();
  }
  const kit = unzipSync(await (await request.get("/api/samples/gallery/kit")).body());
  expect(Object.keys(kit).sort()).toEqual(["course.md", "gallery.sql", "gallery.sqlite", "tour.sql", "tour.txt", "workbook.sql"]);
  const student = strFromU8(kit["course.md"]);
  expect(student).not.toMatch(/Instructor notes|instructor\/loan|\{\{totalHours\}\}/);
  expect(student).toContain("U1 L1 Lab 1");
  expect(student).toContain("U4 L2 Sum 1");
  expect(student.match(/^### /gm)).toHaveLength(8);
  expect(student.match(/^erDiagram/gm)).toHaveLength(3);
  expect(strFromU8(kit["gallery.sqlite"].slice(0, 15))).toBe("SQLite format 3");
});
