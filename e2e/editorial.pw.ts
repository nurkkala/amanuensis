import { expect, test, type Page, type APIRequestContext } from "@playwright/test";

const first = "The first paragraph investigates the significance of surrogate keys.";
const second = "The second paragraph distinguishes a key from its displayed name.";
const third = "The final paragraph examines constraints on the referencing column.";
// Offline mode turns background review off on the server.
const needsWatching = () => test.skip(process.env.AMANUENSIS_OFFLINE === "1", "Offline mode turns watching off");
const blank = { suggestions: [], claims: [] };

async function prepare(page: Page, request: APIRequestContext, mode = "pauses") {
  const { id } = await (
    await request.post("/api/docs", {
      data: { title: "Local review " + crypto.randomUUID(), mode: "technical" },
    })
  ).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Key choices\n\n" + first + "\n\n" + second + "\n\n" + third },
  });
  await page.route("**/api/settings", async (r) => {
    const s = await (await r.fetch()).json();
    s.watch = { mode, delayMs: 300, autoFactCheck: true };
    s.roles.watcher = "local";
    await r.fulfill({ json: s });
  });
  return id;
}
async function confirm(page: Page) {
  await page.locator(".privacy-switch").click();
  const dialog = page.getByRole("dialog", { name: "Model access" });
  await dialog.getByText(/I control this model/).click();
  await dialog.getByText("Done", { exact: true }).click();
}

test("a confirmed local review starts at the cursor, reports progress and reuses work after reopening", async ({
  page,
  request,
}) => {
  needsWatching();
  const id = await prepare(page, request);
  const seen: string[] = [];
  const other: string[] = [];
  page.on("request", (r) => {
    if (/\/(factcheck|chat|investigate|docreview)$/.test(r.url())) other.push(r.url());
  });
  await page.route("**/api/review", async (r) => {
    const req = r.request();
    expect(req.headers()["x-local-model"]).toContain("controlled");
    expect(req.headers()["x-cloud"]).toBeUndefined();
    const { passage } = req.postDataJSON();
    seen.push(passage);
    await r.fulfill({
      json:
        passage === second
          ? {
              suggestions: [
                {
                  quote: "displayed name",
                  replacement: "label",
                  explanation: "Use the term consistently.",
                  kind: "clarity",
                  severity: "suggest",
                },
              ],
              claims: [],
            }
          : blank,
    });
  });
  await page.goto("/?doc=" + id);
  const bar = page.getByRole("region", { name: "Editorial review" });
  await expect(bar).toContainText("Confirm local Watcher access");
  await page.locator(".ProseMirror p").getByText(second).click();
  expect(seen).toEqual([]);
  await confirm(page);
  await expect(bar).toContainText("3 of 3");
  if (process.env.FLOW_SHOTS) await page.screenshot({ path: "/tmp/am-editorial.png" });
  await expect(bar).toContainText("Complete");
  expect(seen[0]).toBe(second);
  expect(seen).toHaveLength(3);
  await expect
    .poll(
      async () =>
        (await (await request.get("/api/docs/" + id + "/state")).json()).state?.reviewCache?.keys?.length,
    )
    .toBe(3);
  await page.reload();
  await expect(bar).toContainText("3 of 3");
  await confirm(page);
  await expect(bar).toContainText("Complete");
  expect(seen).toHaveLength(3);
  await page.locator(".ProseMirror p").getByText(first).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Changed.");
  await expect.poll(() => seen.length).toBe(4);
  expect(seen[3]).toContain("Changed.");
  await expect(bar).toContainText("Complete");
  expect(other).toEqual([]);
});

test("pause, retry and cancel prevent background work even with the panel closed", async ({
  page,
  request,
}) => {
  needsWatching();
  const id = await prepare(page, request);
  let calls = 0;
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/review", async (r) => {
    calls++;
    if (calls === 2) return r.fulfill({ status: 503, json: { error: "Watcher unavailable" } });
    await hold;
    await r.fulfill({ json: blank });
  });
  await page.goto("/?doc=" + id);
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  await confirm(page);
  const bar = page.locator(".editorial-progress");
  await expect(bar).toContainText("Reading paragraph 1");
  if (process.env.EDITORIAL_GUIDE) {
    const header = (await page.locator(".companion-head").boundingBox())!;
    const row = (await bar.boundingBox())!;
    await page.screenshot({
      clip: { ...header, height: row.y + row.height - header.y },
      path: "docs/images/editorial-progress.png",
    });
  }
  await page.getByTitle("Amanuensis panel").click();
  await expect(bar).toContainText("Reading paragraph 1");
  await expect(bar).toContainText("0 of 3");
  await bar.getByText("Pause", { exact: true }).click();
  await expect(bar).toContainText("Paused");
  await expect(page.locator(".watch-toggle")).toContainText("Watching paused");
  await bar.locator(".editorial-open").click();
  await expect(page.locator(".margin")).toBeVisible();
  await expect(page.locator(".companion .editorial-progress")).toContainText("Paused");
  await expect(page.getByText("Watching as you write")).toHaveCount(0);
  await page.getByTitle("Amanuensis panel").click();
  await bar.getByText("Resume").click();
  await expect(bar).toContainText("Watcher unavailable");
  await bar.getByText("Retry").click();
  await expect.poll(() => calls).toBe(3);
  await bar.getByText("Cancel").click();
  release();
  await expect(bar).toContainText("Cancelled");
  await bar.getByText("Resume watching").click();
  await expect(bar).toContainText("3 of 3");
  expect(calls).toBe(6);
  await bar.getByRole("button", { name: "Editorial notes" }).click();
  await expect(page.locator(".margin")).toBeVisible();
  await expect(page.locator(".companion .editorial-progress")).toContainText("3 of 3");
});

