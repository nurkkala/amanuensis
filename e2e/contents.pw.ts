import { expect, test } from "@playwright/test";

test("Contents overlays Write, closes after a jump and only remembers a deliberate pin", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.addInitScript(() => localStorage.setItem("am-desk-sidebar", "1"));
  await page.goto("/?doc=" + id);
  const toggle = page.locator(".contents-toggle");
  const drawer = page.locator("#desk-contents");
  const manuscript = page.locator(".main");
  const location = page.locator(".current-location");
  const search = page.getByLabel("Find a passage");
  const pin = page.getByRole("button", { name: "Pin contents", exact: true });
  const grip = page.getByRole("separator", { name: "Width of contents" });
  const lab = "Test the curator";
  await expect(page.locator(".ProseMirror").first()).toContainText("The courier");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const width = async () => (await manuscript.boundingBox())!.width;
  const original = await width();
  await toggle.click();
  await expect(search).toBeFocused();
  expect(await width()).toBe(original);
  await expect(grip).toHaveCount(0);
  if (process.env.DRAWER_SHOTS) await page.screenshot({ path: "/tmp/contents-open.png" });
  await search.fill(lab);
  await drawer.locator("nav button").filter({ hasText: lab }).click();
  await expect(drawer).toHaveCount(0);
  await expect(location.locator("strong")).toHaveText("U2 L2 Lab 1");
  await expect(location).toContainText(lab);
  await expect(page.locator(".ProseMirror h3").filter({ hasText: lab })).toBeInViewport();
  if (process.env.DRAWER_SHOTS) await page.screenshot({ path: "/tmp/contents-jump.png" });
  await location.click();
  await expect(drawer.locator('[aria-current="location"]')).toContainText(lab);
  await page.keyboard.press("Escape");
  await expect(location).toBeFocused();
  await page.keyboard.press("ControlOrMeta+\\");
  await expect(pin).toBeVisible();
  await page.locator(".contents-shade").click({ position: { x: 600, y: 80 } });
  await expect(drawer).toHaveCount(0);
  await toggle.click();
  await page.reload();
  await expect(location).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await toggle.click();
  await pin.click();
  await expect(grip).toBeVisible();
  expect(await width()).toBeLessThan(original);
  await search.fill("Resolve the packing slip");
  await drawer.locator("nav button").filter({ hasText: "Resolve the packing slip" }).click();
  await expect(location.locator("strong")).toHaveText("U1 L1 Lab 1");
  await expect(drawer).toBeVisible();
  await page.reload();
  await expect(grip).toBeVisible();
  await page.setViewportSize({ width: 760, height: 880 });
  await expect(drawer).toHaveCount(0);
  await toggle.click();
  await expect(search).toBeVisible();
  await expect(page.locator(".contents-pin")).toHaveCount(0);
  await drawer.getByRole("button", { name: "Close contents" }).click();
  await page.setViewportSize({ width: 1440, height: 940 });
  await expect(grip).toBeVisible();
  await drawer.getByRole("button", { name: "Unpin contents" }).click();
  await expect(search).toBeFocused();
  await expect(grip).toHaveCount(0);
  await page.reload();
  await expect(location).toBeVisible();
  await expect(drawer).toHaveCount(0);
});

test("Contents and Write agree on the text and color of every heading pill", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  const editor = page.locator(".ProseMirror").first();
  await expect(editor.locator(".section-pill")).toHaveCount(71);
  await page.locator(".contents-toggle").click();
  const drawer = page.locator("#desk-contents");
  await drawer.locator(".contents-pin").click();
  const grip = page.getByRole("separator", { name: "Width of contents" });
  for (let i = 0; i < 5; i++) await grip.press("ArrowLeft");
  const collapsed = drawer.locator('.fold[aria-expanded="false"]');
  while (await collapsed.count()) await collapsed.first().click();
  await page.mouse.move(700, 200);
  const pills = drawer.locator(".location-pill");
  await expect(pills).toHaveCount(71);
  const compare = async () => {
    const values = await page.evaluate(() => {
      function read(pill: Element) {
        const style = getComputedStyle(pill);
        return [pill.textContent, style.color, style.backgroundColor, style.boxShadow, style.borderRadius];
      }
      const nav = document.querySelector(".contents nav")!;
      return {
        contents: Array.from(nav.querySelectorAll(".location-pill"), read),
        write: Array.from(document.querySelectorAll(".ProseMirror .section-pill span"), read),
        overflow: nav.scrollWidth - nav.clientWidth,
        wrapped: Array.from(nav.querySelectorAll(".location-pill"))
          .filter((pill) => pill.getBoundingClientRect().height > 24)
          .map((pill) => pill.textContent),
      };
    });
    expect(values.contents).toEqual(values.write);
    expect(values.overflow).toBe(0);
    expect(values.wrapped).toEqual([]);
  };
  await compare();
  const lab = drawer.getByText("U1 L1 Lab 1", { exact: true });
  await lab.click();
  await expect(page.locator(".current-location strong")).toHaveAttribute("data-section-tone", "practice");
  await page.mouse.move(700, 200);
  if (process.env.DRAWER_SHOTS) await page.screenshot({ path: "/tmp/contents-pinned.png" });
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  await compare();
  await page.getByLabel("Find a passage").fill("U1 L1 Form 1");
  await expect(pills).toHaveCount(1);
  await expect(pills).toHaveAttribute("data-section-tone", "assessment");
  await pills.click();
  await expect(page.locator(".current-location strong")).toHaveText("U1 L1 Form 1");
});

test("Documents remains keyboard accessible inside the temporary drawer", async ({ page, request }) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  await page.goto("/?doc=" + id);
  await page.locator(".contents-toggle").click();
  await page.locator(".book-switch").click();
  await page.locator(".doc-open[aria-current=page]").press("Enter");
  await expect(page.locator("#desk-contents")).toHaveCount(0);
  await page.locator(".contents-toggle").click();
  await page.locator(".book-switch").click();
  await page.locator(".doc-open").filter({ hasText: "Evidence trial" }).first().press("Enter");
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput");
  await expect(page.locator("#desk-contents")).toHaveCount(0);
});
