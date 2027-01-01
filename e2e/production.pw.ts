import {openTool} from "./openTool";
import { audit } from "./accessibility";
import { unzipSync, strFromU8 } from "fflate";
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
test("save, reload and inspect authoring tools", async ({ page, request }) => {
  page.on("dialog",dialog=>dialog.accept());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { id } = await (await request.post("/api/docs", { data: { title: "Production trial", mode: "curriculum" } })).json();
  const markdown =
    "---\ntitle: Production trial\nmode: curriculum\n---\n\n## Foundations {.unit}\n\n### First {.lesson}\n\nThread: A sequence.\n\n#### Try {.lab}\n\nRequires: Thread\n\n#### Answer key {.instructor}\n\nSecret content.\n\n## Further {.unit}\n\n### Second {.lesson}\n\nFuture material.";
  await request.put("/api/docs/" + id, { data: { markdown } });
  await page.addInitScript((id) => localStorage.setItem("am-doc", id), id);
  await page.goto("/");
  const button = (name: string) => page.locator(".workshop").getByRole("button", { name, exact: true });
  const click = async (name: string) => button(name).click();
  const open = async () => {
    await expect(page.locator(".ProseMirror").first()).toContainText("Future material");

  };
  await open();
  await openTool(page,"Memory");
  await page.getByLabel("Editorial rule").fill("Use learning outcome.");
  await click("Save rule");
  await expect(button("Disable")).toBeVisible();
  const old = await request.post("/api/records/" + id, {
    data: { scope: "Document", rev: null, item: { kind: "Rule", id: "old", name: "old", body: "old", at: 1 } },
  });
  expect(old.ok()).toBeFalsy();
  await openTool(page,"Revisions");
  await page.getByLabel("Revision request").fill("Rework these topics");
  await click("Generate plan");
  await expect(page.locator(".production")).toContainText("sample edits");
  await page.locator(".plan-choice").getByText("Apply",{exact:true}).click();
  await expect(button("Save previewed changes")).toBeVisible();
  await openTool(page,"Canvas");
  await click("First");
  await page
    .locator(".production")
    .getByRole("button", { name: /Move here/ })
    .last()
    .click();
  await click("Save layout");
  if (process.env.CANVAS_SHOT) await page.screenshot({ path: process.env.CANVAS_SHOT });
  await openTool(page,"Debug");
  await expect(page.locator(".production")).toContainText("checks need attention");
  await openTool(page,"Materials");
  await click("Generate and save");
  await expect(page.getByLabel("Edit resource")).toBeVisible();
  await page.getByText("Graded question bank · QTI").click();
  await expect(button("Download 2 QTI items")).toBeEnabled();
  await openTool(page,"Editions");
  await expect(page.locator(".production .prod-box")).toContainText("Future material");
  await expect(page.locator(".production .prod-box")).not.toContainText("Secret content.");
  await page.getByLabel("Edition", { exact: true }).selectOption("LMS");
  const download = page.waitForEvent("download");
  await click("Download preview");
  const file = await download;
  expect(file.suggestedFilename()).toBe("LMS.zip");
  const zip = unzipSync(readFileSync(await file.path()));
  expect(strFromU8(zip["imsmanifest.xml"])).toContain("index.html");
  expect(strFromU8(zip["index.html"])).not.toContain("Secret content.");
  const coursePage = await page.context().newPage();
  await coursePage.setContent(strFromU8(zip["index.html"]));
  await expect(coursePage.locator("main")).toContainText("Future material");
  await audit(coursePage, "html");
  await coursePage.close();
  await openTool(page,"Experiments");
  await page.getByText("Programming lab · JavaScript").click();
  await click("Run tests");
  await expect(page.locator(".production")).toContainText("Pass · solve", { timeout: 9000 });
  await expect(page.locator(".prod-bars button")).toHaveCount(10);
  await expect(page.locator(".production")).toContainText("Execution timeline");
  await page.getByLabel("Expected speedup").fill("3.33333");
  await expect(page.locator(".production")).toContainText("Matches");
  await click("Save experiment");
  await openTool(page,"Atlas");
  await click("Index library");
  await expect(page.locator(".production")).toContainText("Library connections");
  await openTool(page,"Profiles");
  const req = page.waitForRequest("**/api/compose");
  await click("Compare attempts");
  const body = (await req).postDataJSON();
  expect(body.context).toBeUndefined();
  expect(body.source).not.toMatch(/Secret content|Future material/);
  await expect(page.locator(".production")).toContainText("Sample response");
  await openTool(page,"Debate");
  await click("Convene reviewers");
  await expect(page.locator(".production")).toContainText("Decision record", { timeout: 12000 });
  await expect(button("Convene reviewers")).toBeEnabled();
  await page.reload();
  await open();
  await openTool(page,"Memory");
  await expect(page.locator(".production")).toContainText("Use learning outcome.");
  await openTool(page,"Revisions");
  await page.getByText("Saved plans").click();
  await click("Rework these topics");
  await page.locator(".plan-choice").getByText("Apply",{exact:true}).click();
  await click("Save previewed changes");
  await expect(page.locator(".ProseMirror").first()).toContainText("What evidence supports");
  expect(errors).toEqual([]);
});
test("PowerPoint download contains native slides", async ({ request }) => {
  const result = await request.post("/api/slides", {
    data: { markdown: "# Scheduling\n\n- Work queues\n\n---\n\n# Practice\n\n- Predict the schedule" },
  });
  if (result.status() === 400 && (await result.text()).includes("Install Pandoc")) {
    test.skip();
    return;
  }
  expect(result.ok()).toBeTruthy();
  const files = unzipSync(await result.body());
  expect(strFromU8(files["ppt/slides/slide1.xml"])).toContain("Scheduling");
  expect(strFromU8(files["ppt/slides/slide2.xml"])).toContain("Practice");
});
