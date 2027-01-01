// What a document, or a model's reply, can make the browser load from the web. The outside site
// and Amanuensis are both servers on this computer, on random ports, and the site keeps count.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { createServer as createDevServer } from "vite";
import { audit } from "./accessibility";
import { openTool } from "./openTool";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

interface Site {
  port: number;
  /** An address on the outside site. */
  at: (name: string) => string;
  /** What has been asked for, by name. */
  hits: string[];
}

const test = base.extend<{ hits: string[] }, { site: Site; server: string; offlineServer: string }>({
  site: [
    async ({}, give) => {
      const hits: string[] = [];
      const site = createServer((req, res) => {
        hits.push(req.url!.slice(1));
        res.writeHead(200, { "content-type": req.url!.endsWith(".css") ? "text/css" : "image/png", "access-control-allow-origin": "*" }).end(req.url!.endsWith(".css") ? "" : PNG);
      });
      await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
      const { port } = site.address() as AddressInfo;
      await give({ port, at: (name) => `http://pictures.test:${port}/${name}`, hits });
      site.close();
    },
    { scope: "worker" },
  ],
  // The browser finds the outside site by the same name as the server does.
  launchOptions: [async ({}, give) => give({ args: ["--host-resolver-rules=MAP pictures.test 127.0.0.1"] }), { scope: "worker" }],
  server: [async ({}, give) => serve("", give), { scope: "worker" }],
  offlineServer: [async ({}, give) => serve("1", give), { scope: "worker" }],
  baseURL: async ({ server }, give) => give(server),
  hits: async ({ site }, give) => {
    site.hits.length = 0;
    await give(site.hits);
  },
});

async function serve(offline: string, give: (url: string) => Promise<void>) {
  const child = spawn(process.execPath, ["--import", "tsx", "e2e/pictures-server.ts"], { env: { ...process.env, AMANUENSIS_OFFLINE: offline }, stdio: ["ignore", "pipe", "inherit"] });
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout.on("data", (d) => {
      const at = /server on (http:\S+)/.exec(String(d))?.[1];
      if (at) resolve(at);
    });
    child.once("exit", () => reject(new Error("The server stopped.")));
  });
  await give(url);
  child.kill();
}

async function open(page: Page, markdown: string, mode = "technical") {
  const { id } = await (await page.request.post("/api/docs", { data: { title: "Pictures", mode } })).json();
  await page.request.put("/api/docs/" + id, { data: { markdown } });
  await page.goto("/?doc=" + id);
  await expect(page.locator(".ProseMirror").first()).toContainText("Last words");
  return id as string;
}

/** Every way we know to ask for something from the web, in Markdown, HTML, CSS and SVG. */
const everything = (site: Site, where: string) => {
  const at = (name: string) => site.at(`${where}-${name}`);
  return `# Pictures

![A linked picture](${at("figure.png")})

Words with a ![small](${at("inline.png")}) picture, and [a link](${at("link.png")}).

![No scheme](${at("no-scheme.png").replace("http:", "")})

<img src="${at("html.png")}" srcset="${at("srcset.png")} 2x">

<div style="background-image: url(${at("style-attribute.png")})">Styled</div>

<style>@import url("${at("import.css")}"); body { background: url(${at("style-tag.png")}) }</style>

<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><image href="${at("svg.png")}" width="20" height="20"/></svg>

<video src="${at("video.mp4")}" poster="${at("poster.png")}"></video>

<table background="${at("background.png")}"><tr><td>Old HTML</td></tr></table>

<input type="image" src="${at("input.png")}">

| Cell |
| --- |
| ![In a table](${at("table.png")}) |

Last words.[^1]

[^1]: A note with ![its own](${at("footnote.png")}) picture.
`;
};

/** Long enough for a picture to have been asked for. */
const settle = (page: Page) => page.waitForTimeout(700);

