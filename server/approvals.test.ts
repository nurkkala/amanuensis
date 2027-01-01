import { afterAll, afterEach, expect, it, vi } from "vitest";
import { approve } from "./privacy.js";
import { fetchPage } from "./scholar/http.js";
import { ASK, privateApp } from "./test-app.js";

const app = await privateApp((a) => {
  a.post("/send", (req, res) => approve("Somewhere", req.body.text, true).then(() => res.json(true), () => res.status(403).json(false)));
  a.post("/read", (_req, res) => void fetchPage("http://127.0.0.1/", undefined, 300).catch((err: Error) => res.send(err.message)));
});
afterEach(() => void vi.useRealTimers());
afterAll(() => app.close());

it("asks about requests made at the same time one after another, each on its own", async () => {
  const sent = ["one", "two", "three"].map(async (text) => ({ text, ok: (await app.post("/send", { text }, ASK)).ok }));
  const shown: string[] = [];
  let last: string | undefined;
  for (let i = 0; i < 3; i++) {
    const item = await app.asked(last);
    shown.push(item.content);
    if (last) expect((await app.decide(last, true)).status).toBe(409); // an earlier answer can't be used again
    await app.decide((last = item.id), item.content !== "two");
  }
  expect(shown.sort()).toEqual(["one", "three", "two"]);
  expect(await Promise.all(sent)).toEqual([{ text: "one", ok: true }, { text: "two", ok: false }, { text: "three", ok: true }]);
  expect(await app.pending()).toBeNull();
});

it("gives each request its two minutes from when it is shown", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const first = app.post("/send", { text: "first" }, ASK);
  const { id } = await app.asked();
  const second = app.post("/send", { text: "second" }, ASK);
  await new Promise((r) => setImmediate(r));
  await vi.advanceTimersByTimeAsync(110_000);
  await app.decide(id, true);
  expect((await first).ok).toBe(true);
  const next = await app.asked(id);
  await vi.advanceTimersByTimeAsync(110_000);
  expect((await app.pending())?.id).toBe(next.id);
  await vi.advanceTimersByTimeAsync(11_000);
  expect((await second).status).toBe(403);
});

it("drops a waiting request when its page goes away", async () => {
  const first = app.post("/send", { text: "first" }, ASK);
  const { id } = await app.asked();
  const gone = new AbortController();
  const second = app.post("/send", { text: "second" }, ASK, gone.signal).catch(() => null);
  await new Promise((r) => setTimeout(r, 50));
  gone.abort();
  await second;
  await new Promise((r) => setTimeout(r, 50));
  await app.decide(id, true);
  expect((await first).ok).toBe(true);
  expect(await app.pending()).toBeNull();
});

it("doesn't count the time spent deciding against a page's time limit", async () => {
  const read = app.post("/read", {}, ASK);
  const { id } = await app.asked();
  await new Promise((r) => setTimeout(r, 500));
  await app.decide(id, true);
  // Approved in good time, it gets as far as the check on the address.
  expect(await (await read).text()).toContain("local-network");
});
