import { expect, test } from "@playwright/test";

test("the writing desk traces terms locally, previews edits and keeps the classic editor available", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?desk=1&doc=" + id);
  const main = page.locator(".ProseMirror").first();
  const aside = page.locator(".companion");
  const field = page.getByLabel("Ask Amanuensis", { exact: true });
  const shot = async (name: string) => {
    if (process.env.DESK_SHOT) await page.screenshot({ path: "/tmp/desk-" + name + ".png" });
  };
  await expect(main).toContainText("The courier");
  await expect(aside).toContainText("Review manuscript");
  await expect(page.getByText("Evidence map", { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByLabel("Find a passage")).toBeVisible();
  await shot("open");
  await page.getByLabel("Find a passage").fill("Put candidate keys on trial");
  await page.locator(".contents nav").getByText("Put candidate keys on trial").click();
  await expect(aside).toContainText("Put candidate keys on trial");
  await expect(aside.getByText("Follow this term →")).toBeVisible();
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
  await page.getByText("Course overview", { exact: false }).first().click();
  await expect(aside).toContainText("Select and defend a primary key");
  await aside.getByText("Show linked passages ↗").first().click();
  await expect(page.locator(".modal-body .react-flow__edge").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await aside.getByText("‹ Back to conversation").click();
  await aside.getByText("Review manuscript").click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Document");
  await field.press("Enter");
  await expect(aside).toContainText("One suggestion here.");
  await aside.getByText("New conversation").click();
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
  await aside.getByText("Apply revision").click();
  await expect(main).toContainText("The courier arrives.");
  await expect(main).not.toContainText("The courier is at the door.");
  await page.getByText("Classic", { exact: true }).click();
  await expect(page.getByRole("tab", { name: "Explore" })).toBeVisible();
  await expect(main).toContainText("The courier arrives.");
  expect(errors).toEqual([]);
});
