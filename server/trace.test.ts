import { expect, it, vi } from "vitest";
import { recentTraces, removeTrace, TraceHandle, traceEvents } from "./trace.js";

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
