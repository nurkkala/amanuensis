import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "amanuensis-assets-"));
process.env.AMANUENSIS_DOCS = path.join(dir, "docs");
process.env.AMANUENSIS_DATA = path.join(dir, "data");
const { authoring } = await import("./routes/authoring");
const { assetName } = await import("./assets");
const { restoreTrashed, trashDoc, listTrash, readDoc } = await import("./docs");
const docs = path.join(dir, "docs");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let base = "";
const app = express();
app.use(express.json());
app.use("/api", authoring);
const server = app.listen(0, "127.0.0.1");
beforeAll(async () => {
  await new Promise((r) => (server.listening ? r(0) : server.once("listening", r)));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assets`;
  for (const id of ["doc", "other"]) writeFileSync(path.join(docs, `${id}.md`), "Hi\n");
  writeFileSync(path.join(dir, "secret.png"), PNG);
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const put = (id: string, name: string, body: Buffer | string) => fetch(`${base}/${id}?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: new Uint8Array(Buffer.from(body)) });
const src = async (r: Response) => ((await r.json()) as { src: string }).src;

describe("storing pictures", () => {
  it("names them safely, by content rather than extension", async () => {
    expect(assetName("../../My Plöt (1).JPEG", "png")).toBe("my-plot-1.png");
    expect(assetName("图.png", "png")).toBe("image.png");
    expect(await src(await put("doc", "../../evil.html", PNG))).toBe("assets/doc/evil.png");
    expect(readFileSync(path.join(docs, "assets/doc/evil.png")).equals(PNG)).toBe(true);
  });
  it("keeps one copy of the same picture, and never overwrites another", async () => {
    expect(await src(await put("doc", "again.png", PNG))).toBe("assets/doc/evil.png");
    const svg = (n: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} 1"><path d="M0 0"/></svg>`;
    expect(await src(await put("doc", "a.svg", svg(1)))).toBe("assets/doc/a.svg");
    expect(await src(await put("doc", "a.svg", svg(2)))).toBe("assets/doc/a-2.svg");
    expect(readdirSync(path.join(docs, "assets/doc")).filter((f) => f.startsWith("."))).toEqual([]);
  });
  it("refuses what isn't a picture, too large, or for no document", async () => {
    expect((await put("doc", "x.png", "<html><script>1</script></html>")).status).toBe(400);
    expect((await put("doc", "x.png", "")).status).toBe(400);
    expect((await put("nope", "x.png", PNG)).status).toBe(404);
    expect((await put("..%2F..", "x.png", PNG)).status).toBe(400);
    const big = await put("doc", "x.png", Buffer.concat([PNG, Buffer.alloc(25 * 1024 * 1024 + 1)]));
    expect([big.status, ((await big.json()) as { error: string }).error]).toEqual([413, "The picture is larger than 25 MB."]);
  });
  it("copies from another document", async () => {
    const r = await fetch(`${base}/other/copy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ src: "assets/doc/evil.png" }) });
    expect(await src(r)).toBe("assets/other/evil.png");
    for (const bad of ["../secret.png", "assets/doc/../../../secret.png", "/etc/passwd"]) expect((await fetch(`${base}/other/copy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ src: bad }) })).status).toBe(400);
  });
});

describe("serving pictures", () => {
  it("serves an SVG that can't do anything", async () => {
    writeFileSync(path.join(docs, "assets/doc/by-hand.svg"), '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><rect width="1" height="1"/></svg>');
    const r = await fetch(`${base}/doc/by-hand.svg`);
    expect(r.headers.get("content-type")).toMatch("image/svg+xml");
    expect(r.headers.get("content-security-policy")).toMatch(/default-src 'none'.*sandbox/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await r.text()).not.toMatch(/script|onload/);
  });
  it("finds names with spaces, and subfolders", async () => {
    mkdirSync(path.join(docs, "assets/doc/sub"));
    writeFileSync(path.join(docs, "assets/doc/sub/my 100% plot.png"), PNG);
    expect((await fetch(`${base}/doc/sub/${encodeURIComponent("my 100% plot.png")}`)).status).toBe(200);
  });
  it("stays inside the document's folder", async () => {
    symlinkSync(path.join(dir, "secret.png"), path.join(docs, "assets/doc/link.png"));
    writeFileSync(path.join(docs, "assets/doc/fake.png"), "TOP SECRET");
    for (const bad of ["doc/link.png", "doc/fake.png", "doc/..%2F..%2Fdoc.md", "doc/%2e%2e%2fother%2fevil.png", "doc/..%252Fother%252Fevil.png", "doc/none.png", "..%2F/doc.md", "nope/evil.png"]) {
      const r = await fetch(`${base}/${bad}`);
      expect(r.status, bad).toBe(404);
      expect(await r.text()).not.toContain("TOP SECRET");
    }
  });
});

it("keeps pictures with a document through the trash, under a new name if need be", async () => {
  writeFileSync(path.join(docs, "doc.md"), "![A](assets/doc/evil.png)\n");
  trashDoc("doc");
  writeFileSync(path.join(docs, "doc.md"), "Another\n");
  const id = restoreTrashed(listTrash()[0].id);
  expect(id).toBe("doc-2");
  expect(readDoc(id)).toBe("![A](assets/doc-2/evil.png)\n");
  expect((await fetch(`${base}/doc-2/evil.png`)).status).toBe(200);
});
