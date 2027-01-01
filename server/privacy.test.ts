import { expect, it, afterAll, vi } from "vitest";
import express from "express";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privacy, authorizeModel } from "./privacy";
import { localCandidate, identity, type Pending } from "../shared/privacy";
import { checkTitles } from "../shared/unit";
const dir = mkdtempSync(join(tmpdir(), "privacy-"));
process.env.AMANUENSIS_DOCS = dir;
process.env.AMANUENSIS_DATA = dir;
writeFileSync(join(dir, "one.md"), "# SECRET");
const { curriculum } = await import("./routes/curriculum");
const { records } = await import("./routes/production");
const { backendById } = await import("./settings");
const app = express();
app.use(express.json(), privacy, curriculum);
const local = { ...backendById("ollama").config, model: "local" };
app.post("/test", async (req, res) => {
  try {
    await authorizeModel(req.body.local ? local : backendById("claude-cli").config, "trial", false);
    res.json(true);
  } catch {
    res.status(403).json(false);
  }
});
app.post("/investigation", async (req, res) => {
  const { investigate } = await import("./investigate");
  try {
    res.json(await investigate(backendById("claude-cli"), req.body, new AbortController().signal));
  } catch {
    res.status(403).json(false);
  }
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const url = "http://127.0.0.1:" + (server.address() as { port: number }).port;
function post(path: string, body: unknown, headers = {}) {
  return fetch(url + path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-tab": "a", ...headers },
    body: JSON.stringify(body),
  });
}
async function pending(tab = "a"): Promise<Pending | null> {
  return (await fetch(url + "/privacy/pending", { headers: { "x-tab": tab } })).json();
}
it("fails closed for cloud, unconfirmed loopback, remote services and cloud-tagged Ollama", async () => {
  expect((await post("/test", {})).status).toBe(403);
  expect((await post("/test", { local: true })).status).toBe(403);
  expect((await post("/test", { local: true }, { "x-local-model": identity(local) })).ok).toBe(true);
  expect(localCandidate({ ...local, baseUrl: "http://localhost.example.com" })).toBe(false);
  expect(localCandidate({ ...local, model: "foo:cloud" })).toBe(false);
  expect(() =>
    checkTitles("- Compute speedup using protected methods", ["Compute speedup using protected methods"]),
  ).toThrow();
});
it("requires a fresh tab-bound decision and refuses cancellation", async () => {
  const task = post("/test", {}, { "x-cloud": "ask" });
  await vi.waitFor(async () => expect(await pending()).toBeTruthy());
  expect(await pending("b")).toBeNull();
  const id = (await pending())!.id;
  expect((await post("/privacy/decision", { id, allow: true }, { "x-tab": "b" })).status).toBe(409);
  await post("/privacy/decision", { id, allow: false });
  expect((await task).status).toBe(403);
  expect((await post("/privacy/decision", { id, allow: true })).status).toBe(409);
});
it("requires a new approval before each requested read leaves the local server", async () => {
  const { ClaudeCliBackend } = await import("./backends/cli");
  const spy = vi.spyOn(ClaudeCliBackend.prototype, "generateJson").mockResolvedValue({
    data: { tool: "findDefinitions", answer: "" },
    sources: [],
  });
  const packet = {
    question: "Is the term defined?",
    focus: "Introduction",
    facts: [
      { tool: "findDefinitions", result: "unreleased definition" },
      { tool: "inspectPassage", result: "other content" },
    ],
  };
  try {
    expect((await post("/investigation", packet)).status).toBe(403);
    const request = post("/investigation", packet, { "x-cloud": "ask" });
    await vi.waitFor(async () => expect(await pending()).toBeTruthy());
    const first = (await pending())!;
    expect(first.content).not.toContain("unreleased definition");
    expect(spy).not.toHaveBeenCalled();
    await post("/privacy/decision", { id: first.id, allow: true });
    await vi.waitFor(async () => expect((await pending())?.content).toContain("unreleased definition"));
    const second = (await pending())!;
    expect(second.id).not.toBe(first.id);
    expect(second.content).not.toContain("other content");
    await post("/privacy/decision", { id: second.id, allow: false });
    expect((await request).status).toBe(403);
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
});
it("sends only approved titles, even with private outcomes and rules available", async () => {
  const data = {
    lesson: "Concurrency",
    topic: "Thread pools",
    backend: "claude-cli",
  };
  const path = "/private/research/one/plan";
  const body = JSON.stringify({
    outcomes: "SECRET competency",
    lessons: [{ lesson: data.lesson, topics: [data.topic] }],
    briefs: [],
  });
  records("one", {
    scope: "Document",
    rev: null,
    item: { name: "SECRET", id: "plan", at: 1, kind: "Private unit", body },
  });
  const { ClaudeCliBackend } = await import("./backends/cli");
  const spy = vi.spyOn(ClaudeCliBackend.prototype, "generateJson").mockRejectedValue(Error("mock stopped"));
  expect((await post(path, { ...data, context: { secret: true } })).ok).toBe(false);
  expect((await post(path, { ...data, topic: "different" })).ok).toBe(false);
  const request = post(path, data);
  await vi.waitFor(async () => expect(await pending()).toBeTruthy());
  const approval = (await pending())!;
  expect(approval.content).not.toContain("SECRET");
  expect(spy).not.toHaveBeenCalled();
  await post("/privacy/decision", { id: approval.id, allow: true });
  await request;
  expect(spy).toHaveBeenCalledTimes(1);
  expect(JSON.parse(spy.mock.calls[0][0].prompt)).toEqual({
    lesson: data.lesson,
    topic: data.topic,
  });
  spy.mockRestore();
});
it("keeps private units out of the general record view and blocks confidential names", async () => {
  const { visibleRecords } = await import("./routes/production");
  const empty = visibleRecords("one", false);
  expect(JSON.stringify(empty)).not.toContain("SECRET");
  const privateCopy = visibleRecords("one", true).Document!;
  const entry = { kind: "Rule", id: "rule", name: "test", body: "Local", at: 1 };
  visibleRecords("one", false, { scope: "Document", rev: empty.Document!.rev, item: entry });
  expect(visibleRecords("one", true).Document!.rev).toBe(privateCopy.rev);
  expect(() => visibleRecords("one", false, { scope: "Document", rev: null, item: entry })).toThrow(/Newer/);
  expect(() => checkTitles("Practice on private data", ["Analysis", "Project THISTLE"], "thistle")).toThrow(/private term/i);
});
