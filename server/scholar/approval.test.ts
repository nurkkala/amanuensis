import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, expect, it } from "vitest";
import { ASK, privateApp } from "../test-app.js";
import { get } from "./http.js";

let served = 0;
const service = createServer((_req, res) => {
  served++;
  res.end("a record");
});
await new Promise<void>((r) => service.listen(0, "127.0.0.1", r));
const record = (n: number) => `http://127.0.0.1:${(service.address() as AddressInfo).port}/${n}`;
const app = await privateApp((a) =>
  a.post("/lookup", async (req, res) => {
    try {
      res.send(await get("doi", req.body.url));
    } catch (err) {
      res.status(403).send((err as Error).message);
    }
  }),
);
afterAll(() => {
  app.close();
  service.close();
});

it("lets later lookups through after one was blocked and another declined", async () => {
  const blocked = await app.post("/lookup", { url: record(1) });
  expect(await blocked.text()).toContain("Local only");

  const second = app.post("/lookup", { url: record(2) }, ASK);
  const declined = (await app.asked()).id;
  await app.decide(declined, false);
  expect((await second).status).toBe(403);
  expect(served).toBe(0);

  const third = app.post("/lookup", { url: record(3) }, { ...ASK }, AbortSignal.timeout(3000));
  await app.decide((await app.asked(declined)).id, true);
  expect(await (await third).text()).toBe("a record");
  expect(served).toBe(1);
});
