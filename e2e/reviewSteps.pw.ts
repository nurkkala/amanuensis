import { test, expect } from "@playwright/test";

const event = (text: string) => ({
  contentType: "text/event-stream",
  body: "data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n',
});

test("a review becomes individual suggestions with bounded previews and saved progress", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Review example", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: {
      markdown:
        "# Opening\n\nThe fox jumps.\n\nThe frog leaps.\n\n## Context\n\nDo not touch this.\n\n# Closing\n\nThe end.",
    },
  });
  const calls: { selection: string; instruction: string }[] = [];
  let chats = 0;
  await page.route("**/api/chat", (r) => {
    chats++;
    return r.fulfill(
      event("1. **Opening** — Give the fox a color.\n2. **Closing** — Add a question.\n\nWhich one first?"),
    );
  });
  await page.route("**/api/transform", (r) => {
    const data = r.request().postDataJSON();
    calls.push(data);
    return r.fulfill(event(data.selection.replace("The fox", "The red fox")));
  });
  await page.goto("/?doc=" + id);
  const field = page.locator("#workspace-ask");
  const main = page.locator(".ProseMirror").first();
  const panel = page.locator(".review-steps");
  await field.fill("Review my entire document.");
  await expect(page.getByLabel("Passage to include")).toHaveValue("Document");
  await field.press("Enter");
  const work = page.getByRole("button", { name: "Work through suggestions" });
  await expect(work).toBeVisible();
  await expect(page.getByText("Preview a revision", { exact: true })).toHaveCount(0);
  await field.fill("Apply that suggestion.");
  await expect(page.getByRole("button", { name: "Send request" })).toBeDisabled();
  await work.click();
  await expect(panel).toContainText("0 of 2 done");
  const preview = panel.getByText("Preview revision");
  await expect(preview).toBeDisabled();
  await panel.getByText(/Use section “1 — Opening”/).click();
  await expect(panel.locator(".review-target")).toContainText("The frog leaps.");
  await expect(panel.locator(".review-target")).not.toContainText("Do not touch this.");
  expect(calls).toHaveLength(0);
  await panel.getByLabel("Suggested action").fill("Make the fox red.");
  await preview.click();
  await expect(page.locator(".desk-revision").getByText("Apply", { exact: true })).toBeEnabled();
  await expect(field).toHaveValue("");
  expect(calls[0].selection.trim()).toBe("The fox jumps.\n\nThe frog leaps.");
  expect(calls[0].instruction).toContain("Make the fox red.");
  expect(calls[0].instruction).not.toContain("Closing");
  await page.locator(".desk-revision").getByText("Ignore", { exact: true }).click();
  await expect(panel).toContainText("0 of 2 done");
  await expect(main).toContainText("The fox jumps.");
  await main.getByText("The fox jumps.").click();
  await expect(panel.locator(".review-target")).toContainText("The frog leaps.");
  await main.getByText("The fox jumps.").click({ clickCount: 3 });
  await panel.getByText("Choose a different passage").click();
  await panel.getByText("Use selection in Write").click();
  await expect(panel.locator(".review-target")).toContainText("Selection");
  await preview.click();
  await page.locator(".desk-revision").getByText("Apply", { exact: true }).click();
  expect(calls[1].selection.trim()).toBe("The fox jumps.");
  await expect(main).toContainText("The red fox jumps.");
  await expect(main).toContainText("The frog leaps.");
  await expect(main).toContainText("Do not touch this.");
  await expect(panel).toContainText("1 of 2 done");
  await expect(panel.getByLabel("Suggested action")).toHaveValue(/Closing/);
  await panel.getByText("Plan changes across sections…").click();
  await expect(page.getByLabel("Revision request")).toHaveValue(/Closing/);
  await page.keyboard.press("Escape");
  await panel.getByText("Mark done").click();
  await expect(panel).toContainText("All suggestions reviewed");
  await expect
    .poll(async () => JSON.stringify(await (await request.get("/api/docs/" + id + "/state")).json()))
    .toContain('"reviewDone":[0,1]');
  await page.reload();
  await page.getByTitle("Conversation history").click();
  await page.locator(".desk-log summary").first().click();
  await page.getByText("Continue conversation").click();
  await work.click();
  await expect(panel).toContainText("All suggestions reviewed");
  await panel.getByText("Reopen").click();
  await expect(panel).toContainText("1 of 2 done");
  expect(chats).toBe(1);
  expect(calls).toHaveLength(2);
});

