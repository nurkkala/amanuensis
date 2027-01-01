import { expect, test } from "@playwright/test";

test("Write search keeps matches in the manuscript across formatting, code and table cells", async ({
  page,
  request,
}) => {
  const { id } = await (await request.post("/api/docs", { data: { title: "Finder", mode: "curriculum" } })).json();
  const markdown =
    "---\ntitle: Finder\nmode: curriculum\ncurriculum-level: course\n---\n\n# Keys {.unit}\n\n## Choose a key {.lesson}\n\nTry a **primary** key. Keyboards differ.\n\n| Name |\n| --- |\n| key |\n\n```sql\nSELECT key FROM t;\n```";
  await request.put("/api/docs/" + id, { data: { markdown } });
  await page.goto("/?doc=" + id);
  const editor = page.locator(".ProseMirror").first();
  await editor.getByText("primary", { exact: true }).click();
  const search = page.getByRole("search", { name: "Find in manuscript" });
  await page.keyboard.press("ControlOrMeta+f");
  await expect(search).toBeVisible();
  const query = search.getByRole("textbox");
  await query.fill("primary key");
  await expect(search).toContainText("1 of 1");
  await expect(search.locator(".find-location")).toContainText("Choose a key");
  await expect(editor.locator(".write-current")).toHaveCount(2);
  await query.fill("key");
  await expect(search).toContainText("of 6");
  await search.getByText("Whole words").click();
  await expect(search).toContainText("of 4");
  await expect(editor.locator(".cm-editor .write-hit")).toHaveCount(1);
  await search.getByText("Headings only").click();
  await expect(search).toContainText("1 of 1");
  await query.fill("KEY");
  await search.getByText("Match case").click();
  await expect(search).toContainText("No matches");
  await query.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(editor.locator(".write-hit")).toHaveCount(0);
  await page.getByRole("button", { name: "Find in manuscript", exact: true }).click();
  await query.fill("key");
  const before = await search.getByRole("status").innerText();
  await query.press("Enter");
  await expect(search.getByRole("status")).not.toHaveText(before);
  await query.press("Shift+Enter");
  await expect(search.getByRole("status")).toHaveText(before);
  await query.press("ControlOrMeta+g");
  await expect(search.getByRole("status")).not.toHaveText(before);
  await query.press("ControlOrMeta+Shift+g");
  await expect(search.getByRole("status")).toHaveText(before);
  await query.fill("primary key");
  await search.getByText("Select match").click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("primary key");
  await page.keyboard.press("ControlOrMeta+f");
  await expect(query).toHaveValue("primary key");
  await page.getByRole("tab", { name: "Markdown", exact: true }).click();
  await expect(search).toHaveCount(0);
  await expect(page.locator(".write-hit")).toHaveCount(0);
});
