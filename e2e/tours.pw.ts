import { test, expect } from "@playwright/test";
import { tours } from "../src/training/catalog";

for (const tour of tours) {
  test("guided tour · " + tour.id, async ({ page, request }) => {
    const requests: string[] = [];
    const errors: string[] = [];
    page.on("request", (r) => {
      if (r.frame() !== page.mainFrame() && new URL(r.url()).pathname.startsWith("/api/")) requests.push(r.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const docs: { id: string; title: string }[] = await (await request.get("/api/docs")).json();
    const { id } = docs.find((d) => d.title === "Evidence trial")!;
    await page.goto("/?doc=" + id);
    await expect(page.locator(".ProseMirror").first()).toContainText("Throughput");
    const original = await page.locator(".ProseMirror").first().innerText();
    await page.getByRole("button", { name: "Help", exact: true }).click();
    await page.getByRole("button", { name: "Guided tours", exact: true }).click();
    const menu = page.locator(".tour-menu");
    await menu.getByRole("button", { name: tour.group, exact: true }).click();
    const item = menu.locator("li").filter({ hasText: tour.title });
    await expect(item).toContainText("New");
    if (process.env.TOUR_SHOTS && tour.id === "desk") await page.screenshot({ path: "/tmp/tour-menu.png" });
    await item.getByRole("button").first().click();
    const player = page.locator(".tours.playing");
    expect(tour.steps[0].actions).toHaveLength(0);
    expect(tour.steps.slice(1).every((s) => s.preview.trim())).toBe(true);
    await expect(player.getByRole("progressbar")).toHaveCount(0);
    await expect(player.getByText("Autoplay", { exact: true })).toBeVisible();
    for (const [i, step] of tour.steps.entries()) {
      const advance = player.getByRole("button", {
        name: i === tour.steps.length - 1 ? "Finish" : "Next",
        exact: true,
      });
      await expect(advance)
        .toBeEnabled({ timeout: 13000 })
        .catch(async (e) => {
          console.log(errors, await player.locator(".tour-caption").innerText());
          const frame = page.frames()[1];
          if (frame) console.log((await frame.locator("body").innerText()).slice(-550));
          throw e;
        });
      await expect(player.locator("h3")).toHaveText(step.title);
      if (i < tour.steps.length - 1)
        await expect(player.locator(".tour-next")).toContainText(tour.steps[i + 1].preview);
      await expect(player.locator(".tour-ring")).toBeVisible();
      await expect(page.frameLocator("iframe[data-am-training]").locator(".status-error")).toHaveCount(0);
      if (process.env.TOUR_SHOTS) {
        await page.waitForTimeout(320);
        await page.screenshot({ path: "/tmp/tour-" + tour.id + "-" + i + ".png" });
      }
      await advance.click();
    }
    await player.getByRole("button", { name: "Choose another tour" }).click();
    await expect(item).toContainText("Seen");
    if (tour.id === "desk") {
      await page.reload();
      await page.getByRole("button", { name: "Help", exact: true }).click();
      await page.getByRole("button", { name: "Guided tours", exact: true }).click();
      await expect(item).toContainText("Replay");
    }
    await page.keyboard.press("Escape");
    await expect(page.locator(".tours")).toHaveCount(0);
    expect(await page.locator(".ProseMirror").first().innerText()).toBe(original);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("Help opens both local HTML manuals with working navigation and illustrations", async ({ page }) => {
  await page.goto("/");
  const help = page.getByRole("button", { name: "Help", exact: true });
  await help.click();
  await page.getByRole("button", { name: "User guide", exact: true }).click();
  const dialog = page.locator("dialog.manual");
  await expect(dialog.getByRole("button", { name: "Theory of Operation", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 1 }).first()).toContainText("Amanuensis user guide");
  await dialog.locator("article a[href='#manual-the-writing-desk']").first().click();
  await expect(dialog.locator("#manual-the-writing-desk")).toBeInViewport();
  await expect
    .poll(() =>
      dialog
        .locator("img")
        .evaluateAll((nodes) => nodes.filter((n) => (n as HTMLImageElement).naturalWidth > 0).length),
    )
    .toBeGreaterThan(0);
  if (process.env.TOUR_SHOTS) await page.screenshot({ path: "/tmp/tour-guide.png" });
  await page.keyboard.press("Escape");
  await help.click();
  await page.getByRole("button", { name: "Theory of Operation", exact: true }).click();
  await expect(dialog.locator("article h1")).toContainText("Theory of Operation");
  await dialog.locator("nav").getByText("What runs where").click();
  await expect(dialog.locator("#manual-what-runs-where")).toBeInViewport();
  await expect
    .poll(() =>
      dialog
        .locator("img")
        .evaluateAll((nodes) => nodes.filter((n) => (n as HTMLImageElement).naturalWidth > 0).length),
    )
    .toBeGreaterThan(8);
  if (process.env.TOUR_SHOTS) await page.screenshot({ path: "/tmp/tour-theory.png" });
  await dialog.getByRole("button", { name: "User guide" }).click();
  await expect(dialog.locator("article h1").first()).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 780 });
  await dialog.getByLabel("Jump to section").selectOption({ label: "Getting started" });
  await expect(dialog.locator("#manual-getting-started")).toBeInViewport();
  await dialog.getByRole("button", { name: "Close help" }).click();
  await expect(dialog).toHaveCount(0);
});

test("splash invitation, automatic pacing, pause, resume after reload, back, restart and updates", async ({ page }) => {
  await page.route("**/api/docs", (r) => r.fulfill({ json: [] }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const invite = page.getByRole("button", { name: "Take a guided tour" });
  await invite.click();
  const menu = page.locator(".tour-menu");
  const item = menu.locator("li").first();
  const dialog = page.locator("dialog.tours");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await menu.getByRole("searchbox").fill("shadow");
  await expect(item).toContainText(tours[0].title);
  await item.getByRole("button").first().click();
  await button("Autoplay").click();
  await dialog.getByLabel("Playback speed").selectOption("2");
  await expect(dialog.locator("h3")).toHaveText(tours[0].steps[1].title, { timeout: 15000 });
  await button("Pause").click();
  await expect(button("Next")).toBeEnabled();
  await expect(dialog.locator(".tour-ring")).toBeInViewport();
  await page.reload();
  await invite.click();
  await expect(item).toContainText("Resume");
  await item.getByRole("button").first().click();
  await expect(button("Autoplay")).toBeVisible();
  await expect(button("Back")).toBeEnabled();
  await expect(dialog.locator("h3")).toHaveText(tours[0].steps[1].title);
  await button("Back").click();
  await expect(dialog.locator("h3")).toHaveText(tours[0].steps[0].title);
  await button("Next").click();
  await expect(button("Back")).toBeEnabled();
  await button("‹ All tours").click();
  await button("Restart").click();
  await expect(dialog.locator("h3")).toHaveText(tours[0].steps[0].title);
  await expect(button("End tour")).toBeInViewport();
  await button("End tour").click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("am-tour:first", JSON.stringify({ version: 0, seen: true, step: 0 })));
  await invite.click();
  await expect(item).toContainText("Updated");
});

test("ending a running tour restores the desk and keeps the last displayed step", async ({ page }) => {
  await page.goto("/");
  const draft = page.getByLabel("Ask Amanuensis", { exact: true });
  await draft.fill("Keep this unsent question");
  const open = async () => {
    await page.getByRole("button", { name: "Help", exact: true }).click();
    await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  };
  await open();
  const first = page.locator(".tour-menu li").first();
  await first.getByRole("button").first().click();
  const player = page.locator("dialog.tours");
  const next = player.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await expect(next).toBeEnabled();
  await player.getByRole("button", { name: "Autoplay" }).click();
  await player.getByRole("button", { name: "End tour" }).click();
  await expect(player).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this unsent question");
  await open();
  await expect(first).toContainText("Resume");
  await first.getByRole("button").first().click();
  await expect(player.locator("h3")).toHaveText(tours[0].steps[1].title);
  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this unsent question");
});

test("the course shown in training can be written and reopened outside the player", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", { data: { mode: "curriculum", title: "Shadow practice", level: "course" } })
  ).json();
  await page.goto("/?doc=" + id);
  const editor = page.locator(".page.of-parts .ProseMirror").first();
  await editor.click();
  for (const [kind, title] of [
    ["Unit", "Making shadows"],
    ["Lesson", "A paper star"],
    ["Topic", "Move the lamp"],
  ]) {
    await page.keyboard.type("/" + kind.toLowerCase());
    await page
      .locator(".slash button")
      .filter({ hasText: kind + " heading" })
      .click();
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
  }
  await expect(editor.locator("h3")).toContainText("Move the lamp");
  await expect(page.locator(".statusbar .save")).toHaveText("Saved");
  const { markdown } = await (await request.get("/api/docs/" + id)).json();
  expect(markdown).toContain("# Making shadows {.unit}");
  expect(markdown).toContain("## A paper star {.lesson}");
  expect(markdown).toContain("### Move the lamp {.topic}");
  await page.reload();
  await expect(editor.locator("h2")).toContainText("A paper star");
});