const event = (text: string) => ({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "text", text })}\n\ndata: {"type":"done"}\n\n` });

async function askFor(page: Page, reply: string) {
  await page.route("**/api/chat", (r) => r.fulfill(event(reply)));
  await page.locator("#workspace-ask").fill("Which picture would help?");
  await page.locator("#workspace-ask").press("Enter");
  await expect(page.locator(".desk-answer").last()).toContainText("Last words");
}

test.describe("in Local only", () => {
  test("opening, writing in and pointing at a document loads nothing from the web", async ({ page, site, hits }) => {
    await open(page, everything(site, "editor"));
    await page.locator(".footnote-ref").first().hover();
    await settle(page);
    await page.locator(".ProseMirror a").first().hover();
    await settle(page);
    expect(hits).toEqual([]);
  });

  test("the Markdown view and Preview load nothing from the web", async ({ page, site, hits }) => {
    await open(page, everything(site, "views"));
    hits.length = 0; // the editor has a test of its own
    await page.getByRole("tab", { name: "Markdown" }).click();
    await expect(page.locator(".cm-content").first()).toContainText("pictures.test");
    await settle(page);
    expect(hits).toEqual([]);
    await page.getByRole("tab", { name: "Preview" }).click();
    await expect(page.frameLocator(".preview iframe").locator("body")).toContainText("Last words");
    await settle(page);
    expect(hits).toEqual([]);
  });

  test("history, replay, editions and the library load nothing from the web", async ({ page, site, hits }) => {
    const id = await open(page, everything(site, "older"));
    await page.request.post(`/api/docs/${id}/history`, { data: { name: "First" } });
    await page.request.put("/api/docs/" + id, { data: { markdown: "# Pictures\n\nLast words, changed." } });
    await page.request.post(`/api/library/${id}?name=notes.md`, { headers: { "content-type": "application/octet-stream" }, data: everything(site, "library") });
    await page.reload();
    await expect(page.locator(".ProseMirror").first()).toContainText("changed");
    hits.length = 0;
    await page.getByTitle("History: earlier versions").click();
    await expect(page.getByRole("dialog")).toContainText("older-figure.png");
    await settle(page);
    await page.keyboard.press("Escape");
    for (const tool of ["Replay", "sources"] as const) {
      await openTool(page, tool);
      await settle(page);
    }
    expect(hits).toEqual([]);
  });

  test("the editions tool loads nothing from the web", async ({ page, site, hits }) => {
    await open(page, "---\ntitle: Pictures\nmode: curriculum\n---\n\n" + everything(site, "editions"), "curriculum");
    hits.length = 0;
    await openTool(page, "Editions");
    await expect(page.locator(".production .prod-box").first()).toContainText("Last words");
    await settle(page);
    expect(hits).toEqual([]);
  });

  test("a diagram or an illustration loads nothing from the web", async ({ page, site, hits }) => {
    const at = (n: string) => site.at("diagram-" + n);
    await open(
      page,
      "# Diagrams\n\n```mermaid\nflowchart LR\n  a@{ img: \"" + at("shape.png") + "\", label: \"Shape\", h: 60, w: 60 }\n  a --> b[\"<img src='" + at("label.png") + "'> Label\"]\n```\n\n" +
        "```mermaid\n%%{init: {\"themeCSS\": \"@import url(" + at("theme.css") + "); rect { background: url(" + at("theme.png") + ") }\"}}%%\nflowchart LR\n  c --> d\n```\n\n" +
        '```illustration\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><style>@import url("' + at("illustration.css") + '");</style><image href="' + at("illustration.png") + '" width="20" height="20"/><rect width="5" height="5" fill="url(' + at("fill.svg") + '#a)"/></svg>\n```\n\nLast words.',
    );
    // Drawn, or said to have a mistake.
    await expect.poll(() => page.locator(".fig-area").evaluateAll((all) => all.every((a) => a.querySelector("img")!.src || a.querySelector(".fig-problem")!.textContent))).toBe(true);
    await settle(page);
    await page.locator(".fig-area").last().hover();
    await page.locator(".fig-area").last().getByRole("button", { name: "Edit" }).click();
    await settle(page);
    expect(hits).toEqual([]);
  });

  test("a model's reply loads nothing from the web", async ({ page, site, hits }) => {
    await open(page, "# Reply\n\nLast words.");
    await askFor(page, everything(site, "reply"));
    await settle(page);
    expect(hits).toEqual([]);
  });
});

