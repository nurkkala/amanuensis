import { afterAll, expect, it } from "vitest";
import { liveServer } from "./live-server.js";

const server = await liveServer("unused");
afterAll(() => server.close());

const send = (path: string, init: RequestInit) => fetch(server.url + path, init);
const json = { "content-type": "application/json" };

it("answers a request it can't read with a short JSON error, without local paths", async () => {
  const bad: [string, RequestInit, number][] = [
    ["/api/docs", { method: "POST", headers: json, body: '{"title": ' }, 400],
    ["/api/docs/%E0%A4%A", {}, 400],
    ["/api/docs", { method: "POST", headers: json, body: JSON.stringify({ title: "x".repeat(21 * 1024 * 1024) }) }, 413],
  ];
  for (const [path, init, status] of bad) {
    const res = await send(path, init);
    const body = await res.text();
    expect(res.status, body.slice(0, 200)).toBe(status);
    expect(body).not.toMatch(/node_modules|[/\\]server[/\\]/);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(Object.keys(JSON.parse(body))).toEqual(["error"]);
  }
});