test("ordinary paragraph review actions have separate hit areas and keep the passage scope", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Paragraph review", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Example\n\nOnly this paragraph.\n\nA different paragraph." },
  });
  await page.route("**/api/chat", (r) => r.fulfill(event("Simplify the wording.")));
  await page.goto("/?doc=" + id);
  await page.locator(".ProseMirror").first().getByText("Only this paragraph.").click();
  const field = page.locator("#workspace-ask");
  await field.fill("How can this paragraph improve?");
  await field.press("Enter");
  const preview = page.getByRole("button", { name: "Preview a revision" });
  await expect(preview).toBeVisible();
  const left = (await preview.boundingBox())!;
  const right = (await page.getByRole("button", { name: "New conversation" }).boundingBox())!;
  expect(Math.max(right.x - left.x - left.width, right.y - left.y - left.height)).toBeGreaterThan(8);
  await preview.click();
  await expect(page.getByLabel("Passage to include")).toHaveValue("Previous passage");
  await expect(page.locator(".scope-title")).toContainText("Paragraph");
});

test("review preserves the lab's Write label, prerequisites, table, steps and self-check", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { mode: "curriculum", level: "course", title: "Scheduling" } })
  ).json();
  const markdown = `---
title: Scheduling
mode: curriculum
curriculum-level: course
---

## Scheduling {.unit}

### Concurrency {.lesson}

#### Trace a schedule {.lab}

Requires: Concurrency, Parallelism, Speedup

Use the trace to compare the work on both cores.

| Time (ms) | Core 1 | Core 2 |
| --- | --- | --- |
| 0–2 | A | Idle |
| 2–3 | Switch | Idle |

1. Mark the active intervals.
2. Classify this schedule.
3. Compute speedup.

**Self-check.** Only one core runs work.

#### Check the result {.assessment .formative}

Leave this assessment alone.`;
  await request.put("/api/docs/" + id, { data: { markdown } });
  let sent = "";
  await page.route("**/api/chat", (r) => r.fulfill(event("1. In **Trace a schedule**, explain the switch.")));
  await page.route("**/api/transform", (r) => {
    sent = r.request().postDataJSON().selection;
    return r.fulfill(event(sent));
  });
  await page.goto("/?doc=" + id);
  const field = page.locator("#workspace-ask");
  await field.fill("Review my entire document.");
  await field.press("Enter");
  await page.getByRole("button", { name: "Work through suggestions" }).click();
  const name = "U1 L1 Lab 1 — Trace a schedule";
  await page.getByRole("button", { name: "Use section “" + name + "”" }).click();
  const panel = page.locator(".review-target");
  await expect(panel.locator("strong").first()).toHaveText(name);
  await expect(page.getByLabel("Section to revise").locator("option:checked")).toHaveText(name);
  await expect(panel.locator(".review-prerequisites li")).toHaveText(["Concurrency", "Parallelism", "Speedup"]);
  const body = panel.locator(".review-body");
  await expect(body).toBeHidden();
  await panel.getByText("Passage to revise").click();
  await expect(body.getByRole("columnheader")).toHaveText(["Time (ms)", "Core 1", "Core 2"]);
  await expect(body.locator("tbody tr")).toHaveCount(2);
  await expect(body.locator("ol li")).toHaveCount(3);
  await expect(body.locator("strong")).toHaveText("Self-check.");
  await expect(body).not.toContainText("Requires:");
  await expect(body).not.toContainText("Leave this assessment");
  expect(sent).toBe("");
  await page.getByRole("button", { name: "Preview revision", exact: true }).click();
  await expect(page.locator(".desk-revision")).toContainText(name);
  await expect.poll(() => sent).toContain("Requires: Concurrency, Parallelism, Speedup");
  expect(sent).toContain("| Time (ms)");
  expect(sent).toContain("**Self-check.**");
  expect(sent).not.toContain("Leave this assessment");
});

