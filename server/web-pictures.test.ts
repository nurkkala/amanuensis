// A picture linked from the web is fetched only after the author's choice, and never from this network.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { ASK, privateApp } from "./test-app.js";

// Every name looked up is noted, and leads to this machine, which the guard then refuses.
// So nothing here can reach the web, and a lookup means the server tried to.
const { lookups } = vi.hoisted(() => ({ lookups: [] as string[] }));
vi.mock("node:dns", async (original) => ({
  ...(await original<typeof import("node:dns")>()),
  lookup: (host: string, _opts: unknown, done: (err: null, found: { address: string; family: number }[]) => void) => {
    lookups.push(host);
    done(null, [{ address: "127.0.0.1", family: 4 }]);
  },
}));

const dir = mkdtempSync(path.join(os.tmpdir(), "am-web-pictures-"));
process.env.AMANUENSIS_DOCS = dir;
process.env.AMANUENSIS_DATA = path.join(dir, "data");
const { authoring } = await import("./routes/authoring.js");
const app = await privateApp((a) => a.use(authoring));
afterAll(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => void (lookups.length = 0));

const url = "https://one.test/a.png";
const get = (body: object, headers = {}) => app.post("/pictures/web", body, headers);

it("refuses in Local only, whoever asks", async () => {
  for (const body of [{ url }, { url, unasked: true }]) {
    const res = await get(body);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("Local only");
  }
  expect(lookups).toEqual([]);
});

it("shows the author the whole address and waits for the answer", async () => {
  const long = url + "?words=" + "private".repeat(40);
  const made = get({ url: long }, ASK);
  const request = await app.asked();
  expect(request).toMatchObject({ content: long, web: true });
  expect(lookups).toEqual([]);
  await app.decide(request.id, true);
  const res = await made;
  expect(lookups).toEqual(["one.test"]);
  expect(res.status).toBe(502);
  expect((await res.json()).error).toContain("local-network");
});

it("asks for nothing when the author declines", async () => {
  const made = get({ url }, ASK);
  await app.decide((await app.asked()).id, false);
  expect((await made).status).toBe(403);
  expect(lookups).toEqual([]);
});

it("loads the document's own pictures without asking once the tab allows external access", async () => {
  expect((await get({ url, unasked: true }, ASK)).status).toBe(502);
  expect(lookups).toEqual(["one.test"]);
  expect(await app.pending()).toBeNull();
});

it("takes only web addresses", async () => {
  for (const bad of ["file:///etc/passwd", "data:image/png;base64,AA", "assets/x/y.png", "", undefined]) expect((await get({ url: bad }, ASK)).status).toBe(400);
});
