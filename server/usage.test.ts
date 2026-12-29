import { describe, expect, it } from "vitest";
import type { TraceEntry } from "../shared/schemas.js";
import type { UsageRow } from "../shared/usage.js";
import { priceOf } from "./prices.js";
import { addTo, claudeWindows, codexWindows, parseRecords, recordOf } from "./usage.js";

const entry = (patch: Partial<TraceEntry>): TraceEntry => ({ id: "1", activityId: "a", activity: "Rewrite: my secret plan", kind: "model", step: "transform", startedAt: 0, endedAt: 1000, status: "done", raw: "", output: "secret", notes: [], prompt: "secret", backendKind: "codex-cli", backendLabel: "Codex", model: "gpt-6.2-sol", usage: { input: 1_000_000 / 10, output: 10_000, cached: 50_000 }, ...patch }) as TraceEntry;

describe("counting", () => {
  it("prices what it can, and says when it can't", () => {
    expect(recordOf(entry({}))!.cost).toBeCloseTo((50_000 * 2 + 50_000 * 0.1 + 10_000 * 10) / 1e6);
    expect(recordOf(entry({ model: "gpt-99" }))).not.toHaveProperty("cost");
    expect(recordOf(entry({ backendKind: "ollama", model: "gemma" }))!.cost).toBe(0);
    expect(recordOf(entry({ backendKind: "claude-cli", model: "opus", usage: { input: 1, output: 1, cached: 0, costUsd: 0.5 } }))!.cost).toBe(0.5);
    expect(priceOf("constructor", { input: 1, output: 1, cached: 0 })).toBeUndefined();
    expect(priceOf("gpt-6.2-sol", { input: 300_000, output: 1, cached: 0 })).toBeUndefined();
  });
  it("keeps none of the text", () => {
    expect(JSON.stringify(recordOf(entry({})))).not.toContain("secret");
  });
  it("notes what was stopped, and skips what used nothing", () => {
    expect(recordOf(entry({ usage: undefined, status: "aborted" }))).toMatchObject({ unmeasured: true, input: 0 });
    expect(recordOf(entry({ usage: undefined, status: "error" }))).toBeNull();
    expect(recordOf(entry({ kind: "search" as TraceEntry["kind"] }))).toBeNull();
  });
  it("adds up by hour, and survives a damaged line", () => {
    const line = JSON.stringify(recordOf(entry({})));
    const rows = new Map<string, UsageRow>();
    for (const r of parseRecords(`${line}\n${line.slice(0, 40)}\n${line}\n{"at":1}\n`)) addTo(rows, r);
    expect([...rows.values()]).toHaveLength(1);
    expect([...rows.values()][0]).toMatchObject({ requests: 2, input: 200_000, unpriced: 0 });
  });
});

describe("subscription limits", () => {
  it("are read from Claude Code", () => {
    expect(claudeWindows({ unifiedWindows: { five_hour: { utilization: 0.02, resetsAt: 100 }, seven_day: { utilization: 0.955 }, bad: {} } })).toEqual([
      { name: "5-hour", percent: 2, resetsAt: 100_000 },
      { name: "Weekly", percent: 95.5, resetsAt: null },
    ]);
    expect(claudeWindows(undefined)).toEqual([]);
  });
  it("are read from Codex", () => {
    expect(codexWindows({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 5 }, secondary: { usedPercent: 3, windowDurationMins: 300, resetsAt: null } } })).toEqual([
      { name: "Weekly", percent: 12, resetsAt: 5000 },
      { name: "5-hour", percent: 3, resetsAt: null },
    ]);
    expect(codexWindows(undefined)).toEqual([]);
  });
});