test("Review now works on an untouched passage with Watching off and can force a fresh read", async ({
  page,
  request,
}) => {
  const id = await prepare(page, request, "off");
  const seen: string[] = [];
  await page.route("**/api/review", async (r) => {
    seen.push(r.request().postDataJSON().passage);
    await r.fulfill({ json: blank });
  });
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror p").getByText(second).click();
  await confirm(page);
  await expect(page.getByLabel("Passage to include")).toHaveValue("Paragraph");
  const run = page.getByRole("button", { name: "Review now", exact: true });
  await run.click();
  await expect(page.locator(".editorial-progress")).toContainText("1 of 1");
  expect(seen).toEqual([second]);
  await page.getByLabel("Passage to include").selectOption("Document");
  await run.click();
  await expect(page.locator(".editorial-progress")).toContainText("Complete");
  expect(seen).toEqual([second, "Key choices", first, second, third]);
});

test("In this passage uses the Write pill and navigates to the exact repeated heading", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", {
      data: { title: "Repeated labels " + crypto.randomUUID(), mode: "technical" },
    })
  ).json();
  await request.put("/api/docs/" + id, {
    data: {
      markdown:
        "# Repeated heading\n\n" +
        first +
        "\n\n" +
        (second + "\n\n").repeat(25) +
        "# Repeated heading\n\n" +
        third +
        "\n\n" +
        (first + "\n\n").repeat(25),
    },
  });
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror p").getByText(third).click();
  const pill = page.locator(".passage-location button");
  const heading = page.locator(".ProseMirror h1").nth(1);
  await expect(pill).toBeVisible();
  await expect(pill).toHaveText(await heading.locator(".section-pill").innerText());
  await page.locator(".page-scroll").evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator(".ProseMirror h1").first()).toBeInViewport();
  await pill.click();
  await expect(heading).toBeInViewport();
  await expect
    .poll(() => heading.evaluate((el) => el.getAnimations().some((a) => a.id === "section-arrival")))
    .toBeTruthy();
  await page
    .getByRole("group", { name: "Workspace navigation" })
    .getByRole("button", { name: "Back" })
    .click();
  await expect(page.locator(".ProseMirror h1").first()).toBeInViewport();
});

test("author confirmation survives a fresh review and reload, and undo restores the choice without a search", async ({
  page,
  request,
}) => {
  needsWatching();
  const id = await prepare(page, request);
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(factcheck|review|chat|investigate|docreview)$/.test(r.url())) calls.push(r.url());
  });
  await page.route("**/api/review", (r) =>
    r.fulfill({
      json: { suggestions: [], claims: [{ quote: second, claim: second, checkworthiness: "high" }] },
    }),
  );
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror p").getByText(second).click();
  await confirm(page);
  const bar = page.locator(".editorial-progress");
  await expect(bar).toContainText("3 of 3");
  await expect(page.locator(".companion-head + .desk-input + .editorial-progress")).toBeInViewport();
  await bar.getByRole("button", { name: "Editorial notes 1" }).click();
  const card = page.locator(".margin .card-claim");
  await expect(card.getByText("Check this claim")).toBeVisible();
  await card.getByText("I confirm this claim").click();
  await expect(card.getByText("Author confirmed")).toBeVisible();
  await expect(card.locator("time").first()).toBeVisible();
  expect(calls).toHaveLength(3);
  await page.locator(".margin").getByText("Review paragraph", { exact: true }).click();
  await expect.poll(() => calls.length).toBe(4);
  await expect(bar).toContainText("Complete");
  await expect(card.getByText("Author confirmed")).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await request.get("/api/docs/" + id + "/state")).json()).state?.annos?.[0]?.confirmedAt,
    )
    .toBeTruthy();
  await page.reload();
  await bar.getByRole("button", { name: "Editorial notes 1" }).click();
  await expect(card.getByText("Author confirmed")).toBeVisible();
  await card.getByText("Undo confirmation").click();
  await expect(card.getByText("I confirm this claim")).toBeVisible();
  expect(calls).toHaveLength(4);
  expect(calls.every((url) => url.endsWith("/api/review"))).toBe(true);
});