test("a verified quote stays put through discussion, cursor moves, editing and dismissal", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Anchors", mode: "technical" } })).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Opening\n\nBefore. The fox jumps. After.\n\n# Elsewhere\n\nThe fox jumps." },
  });
  const reply = `### Suggestion 1

Where: Opening

Quote: The fox jumps.

What: The fox has no color.

Why: Readers need to distinguish two foxes.

Suggested action: Give the fox a color.

### Suggestion 2

Quote: After.

What: A fragment.

Why: It interrupts the story.

Suggested action: Complete the thought.`;
  let calls = 0;
  await page.route("**/api/chat", (r) => r.fulfill(event(++calls === 1 ? reply : "A color distinguishes them.")));
  await page.route("**/api/transform", (r) => r.fulfill(event("The red fox jumps.")));
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  const field = page.locator("#workspace-ask");
  await field.fill("Review my entire document.");
  await field.press("Enter");
  await page.getByText("Work through suggestions").click();
  const panel = page.locator(".review-steps");
  await expect(panel).toContainText("Readers need to distinguish two foxes.");
  await expect(panel.locator(".review-body")).toHaveText("The fox jumps.");
  await panel.getByText("Show in manuscript").click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("The fox jumps.");
  await main.getByText("The fox jumps.", { exact: true }).click();
  await panel.getByText("Discuss", { exact: true }).click();
  expect(calls).toBe(1);
  const chat = page.waitForRequest("**/api/chat");
  await panel.getByText("Send question").click();
  expect((await chat).postDataJSON().markdown).toBe("The fox jumps.");
  await expect(panel).toContainText("A color distinguishes them.");
  const transform = page.waitForRequest("**/api/transform");
  await panel.getByText("Preview revision").click();
  expect((await transform).postDataJSON().selection).toBe("The fox jumps.");
  const preview = page.locator(".desk-revision");
  await preview.getByText("Edit", { exact: true }).click();
  await preview.getByLabel("Edit proposed text").fill("The silver fox jumps.");
  await expect(main).not.toContainText("silver");
  await preview.getByText("Apply", { exact: true }).click();
  await expect(main.locator("p")).toHaveText(["Before. The silver fox jumps. After.", "The fox jumps."]);
  await panel.getByText("Dismiss", { exact: true }).click();
  await expect(panel).toContainText("All suggestions reviewed");
  await expect(panel).toContainText("Dismissed");
  await panel.getByText("Reopen").click();
  await expect(panel).toContainText("1 of 2 done");
  expect(calls).toBe(2);
});

test("a streaming answer pauses when the reader scrolls up and resumes on demand", async ({ page, request }) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Scrolling", mode: "technical" } })
  ).json();
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (url, init) => {
      if (!String(url).endsWith("/api/chat")) return original(url, init);
      const body = new ReadableStream({
        start(controller) {
          function send(chunk: object) {
            controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(chunk) + "\n\n"));
          }
          send({ type: "text", text: "A long paragraph of commentary for the author.\n\n".repeat(65) });
          window.addEventListener("chunk", () => {
            send({ type: "text", text: "Additional notes.\n\n".repeat(32) });
          });
          window.addEventListener("complete", () => {
            send({ type: "done" });
            controller.close();
          });
        },
      });
      return Promise.resolve(new Response(body, { headers: { "content-type": "text/event-stream" } }));
    };
  });
  await page.goto("/?doc=" + id);
  const field = page.locator("#workspace-ask");
  await field.fill("How can I improve my writing?");
  await field.press("Enter");
  const log = page.locator(".desk-log");
  const jump = page.getByRole("button", { name: /Jump to latest/ });
  const top = () => log.evaluate((el) => el.scrollTop);
  const gap = () => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  await expect.poll(top).toBeGreaterThan(500);
  await log.evaluate((el) => (el.scrollTop = 100));
  await expect(jump).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("chunk")));
  await expect(log).toContainText("Additional notes.");
  expect(await top()).toBe(100);
  await jump.click();
  await expect.poll(gap).toBeLessThan(5);
  await expect(jump).toBeHidden();
  const before = await top();
  await page.evaluate(() => window.dispatchEvent(new Event("chunk")));
  await expect.poll(top).toBeGreaterThan(before);
  await log.evaluate((el) => (el.scrollTop = 175));
  await expect(jump).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("complete")));
  await expect(log).toContainText("New conversation");
  expect(await top()).toBe(175);
  await jump.click();
  await expect.poll(gap).toBeLessThan(5);
});