/** Put everything that can load something straight into the page, past all cleaning. */
async function plant(page: Page, site: Site) {
  await page.evaluate((at) => {
    const box = document.createElement("div");
    box.innerHTML = `<img src="${at}img"><style>@import url("${at}import.css"); @font-face { font-family: far; src: url(${at}font) } body { background: url(${at}css); font-family: far }</style>
      <svg><image href="${at}svg"/></svg><video src="${at}video" poster="${at}poster"></video><audio src="${at}audio"></audio><iframe src="${at}frame"></iframe>
      <object data="${at}object"></object><embed src="${at}embed"><link rel="stylesheet" href="${at}link.css"><link rel="prefetch" href="${at}prefetch"><input type="image" src="${at}input">`;
    document.body.append(box);
    const script = document.createElement("script");
    script.src = at + "script.js";
    document.body.append(script);
    const inner = document.createElement("iframe");
    inner.srcdoc = `<img src="${at}inner">`; // as Preview shows a page
    document.body.append(inner);
    void fetch(at + "fetch").catch(() => {});
    navigator.sendBeacon(at + "beacon", "words");
  }, site.at("barred-"));
  await settle(page);
}

test("the page itself is barred from other sites, whatever gets into it and whatever the tab allows", async ({ page, site, hits }) => {
  await open(page, "# Barred\n\nLast words.");
  await allowCloud(page);
  await plant(page, site);
  expect(hits).toEqual([]);
});

