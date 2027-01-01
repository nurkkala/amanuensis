import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportResult } from "../../shared/export.js";
import { ASK, privateApp } from "../test-app.js";

// Every name looked up is noted, and leads to this machine, which the guard then refuses.
// So nothing here can reach the web, and a lookup means the export tried to.
const { lookups } = vi.hoisted(() => ({ lookups: [] as string[] }));
const home = { address: "127.0.0.1", family: 4 };
vi.mock("node:dns", async (original) => ({
  ...(await original<typeof import("node:dns")>()),
  lookup: (host: string, _opts: unknown, done: (err: null, found: (typeof home)[]) => void) => {
    lookups.push(host);
    done(null, [home]);
  },
}));
vi.mock("node:dns/promises", async (original) => ({
  ...(await original<typeof import("node:dns/promises")>()),
  lookup: async (host: string) => {
    lookups.push(host);
    return [home];
  },
}));

const dir = mkdtempSync(path.join(os.tmpdir(), "am-remote-images-"));
process.env.AMANUENSIS_DOCS = dir;
process.env.AMANUENSIS_DATA = path.join(dir, "data");
writeFileSync(path.join(dir, "trip.md"), "# Trip\n\n![One](https://one.test/a.png)\n\n![Two](http://two.test/b.png)\n\n![Again](https://one.test/a.png)\n");

const { exportRouter } = await import("../routes/export.js");
const { fetchImages } = await import("./images.js");
const { findPandoc } = await import("./tools.js");
const pandoc = await findPandoc();
const app = await privateApp((a) => a.use("/export", exportRouter));
afterAll(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => void (lookups.length = 0));

const run = (headers = {}) => app.post("/export/trip", { options: { format: "html", remoteImages: true }, remember: false }, headers);

describe.skipIf(!pandoc || pandoc.tooOld)("exporting a document with images on the web", () => {
  it("makes no outside request in Local only, and says so", async () => {
    const res = await run();
    expect(lookups).toEqual([]);
    expect(res.status).toBe(200);
    const { warnings } = (await res.json()) as ExportResult;
    expect(warnings).toHaveLength(2);
    for (const w of warnings) expect(w.detail).toContain("blocked by Local only");
  });

  it("asks once for all of them, naming each address, and waits for the answer", async () => {
    const made = run(ASK);
    const request = await app.asked();
    expect(request.content.split("\n")).toEqual(["https://one.test/a.png", "http://two.test/b.png"]);
    expect(lookups).toEqual([]);
    await app.decide(request.id, true);
    expect((await made).status).toBe(200);
    expect(lookups.sort()).toEqual(["one.test", "two.test"]);
  });

  it("leaves them out when the author declines", async () => {
    const made = run(ASK);
    await app.decide((await app.asked()).id, false);
    const { warnings } = (await (await made).json()) as ExportResult;
    expect(warnings).toHaveLength(2);
    expect(lookups).toEqual([]);
  });
});

describe("downloading images", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const site = http.createServer((req, res) => {
    if (req.url === "/moved.png") return void res.writeHead(302, { location: "/a.png" }).end();
    if (req.url === "/a.png") return void res.end(PNG);
    if (req.url === "/page") return void res.end("<p>Not a picture</p>");
    if (req.url === "/big.png") return void res.end(Buffer.alloc(26 * 1024 * 1024));
    res.writeHead(404).end();
  });
  afterAll(() => void site.close());

  it("gives each address its picture or the reason there is none", async () => {
    await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
    const at = (p: string) => `http://pictures.test:${(site.address() as AddressInfo).port}${p}`;
    // Pretend this machine is a public site.
    const got = await fetchImages(["/a.png", "/moved.png", "/page", "/big.png", "/gone.png"].map(at), { resolve: async () => ["127.0.0.1"], isBlocked: () => false });
    for (const p of ["/a.png", "/moved.png"]) expect(got.get(at(p))).toMatchObject({ type: "png", data: PNG });
    expect(String(got.get(at("/page")))).toContain("isn't an image");
    expect(String(got.get(at("/big.png")))).toContain("too large");
    expect(String(got.get(at("/gone.png")))).toContain("answered 404");
  });
});
