// Typing while one document gives way to another, with a server that is slow to save and to load.
import { test, expect, type APIRequestContext, type Page, type Route } from "@playwright/test";

const make = async (request: APIRequestContext, title: string) => {
  const { id } = await (await request.post("/api/docs", { data: { title, mode: "technical" } })).json();
  await request.put("/api/docs/" + id, { data: { markdown: `---\ntitle: ${title}\n---\n\nText of ${title}.\n` } });
  return id as string;
};
const file = async (request: APIRequestContext, id: string) => (await (await request.get("/api/docs/" + id)).json()).markdown as string;

/** Hold every `method` request for a document until released. */
async function hold(page: Page, method: string, id: string) {
  const waiting: Route[] = [];
  let open = false;
  await page.route("**/api/docs/" + id, (route) => {
    if (open || route.request().method() !== method) return route.continue();
    waiting.push(route);
    return undefined;
  });
  return {
    asked: () => expect.poll(() => waiting.length).toBeGreaterThan(0),
    release: async () => {
      open = true;
      for (const r of waiting.splice(0)) await r.continue();
    },
  };
}

async function start(page: Page, request: APIRequestContext) {
  const name = "Switch " + Math.random().toString(36).slice(2, 8);
  const [first, second] = [`${name} one`, `${name} two`];
  const a = await make(request, first);
  const b = await make(request, second);
  await page.addInitScript(() => localStorage.setItem("am-contents-pinned", "1"));
  await page.goto("/?doc=" + a);
  const prose = page.locator(".ProseMirror.prose");
  await expect(prose).toContainText(`Text of ${first}.`);
  const contents = page.locator("#desk-contents");
  const go = async (title: string) => {
    // Contents starts afresh when the document changes.
    await expect(async () => {
      const list = contents.getByRole("button", { name: "Documents", exact: false }).first();
      if (!(await contents.locator(".doc-item").count())) await list.click({ timeout: 1000 });
      await contents.locator(".doc-open:not([aria-current])").filter({ hasText: title }).click({ timeout: 1000 });
    }).toPass();
  };
  /** Type at the end of the text, as it is on screen. */
  const type = async (text: string) => {
    await prose.locator("p").last().click();
    await page.keyboard.press("End");
    await page.keyboard.type(text);
  };
  return { a, b, first, second, prose, go, type };
}

test("text typed while the last save and the next document are slow stays with its document", async ({ page, request }) => {
  const { a, b, first, second, prose, go, type } = await start(page, request);
  const saving = await hold(page, "PUT", a);
  const loading = await hold(page, "GET", b);
  await type(" Before.");
  await go(second);
  await saving.asked();
  await type(" While saving.");
  await saving.release();
  await loading.asked();
  await type(" While loading.");
  await loading.release();
  await expect(prose).toContainText(`Text of ${second}.`);
  await type(" In the second.");
  await expect.poll(() => file(request, a)).toContain(`Text of ${first}. Before. While saving. While loading.`);
  await expect.poll(() => file(request, b)).toContain(`Text of ${second}. In the second.`);
  expect(await file(request, a)).not.toContain("In the second");
  expect(await file(request, b)).not.toContain("While");
  await expect(page.locator(".safety-bar")).toHaveCount(0);
});

test("going back before the next document opens keeps the first one open", async ({ page, request }) => {
  const { a, b, first, second, prose, go, type } = await start(page, request);
  const loading = await hold(page, "GET", b);
  await type(" One.");
  await go(second);
  await loading.asked();
  await type(" Two.");
  await go(first);
  await loading.release();
  await page.waitForTimeout(500);
  await expect(prose).toContainText(`Text of ${first}. One. Two.`);
  await type(" Three.");
  await expect.poll(() => file(request, a)).toContain(`Text of ${first}. One. Two. Three.`);
  expect(await file(request, b)).toContain(`Text of ${second}.`);
  expect(await file(request, b)).not.toContain("Two.");
});

test("text that can't be saved during a switch is offered when the document is opened again", async ({ page, request }) => {
  const { a, b, first, second, prose, go, type } = await start(page, request);
  const loading = await hold(page, "GET", b);
  await go(second);
  await loading.asked();
  await page.route("**/api/docs/" + a, (route) => (route.request().method() === "PUT" ? route.abort() : route.continue()));
  await type(" Last words.");
  await loading.release();
  await expect(prose).toContainText(`Text of ${second}.`);
  await page.unroute("**/api/docs/" + a);
  await go(first);
  await page.getByRole("button", { name: "Restore them" }).click();
  await expect(prose).toContainText(`Text of ${first}. Last words.`);
  await expect.poll(() => file(request, a)).toContain("Last words.");
});
