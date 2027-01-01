import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { Settings } from "../shared/schemas.js";
import type { Backend, JsonRequest } from "./backends/types.js";
import { privateApp } from "./test-app.js";

const dir = mkdtempSync(join(tmpdir(), "am-evidence-"));
process.env.AMANUENSIS_DOCS = dir;
process.env.AMANUENSIS_DATA = join(dir, "data");
const library = vi.hoisted(() => ({ excerpts: [] as object[] }));
vi.mock("./library/evidence.js", async (original) => {
  const real = await original<typeof import("./library/evidence.js")>();
  return { ...real, libraryEvidence: async () => new real.LibraryEvidence("doc", library.excerpts as never) };
});
const { chat, factCheck, research } = await import("./tasks.js");

const asked: JsonRequest<unknown>[] = [];
const verdict = { verdict: "supported", confidence: 0.9, summary: "It holds.", correction: "", sources: [] as object[] };
/** A model that answers at once, and keeps what it was asked. */
const model = (nativeWeb: boolean, answer = verdict) =>
  ({
    config: { id: "fake", kind: "ollama", label: "Fake", model: "m", baseUrl: "", apiKey: "", command: "" },
    nativeWeb,
    generateJson: async (req: JsonRequest<unknown>) => {
      asked.push(req);
      return { data: req.name === "queries" ? { queries: ["q"] } : req.name === "research" ? { findings: [] } : answer, sources: [] };
    },
    streamText: async function* (req: { system: string }) {
      asked.push(req as never);
      yield { type: "text", text: "Hello" };
    },
  }) as unknown as Backend;
const ctx = { title: "", mode: "general", purpose: "", audience: "", styleNotes: "", outline: [] } as const;
const settings = (search: Partial<Settings["search"]>) => ({ search: { provider: "wikipedia", baseUrl: "", apiKey: "", scholarly: "off", ...search } }) as Settings;

const app = await privateApp((a) => {
  const answer = (fn: (body: { search?: object }) => Promise<unknown>) => (req: { body: object }, res: { json: (v: unknown) => void }) =>
    void fn(req.body).then((v) => res.json(v), (err: Error) => res.json({ error: err.message }));
  a.post("/factcheck", answer((b) => factCheck(model(false), settings(b.search ?? {}), { ...ctx, outline: [] }, "The sky is blue.", "")));
  a.post("/research", answer((b) => research(model(false), settings(b.search ?? {}), { ...ctx, outline: [] }, "The sky is blue.", "")));
  a.post("/chat", answer(async (b) => {
    const events = [];
    for await (const e of chat(model(false), settings(b.search ?? {}), { ...ctx, outline: [] }, "", [{ role: "user", content: "Why is the sky blue?" }], true)) events.push(e);
    return events;
  }));
});
afterAll(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  asked.length = 0;
  library.excerpts = [];
});
const post = async (path: string, search = {}) => (await app.post(path, { search })).json();

it("reports a search that Local only blocked, instead of a verdict on a search that never ran", async () => {
  for (const search of [{}, { provider: "none", scholarly: "always" }])
    for (const path of ["/factcheck", "/research"]) expect((await post(path, search)).error, path + JSON.stringify(search)).toMatch(/couldn't run.*blocked by Local only/);
  expect(asked.map((r) => r.name)).not.toContain("fact_check");
});

it("still judges by the library, and says that the web wasn't searched", async () => {
  library.excerpts = [{ key: "sky", fileId: "f", title: "On Skies", where: "p. 1", n: 1, text: "The sky is blue." }];
  const result = await post("/factcheck");
  expect(result.error).toBeUndefined();
  expect(result.summary).toMatch(/^It holds\. .*web wasn't searched.*Local only/);
  const prompt = asked.find((r) => r.name === "fact_check")!.prompt;
  expect(prompt).not.toContain("found nothing");
  expect(prompt).toContain("couldn't run");
});

it("tells a chat model that the search didn't happen", async () => {
  await post("/chat");
  const { system } = asked.at(-1)!;
  expect(system).not.toContain("found nothing");
  expect(system).toContain("couldn't run");
});

it("doesn't call a claim supported when a model that searches for itself gives no sources", async () => {
  const check = (sources: object[]) => factCheck(model(true, { ...verdict, sources }), settings({}), { ...ctx, outline: [] }, "The sky is blue.", "");
  expect((await check([])).verdict).toBe("unverifiable");
  expect((await check([{ title: "Gone", url: "library:L9", quote: "", stance: "supports" }])).verdict).toBe("unverifiable"); // no such excerpt
  expect((await check([{ title: "Sky", url: "https://sky.test/", quote: "blue", stance: "supports" }])).verdict).toBe("supported");
});
