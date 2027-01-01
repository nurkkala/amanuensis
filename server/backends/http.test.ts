import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { BackendConfig } from "../../shared/schemas.js";
import { OllamaBackend, OpenAICompatBackend } from "./http.js";

/** What the model server sends for the next answer, line by line. */
let answer: string[] = [];
const server = http.createServer((req, res) => {
  req.resume();
  if (/chat/.test(req.url!)) res.end(answer.map((l) => `${l}\n`).join("\n"));
  else res.end("{}");
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
afterAll(() => void server.close());
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const config = (kind: BackendConfig["kind"]): BackendConfig => ({ id: "x", kind, label: "Local", model: "m", baseUrl, apiKey: "", command: "" });
const ollama = new OllamaBackend(config("ollama"));
const openai = new OpenAICompatBackend(config("openai"));

/** Stream an answer, returning the text that came and the error that ended it, if any. */
async function stream(backend: OllamaBackend | OpenAICompatBackend, lines: string[]) {
  answer = lines;
  let text = "";
  try {
    for await (const e of backend.streamText({ system: "", messages: [{ role: "user", content: "Hi" }], web: false, effort: "low" })) if (e.type === "text") text += e.text;
  } catch (err) {
    return { text, error: (err as Error).message };
  }
  return { text };
}
const said = (content: string, done = false) => JSON.stringify({ message: { content }, done });
const delta = (content: string, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}`;

describe("an answer that stops before its end", () => {
  const error = expect.stringContaining("before the answer was finished");
  it("is an error from Ollama", async () => {
    expect(await stream(ollama, [said("Half an")])).toEqual({ text: "Half an", error });
    expect(await stream(ollama, [said("A whole"), said(" answer", true)])).toEqual({ text: "A whole answer" });
  });
  it("is an error from Ollama's JSON too, even if what came can be read", async () => {
    const ask = () => ollama.generateJson({ system: "", prompt: "", schema: z.object({ n: z.number() }), name: "n", web: false, effort: "low" });
    answer = [said('{"n":1}')];
    await expect(ask()).rejects.toThrow("before the answer was finished");
    answer = [said('{"n":1}'), said("", true)];
    expect((await ask()).data).toEqual({ n: 1 });
  });
  it("is an error from an OpenAI-compatible server", async () => {
    expect(await stream(openai, [delta("Half an")])).toEqual({ text: "Half an", error });
    expect(await stream(openai, [delta("A whole"), delta(" answer"), "data: [DONE]"])).toEqual({ text: "A whole answer" });
    // Not every server sends [DONE].
    expect(await stream(openai, [delta("A whole"), delta(" answer", "stop")])).toEqual({ text: "A whole answer" });
  });
});

describe("text that looks like the start of a thinking tag", () => {
  it("is kept when the answer ends with it", async () => {
    const end = "data: [DONE]";
    expect(await stream(openai, [delta("significant at p "), delta("<0.05"), end])).toEqual({ text: "significant at p <0.05" });
    expect(await stream(openai, [delta("a <"), delta("", "stop")])).toEqual({ text: "a <" });
    expect((await stream(openai, [delta("p <0.05")])).text).toBe("p <0.05"); // even when the rest is missing
  });
  it("still leaves thinking out", async () => {
    expect(await stream(openai, [delta("<thi"), delta("nk>Hmm, 1 <"), delta(" 2</think>Yes"), "data: [DONE]"])).toEqual({ text: "Yes" });
    expect(await stream(openai, [delta("Yes<think>still going"), delta("", "length")])).toEqual({ text: "Yes" });
  });
});
