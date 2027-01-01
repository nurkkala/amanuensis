import {openTool} from "./openTool";
import { test, expect, type Page } from "@playwright/test";

async function openEvidenceTrial(page: Page) {
  const docs: { id: string; title: string }[] = await (await page.request.get("/api/docs")).json();
  const id = docs.find((d) => d.title === "Evidence trial")!.id;
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  return id;
}

test("open a local file, inspect evidence and navigate back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openEvidenceTrial(page);
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput rose");
  await openTool(page,"All");
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.locator(".evidence-inspect")).toContainText("A study of parallelism");
  await page.getByRole("button", { name: /Sources ·/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  if (process.env.MAP_SHOT) await page.screenshot({ path: process.env.MAP_SHOT });
  await page.getByRole("button", { name: /Structure ·/ }).click();
  await expect(page.locator(".evidence-row")).toHaveCount(2);
  await page.getByRole("button", { name: /Review ·/ }).click();
  await page.getByLabel("Filter map").fill("fig:missing");
  await expect(page.locator(".evidence-node").last()).toContainText("Missing target");
  await page.getByRole("button", { name: /Preflight/ }).click();
  await expect(page.getByText(/Current document checks/)).toBeVisible();
  await page.getByRole("button", { name: /All ·/ }).click();
  await page.getByText("Go to text").click();
  await expect(page.locator(".evidence")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("two tabs preserve notes on conflict", async ({ page, context }) => {
  const other = await context.newPage();
  const [id] = await Promise.all([openEvidenceTrial(page), openEvidenceTrial(other)]);
  const url = "/api/docs/" + id + "/state";
  for (const tab of [page, other]) await expect(tab.locator(".ProseMirror").first()).toContainText("Throughput");
  const { rev } = await (await page.request.get(url)).json();
  const save = (session: string) => ({ session, base: rev, state: { v: 1, chat: [{ id: session, role: "user", content: session }] } });
  const commit = (tab: typeof page, session: string) =>
    tab.evaluate(
      async ({ url, data }) =>
        (await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })).json(),
      { url, data: save(session) },
    );
  expect((await commit(page, "first")).conflict).toBe(false);
  expect((await commit(other, "second")).copy).toContain("state-conflict-second");
  expect((await (await page.request.get(url)).json()).state.chat[0].content).toBe("first");
  await page.reload();
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput");
  await openTool(page,"Notes");
  await page.getByText("Merge and archive").click();
  await expect(page.locator(".workshop")).toContainText("No pending copies");
  expect((await (await page.request.get(url)).json()).state.chat.map((m: { content: string }) => m.content)).toEqual(["first", "second"]);
});

test("Activity streams a demo request and clears the history", async ({ page }) => {
  await openEvidenceTrial(page);
  await openTool(page,"scenes");
  const response = await page.request.post("/api/review", { data: { context: { outline: [] }, passage: "A number of cores run together." } });
  expect(response.ok()).toBeTruthy();
  await page.locator(".bs-row").filter({hasText:/Review the paragraph|review/i}).first().click();
  await expect(page.locator(".bs-detail")).toContainText("A number of cores run together.");
  await page.getByRole("button", { name: "Delete every entry" }).click();
  await expect(page.locator(".bs-row")).toHaveCount(0);
});

test("run a reading analysis, save quantities and selectively merge a branch", async ({ page }) => {
  // Tours keep Evidence trial open as a read-only control in other workers.
  const {id}=await (await page.request.post("/api/docs",{data:{title:"Branch trial",mode:"technical"}})).json();
  await page.request.put("/api/docs/"+id,{data:{markdown:"# Results\n\nThroughput rose 42%."}});
  await page.goto("/?doc="+id);
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await openTool(page,"Reading");
  await expect(page.locator(".workshop")).toContainText("words per sentence");
  await openTool(page,"Variables");
  await button("Try example").click();
  await expect(page.locator(".workshop")).toContainText("3.43");
  await page.locator(".focus-graph button").filter({ hasText: "speedup" }).click();
  await expect(page.locator(".focus-graph .react-flow__node-input")).toContainText("3.43");
  await button("Save variables").click();
  await expect(page.locator(".workshop")).toHaveCount(0);
  await openTool(page,"Branches");
  await page.getByPlaceholder("Branch name").fill("Alternative");
  const draft = page.getByLabel("Branch Markdown");
  await expect(draft).toHaveValue(/speedup/);
  await draft.fill((await draft.inputValue()).replace("Throughput rose", "Throughput increased by {{speedup}}×, or"));
  await button("Save branch").click();
  await expect(page.getByLabel("Open branch")).toHaveValue("Alternative");
  if (process.env.WORKSHOP_SHOT) await page.screenshot({ path: process.env.WORKSHOP_SHOT });
  await page.locator(".workshop article input").first().check();
  await button("Merge selected changes").click();
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput increased");
  await expect(page.locator(".ProseMirror .computed-value").first()).toHaveAttribute("data-value", "3.43");
  await page.reload();
  await expect(page.locator(".ProseMirror .computed-value").first()).toHaveAttribute("data-value", "3.43");
  await openTool(page,"Reviewers");
  await button("Run selected reviews").click();
  await expect(page.locator(".workshop p strong").first()).toHaveText("Skeptic");
});

test("share a library source across project chapters", async ({ page }) => {
  const original = await openEvidenceTrial(page);
  await expect(page.locator(".ProseMirror").first()).toContainText("Throughput");
  const { id } = await (await page.request.post("/api/docs", { data: { title: "Companion" } })).json();
  expect((await page.request.post("/api/workshop/" + id, { data: { op: "join", project: "Parallelism", order: 2 } })).ok()).toBeTruthy();
  expect(
    (
      await page.request.post("/api/library/" + id + "?name=source.txt", {
        data: Buffer.from("A local source on numerical analysis."),
        headers: { "content-type": "application/octet-stream" },
      })
    ).ok(),
  ).toBeTruthy();
  await openTool(page,"Project");
  await page.getByPlaceholder("Project name").fill("Parallelism");
  await page.getByText("Save membership").click();
  await page.getByPlaceholder("Search project sources").fill("numerical analysis");
  await page.getByText("Search libraries").click();
  await expect(page.locator(".workshop details").filter({hasText:"A local source"})).toHaveCount(1);
  await page.getByText("Copy to Sources").click();
  await expect.poll(async () => (await (await page.request.get("/api/library/" + original)).json()).length).toBe(1);
});

test("reject malformed review requests before invoking a backend", async ({ request }) => {
  expect((await request.post("/api/docreview", { data: { markdown: 42 } })).status()).toBe(400);
});

test("offline guard blocks external services and keeps local editing", async ({ page }) => {
  test.skip(process.env.AMANUENSIS_OFFLINE !== "1");
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page.getByText("Offline", { exact: true }).first()).toBeVisible();
  expect((await page.request.post("/api/backends/test", { data: {} })).status()).toBe(403);
  expect((await page.request.get("/api/scholarship/test")).status()).toBe(403);
});