test("independent sentence and related changes each get a decision and their own undo", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Decisions", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# One\n\nThe red fox jumps. The green frog leaps.\n\n# Two\n\nFind the red animal." },
  });
  await page.route("**/api/transform", (r) => r.fulfill(event("The silver fox jumps. The blue frog leaps.")));
  await page.route("**/api/rewrite/elsewhere", (r) =>
    r.fulfill({ json: { edits: [{ old: "red animal", new: "silver animal", why: "Match the new color." }] } }),
  );
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  await main.getByText("The red fox jumps. The green frog leaps.").click();
  const field = page.locator("#workspace-ask");
  await field.fill("Revise this paragraph.");
  await field.press("Enter");
  const preview = page.locator(".desk-revision");
  await expect(preview).toContainText("Change 1 of 2");
  await preview.getByText("Check related wording").click();
  await preview.getByText("Find matching changes elsewhere").click();
  await expect(preview).toContainText("Change 1 of 3");
  const apply = preview.getByRole("button", { name: "Apply", exact: true });
  await apply.click();
  await expect(main.locator("p")).toHaveText([
    "The silver fox jumps. The green frog leaps.",
    "Find the red animal.",
  ]);
  await preview.getByText("Edit", { exact: true }).click();
  await preview.getByLabel("Edit proposed text").fill("The brown frog leaps.");
  await apply.click();
  await expect(preview).toContainText("Match the new color.");
  await expect(main.locator("p")).toHaveText([
    "The silver fox jumps. The brown frog leaps.",
    "Find the red animal.",
  ]);
  await preview.getByText("Ignore", { exact: true }).click();
  await expect(main).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(main.locator("p")).toHaveText([
    "The silver fox jumps. The green frog leaps.",
    "Find the red animal.",
  ]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(main.locator("p")).toHaveText(["The red fox jumps. The green frog leaps.", "Find the red animal."]);
});

test("Write keeps the exact selection visible while the author works in the prompt and sidebar", async ({
  page,
  request,
}) => {
  const { id } = await (
    await request.post("/api/docs", { data: { title: "Selection", mode: "technical" } })
  ).json();
  await request.put("/api/docs/" + id, {
    data: { markdown: "# Color\n\nSilver foxes live here.\n\nOther words." },
  });
  await page.route("**/api/chat", (r) => r.fulfill(event("This color works.")));
  await page.goto("/?doc=" + id);
  const main = page.locator(".ProseMirror").first();
  await main.getByText("Silver foxes live here.").click();
  await page.keyboard.press("Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("Silver");
  const field = page.locator("#workspace-ask");
  await field.click();
  const highlight = main.locator(".write-selection");
  await expect(highlight).toHaveText("Silver");
  await expect(highlight).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await field.pressSequentially("What do you think of this word?");
  const scope = page.getByLabel("Passage to include");
  await expect(scope).toHaveValue("Selection");
  await scope.focus();
  await expect(highlight).toHaveText("Silver");
  await field.click();
  const chat = page.waitForRequest("**/api/chat");
  await field.press("Enter");
  expect((await chat).postDataJSON().markdown).toBe("Silver");
  await expect(page.locator(".desk-log")).toContainText("This color works.");
  await expect(highlight).toHaveText("Silver");
  await main.getByText("Other words.").click();
  await expect(highlight).toHaveCount(0);
});

test("heading citations match Write in replies, history and local answers without changing chat content", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/samples/gallery", { data: {} })).json();
  const title = "Put candidate keys on trial";
  const response = "Compare **" + title + "** with “Start with one row”.";
  await page.route("**/api/chat", (r) => r.fulfill(event(response)));
  await page.goto("/?doc=" + id);
  const ask = page.locator("#workspace-ask");
  const heading = page.locator(".ProseMirror h3").filter({ hasText: title }).first();
  const label = await heading.locator(".section-pill").innerText();
  expect(label.replaceAll("\u2009", "")).toBe("U1·L1·Topic 2");
  await ask.fill("Which passages should I compare?");
  await ask.press("Enter");
  const side = page.locator(".companion");
  const pill = side.locator(".heading-cite").first();
  await expect(side.locator(".desk-answer .heading-cite")).toHaveCount(2);
  await expect(pill).toHaveText(label);
  await pill.click();
  await expect(heading).toHaveCSS("background-color", "rgb(255, 234, 82)");
  await expect(heading).toBeInViewport();
  const sent = page.waitForRequest("**/api/chat");
  await ask.fill("Tell me more about the comparison.");
  await ask.press("Enter");
  expect((await sent).postDataJSON().messages[1].content).toBe(response);
  await side.getByText("New conversation", { exact: true }).click();
  await side.getByTitle("Conversation history").click();
  await side.locator(".desk-log summary").first().click();
  await expect(pill).toHaveText(label);
  await ask.fill("Where do I introduce primary keys?");
  await ask.press("Enter");
  await expect(side.locator(".desk-graph .heading-cite").first()).toHaveText(label);
});
