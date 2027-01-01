import { expect, it, vi } from "vitest";
import { recentTraces, removeTrace, TraceHandle, traceEvents, traceSummary, withActivity, withFlow } from "./trace.js";

it("removes one finished exchange, for good", () => {
  const [a, b] = [new TraceHandle({ kind: "model", step: "chat" }), new TraceHandle({ kind: "model", step: "review" })];
  const ids = () => recentTraces().map((e) => e.id);
  expect(removeTrace(a.entry.id)).toBe(false); // still going
  a.finish();
  const [gone, changed] = [vi.fn(), vi.fn()];
  traceEvents.on("remove", gone);
  expect(removeTrace(a.entry.id)).toBe(true);
  expect(gone).toHaveBeenCalledExactlyOnceWith(a.entry.id);
  expect(ids()).toEqual([b.entry.id]);
  traceEvents.on("upsert", changed);
  vi.useFakeTimers();
  a.note("late");
  vi.runAllTimers();
  vi.useRealTimers();
  expect(changed).not.toHaveBeenCalled();
  expect(removeTrace(a.entry.id)).toBe(false);
});

it("correlates only opaque request IDs across concurrent activities without copying prompt text", async () => {
  const run = (id: string) => withFlow(id, () => withActivity("Question", async () => {
    await Promise.resolve();
    const trace = new TraceHandle({ kind: "model", step: "chat", destination: "Demo", web: true, endpointOrigin: "http://localhost:8080", prompt: "Private" });
    trace.finish();
    const summary = traceSummary(trace.entry);
    expect(summary.destination).toBe("Demo");
    expect(summary.web).toBe(true);
    expect(summary.endpointOrigin).toBeUndefined();
    expect(summary.prompt).toBeUndefined();
    removeTrace(trace.entry.id);
    return summary.flowId;
  }));
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  expect(await Promise.all([...ids, "Private"].map(run))).toEqual([...ids, undefined]);
});