test("confirm a learning outcome and flag a revised quiz for review", async ({ page, request }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Course test", mode: "curriculum" } })).json();
  const markdown =
    "---\ntitle: Course test\nmode: curriculum\n---\n\n## Threads {.lesson}\n\nLearning outcomes:\n\n- Diagnose a race condition.\n\n### Quiz {.assessment .formative}\n\nDefine a race condition.\n";
  const url = "/api/docs/" + id;
  expect((await request.put(url, { data: { markdown } })).ok()).toBeTruthy();
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.locator(".ProseMirror").first()).toContainText("Diagnose");
  await openTool(page,"Outcomes");
  await button("Formative · Diagnose a race condition. · Review").click();
  await button("Confirm formative").click();
  await expect(page.locator(".outcomes")).toContainText("recall");
  if (process.env.OUTCOME_SHOT) await page.screenshot({ path: process.env.OUTCOME_SHOT });
  await page.reload();
  await expect(page.locator(".ProseMirror").first()).toContainText("Diagnose");
  await openTool(page,"Outcomes");
  await expect(button("Formative · Diagnose a race condition. · ✓ 1")).toBeVisible();
  expect((await request.put(url, { data: { markdown: markdown.replace("Define", "Explain") } })).ok()).toBeTruthy();
  await page.reload();
  await expect(page.locator(".ProseMirror").first()).toContainText("Explain");
  await openTool(page,"Outcomes");
  await expect(page.locator(".outcomes")).toContainText("Passage changed");
  await page.getByText("Show outcome graph").click();
  await page.locator(".focus-graph button").filter({ hasText: "Recheck · Quiz" }).click();
  await expect(page.locator(".focus-graph + pre")).toContainText("Explain a race condition");
  await button("Reconfirm link").click();
  await expect(button("Formative · Diagnose a race condition. · ✓ 1")).toBeVisible();
});

test("follow learner progress and compare a course checkpoint", async ({ page, request }) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Course walkthrough", mode: "curriculum" } })).json();
  const body =
    "---\ntitle: Concurrency\nmode: curriculum\n---\n\n## Core {.unit}\n\n### Scheduling {.lesson}\n\n#### Overview\n\nThread: one sequence of instructions.\n\n#### Trace {.lab}\n\nRequires: Thread, Queue\n\n#### Check {.assessment .formative}\n\nDescribe a thread.\n\n#### Final {.assessment .summative}\n\nAnalyze a thread.";
  const put = async (markdown: string) => expect((await request.put("/api/docs/" + id, { data: { markdown } })).ok()).toBeTruthy();
  await put(body);
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (const label of ["U1 L1 Lab 1", "U1 L1 Form 1", "U1 L1 Sum 1"])
    await expect(page.locator(".section-pill span", { hasText: label })).toBeVisible();
  await page.locator(".ProseMirror h4").filter({hasText:"Trace"}).click();
  await openTool(page,"Reading");
  const graph = page.locator(".focus-graph");
  await expect(graph.locator(".react-flow__edge-path").first()).toHaveAttribute("d", /^M.+C/);
  await graph.getByText("thread · Overview").click();
  await expect(graph).toContainText("Used in");
  await openTool(page,"Learner");
  await page.getByLabel("Stop after section").selectOption("3");
  await expect(page.locator(".course-view")).toContainText("1 open question");
  await page.getByLabel("Prior concepts").fill("queue");
  await expect(page.locator(".course-view")).toContainText("0 open questions");
  await expect(graph).toContainText("Prior knowledge");
  await graph.getByText("thread · Overview").click();
  await expect(page.getByLabel("Stop after section")).toHaveValue("2");
  await openTool(page,"Changes");
  await button("Save checkpoint").click();
  await expect(page.locator(".course-view")).toContainText("No tracked changes");
  await put(body.replace("one sequence", "an ordered sequence"));
  await page.reload();
  await expect(page.locator(".ProseMirror").first()).toContainText("ordered sequence");
  await openTool(page,"Changes");
  await expect(page.locator(".course-view")).toContainText("Passage changed");
  await expect(page.locator(".course-view")).toContainText("Requires thread");
  await page.getByText("Show impact graph").first().click();
  await graph.getByText("Trace", { exact: true }).click();
  await expect(graph.locator("+ div pre")).toContainText("Requires: Thread");
  await button("Update checkpoint").click();
  await button("Replace checkpoint").click();
  await expect(page.locator(".course-view")).toContainText("No tracked changes");
});
