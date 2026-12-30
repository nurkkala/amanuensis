import { it, expect, vi } from "vitest";
import { groundSources } from "./tasks";
import { clearTraces, TraceHandle, traceEvents } from "./trace";
import { resolveBackendKey } from "./settings";
import { stream } from "../src/lib/api";

it("retains only observed web sources and verbatim quotes", () => {
  const s = { title: "Title", url: "https://example.org", quote: "We measured the output.", stance: "supports" as const };
  expect(groundSources([s], [])).toEqual([]);
  const hit = { ...s, snippet: s.quote };
  expect(groundSources([s], [hit])).toEqual([s]);
  expect(groundSources([s], [{ ...hit, text: "Other words." }])[0].quote).toBe("");
});
it("never republishes a cleared running trace", () => {
  const t = new TraceHandle({ kind: "model", step: "review" });
  clearTraces();
  const listener = vi.fn();
  traceEvents.on("upsert", listener);
  t.finish();
  traceEvents.off("upsert", listener);
  expect(listener).not.toHaveBeenCalled();
});
it("only resolves a mask for the matching server", () => {
  const saved = { id: "a", kind: "openai" as const, model: "test", command: "", baseUrl: "http://localhost:1234", label: "A", apiKey: "sample" };
  const input = { ...saved, apiKey: "••••mple" };
  expect(resolveBackendKey(input, [saved])).toEqual(saved);
  expect(() => resolveBackendKey({ ...input, baseUrl: "http://localhost:3333" }, [saved])).toThrow();
});
it("requires explicit stream completion", async () => {
  vi.stubGlobal("fetch", async () => new Response('data: {"type":"text","text":"partial"}\n\n'));
  try {
    await expect(stream("/test", {}, () => {})).rejects.toThrow("before completion");
  } finally {
    vi.unstubAllGlobals();
  }
});