test("so is the page that npm run dev serves", async ({ page, site, hits, server }) => {
  test.setTimeout(90_000); // Vite prepares the packages first
  process.env.AMANUENSIS_API = server;
  const cacheDir = mkdtempSync(join(tmpdir(), "amanuensis-vite-"));
  const vite = await createDevServer({ cacheDir, logLevel: "error", server: { port: 0, host: "127.0.0.1" } });
  try {
    await vite.listen();
    const { port } = vite.httpServer!.address() as AddressInfo;
    const refused: string[] = [];
    page.on("console", (m) => m.type() === "error" && refused.push(m.text()));
    await page.goto(`http://127.0.0.1:${port}/`);
    await expect(page.getByRole("button", { name: "Local only" })).toBeVisible({ timeout: 60_000 });
    expect(refused.filter((m) => /Content Security Policy/.test(m))).toEqual([]);
    await plant(page, site);
    expect(hits).toEqual([]);
  } finally {
    await vite.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

const ONE = (site: Site, name: string) => `# One\n\n![A view](${site.at(name)}){#fig:view width=50%}\n\nBeside ![a small one](${site.at("small-" + name)}) it.\n\nLast words.\n`;

const warning = (page: Page) => page.getByRole("dialog", { name: /Data will leave this computer/ });

async function approve(page: Page, address: string) {
  await expect(warning(page)).toContainText(address);
  await warning(page).getByRole("checkbox").check();
  await warning(page).getByRole("button", { name: "Send once" }).click();
}

async function allowCloud(page: Page) {
  await page.getByRole("button", { name: "Local only" }).click();
  await page.getByRole("button", { name: "Allow cloud requests with individual approval" }).click();
  await page.getByRole("button", { name: "Done" }).click();
}

test("Show this picture asks first, then shows it without changing the document", async ({ page, site, hits }) => {
  const markdown = ONE(site, "view.png");
  const id = await open(page, markdown);
  const figure = page.locator(".ProseMirror figure.fig");
  await expect(figure).toContainText(site.at("view.png"));
  await expect(page.locator(".inline-web-picture")).toContainText(site.at("small-view.png"));
  await audit(page, ".ProseMirror figure.fig");
  const show = figure.getByRole("button", { name: "Show this picture" });

  await show.click();
  await expect(warning(page)).toContainText(site.at("view.png"));
  expect(hits).toEqual([]);
  await warning(page).getByRole("button", { name: "Cancel" }).click();
  await expect(show).toBeVisible();
  expect(hits).toEqual([]);

  await show.click();
  await approve(page, site.at("view.png"));
  await expect.poll(() => figure.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1);
  await expect(figure.getByRole("button", { name: "Show this picture" })).toHaveCount(0);
  expect(hits).toEqual(["view.png"]);

  // Seen once, it stays for as long as the page is open. The other one still waits.
  await page.getByRole("tab", { name: "Markdown" }).click();
  await page.getByRole("tab", { name: "Write" }).click();
  await expect(page.locator(".inline-web-picture button")).toBeVisible();
  await settle(page);
  expect(hits).toEqual(["view.png"]);
  await page.locator(".ProseMirror").getByText("Last words.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" More.");
  const saved = async () => (await (await page.request.get("/api/docs/" + id)).json()).markdown;
  await expect.poll(saved).toContain("More.");
  expect((await saved()).replace(" More.", "")).toBe(markdown);
});

test("with cloud requests allowed, a document's pictures load by themselves until Local only returns", async ({ page, site, hits }) => {
  await open(page, ONE(site, "allowed.png"));
  await allowCloud(page);
  await expect.poll(() => [...hits].sort()).toEqual(["allowed.png", "small-allowed.png"]);
  await expect(page.locator(".ProseMirror figure.fig img")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".inline-web-picture img")).toHaveAttribute("src", /^blob:/);
  await page.reload();
  await expect(page.locator(".ProseMirror figure.fig").getByRole("button", { name: "Show this picture" })).toBeVisible();
  expect(hits).toHaveLength(2);
});

test("a picture that can't be fetched says why", async ({ page, hits }) => {
  await open(page, "![Inside](http://127.0.0.1:9/inside.png)\n\nLast words.");
  await page.getByRole("button", { name: "Show this picture" }).click();
  await approve(page, "http://127.0.0.1:9/inside.png");
  await expect(page.locator(".ProseMirror figure.fig")).toContainText("Refusing to read a local-network address.");
  expect(hits).toEqual([]);
});

test("a picture in a model's reply waits for the author, even with cloud requests allowed", async ({ page, site, hits }) => {
  await open(page, "# Reply\n\nLast words.");
  await allowCloud(page);
  // The address is how private words would leave, so all of it is on show.
  const address = site.at("reply.png?words=" + "private".repeat(12));
  await askFor(page, `![Look](${address})\n\nLast words.`);
  const notice = page.locator(".desk-answer .web-picture");
  await expect(notice).toContainText(address);
  await settle(page);
  expect(hits).toEqual([]);
  await notice.getByRole("button", { name: "Show this picture" }).click();
  await expect(warning(page)).toContainText(address);
  await settle(page);
  expect(hits).toEqual([]);
  await approve(page, address);
  await expect(page.locator(".desk-answer img")).toHaveAttribute("src", /^blob:/);
  expect(hits).toHaveLength(1);
});

test("with cloud requests allowed, an edition shows the document's pictures", async ({ page, site }) => {
  await open(page, `---\ntitle: Pictures\nmode: curriculum\n---\n\n${ONE(site, "edition.png")}`, "curriculum");
  await allowCloud(page);
  await openTool(page, "Editions");
  await expect(page.locator(".production .prod-box img").first()).toHaveAttribute("src", /^blob:/);
});

test.describe("offline", () => {
  test.use({ baseURL: async ({ offlineServer }, give) => give(offlineServer) });
  test("a picture on the web shows its address and offers nothing", async ({ page, site, hits }) => {
    await open(page, ONE(site, "offline.png"));
    await expect(page.locator(".ProseMirror figure.fig")).toContainText(site.at("offline.png"));
    await expect(page.getByRole("button", { name: "Show this picture" })).toHaveCount(0);
    expect(hits).toEqual([]);
  });
});