async function openWithNotes(page: Page, request: APIRequestContext) {
  const id = await prepare(page, request, "off");
  const reviewed: string[] = [];
  await page.route("**/api/review", async (r) => {
    const { passage } = r.request().postDataJSON();
    reviewed.push(passage);
    const quote = passage === first ? "surrogate keys" : passage === second ? "displayed name" : "";
    await r.fulfill({
      json: {
        suggestions: quote
          ? [
              {
                quote,
                replacement: "label",
                explanation: "Use a consistent label here.",
                kind: "clarity",
                severity: "suggest",
              },
            ]
          : [],
        claims:
          passage === third
            ? [
                {
                  quote: "referencing column",
                  claim: "Check the referencing column.",
                  checkworthiness: "high",
                },
              ]
            : [],
      },
    });
  });
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror p").getByText(second).click();
  await confirm(page);
  const scope = page.getByLabel("Passage to include");
  await scope.selectOption("Document");
  await page.locator(".review-now").click();
  await expect(page.locator(".editorial-progress")).toContainText("Complete");
  return { scope, reviewed };
}

test("the prompt comes first and one scope drives inline notes, review and revision", async ({
  page,
  request,
}) => {
  const { scope, reviewed } = await openWithNotes(page, request);
  const notes = page.locator(".passage-notes");
  const prompt = page.locator("#workspace-ask");
  await expect(scope).toHaveCount(1);
  await expect(page.locator(".editorial-open")).toContainText("3 total");
  await expect(notes).toContainText("Note 1 of 3 in the manuscript");
  await expect(notes).toContainText("surrogate keys");
  await notes.getByLabel("Next note").click();
  await expect(notes).toContainText("displayed name");
  await notes.getByLabel("Previous note").click();
  await expect(notes).toContainText("surrogate keys");
  await scope.selectOption("Paragraph");
  await expect(notes).toContainText("1 note in this paragraph");
  await expect(notes).toContainText("displayed name");
  await expect(page.locator(".desk-log h2")).toHaveText("Key choices");
  const positions = await Promise.all(
    [prompt, scope, page.locator(".editorial-progress"), notes, page.locator(".desk-starters")].map(
      async (l) => (await l.boundingBox())!.y,
    ),
  );
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  await scope.selectOption("Section");
  await expect(notes).toContainText("Note 1 of 3 in this section");
  await page.locator(".review-now").click();
  await expect.poll(() => reviewed.length).toBe(8);
  expect(reviewed.slice(4)).toEqual(["Key choices", first, second, third]);
  await page.getByRole("button", { name: /Revise section/ }).click();
  await expect(scope).toHaveValue("Section");
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue(/Revise this passage/);
  await expect(page.locator(".live-flow")).toHaveCount(0);
});

test("card backgrounds and keyboard quotes select the exact range, while actions and copying stay independent", async ({
  page,
  request,
}) => {
  const { scope } = await openWithNotes(page, request);
  await scope.selectOption("Paragraph");
  const mark = page.locator(".ProseMirror .write-selection");
  const inline = page.locator(".passage-notes .card-suggestion");
  await inline.click({ position: { x: 7, y: 7 } });
  await expect(mark).toHaveText("displayed name");
  // Browsing a note doesn't silently override a scope the author set.
  await expect(scope).toHaveValue("Paragraph");
  await scope.selectOption("Selection");
  await expect(inline).toContainText("displayed name");
  await expect(page.locator(".anno-pop")).toHaveCount(0);
  await page.locator(".editorial-open").click();
  const margin = page.locator(".margin");
  const suggestion = margin.locator(".card-suggestion").first();
  await suggestion.getByText("Reply", { exact: true }).click();
  await suggestion.getByLabel("Reply to this note").fill("An unsent reply");
  await expect(mark).toHaveText("displayed name");
  const explanation = suggestion.locator(".card-text");
  const box = (await explanation.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain("Use");
  await expect(mark).toHaveText("displayed name");
  await suggestion.click({ position: { x: 7, y: 7 } });
  await expect(mark).toHaveText("surrogate keys");
  const claim = margin.locator(".card-claim");
  await claim.getByText("I confirm this claim").click();
  await expect(mark).toHaveText("surrogate keys");
  await claim.click({ position: { x: 7, y: 7 } });
  await expect(mark).toHaveText("referencing column");
  await suggestion.locator(".note-passage").press("Enter");
  await expect(mark).toHaveText("surrogate keys");
  await expect(suggestion.getByLabel("Reply to this note")).toHaveValue("An unsent reply");
  await expect(page.locator(".anno-pop")).toHaveCount(0);
});
