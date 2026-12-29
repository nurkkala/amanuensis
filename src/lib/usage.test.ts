import { describe, expect, it } from "vitest";
import type { UsageRow } from "../../shared/usage";
import { buckets, costText, groupBy, inRange, levelOf, niceMax, percent, tightest, tokens, total } from "./usage";

const row = (day: string, patch: Partial<UsageRow> = {}): UsageRow => ({ day, hour: 9, kind: "ollama", label: "Ollama", model: "gemma", step: "review", requests: 1, unmeasured: 0, input: 100, output: 10, cached: 0, cost: 0, unpriced: 0, ...patch });
const TODAY = "2026-12-29";

describe("usage over time", () => {
  const rows = [row(TODAY), row("2026-12-23", { kind: "codex-cli", cost: 1 }), row("2026-12-22"), row("2026-01-05")];
  it("keeps to the period", () => {
    expect(inRange(rows, "today", TODAY)).toHaveLength(1);
    expect(inRange(rows, "week", TODAY)).toHaveLength(2);
    expect(inRange(rows, "all", TODAY)).toHaveLength(4);
  });
  it("has a place for every hour, day or month", () => {
    expect(buckets(rows, "today", TODAY)).toHaveLength(24);
    const week = buckets(rows, "week", TODAY);
    expect(week.map((b) => b.total)).toEqual([110, 0, 0, 0, 0, 0, 110]);
    expect(week[0].tokens).toEqual({ "codex-cli": 110 });
    const all = buckets(rows, "all", TODAY);
    expect(all).toHaveLength(12);
    expect(all.reduce((n, b) => n + b.total, 0)).toBe(440);
    expect(buckets([row(TODAY)], "all", TODAY)).toHaveLength(7);
  });
  it("adds up by anything", () => {
    expect(groupBy(rows, (r) => r.kind).map((g) => [g.name, g.requests])).toEqual([["ollama", 3], ["codex-cli", 1]]);
    expect(costText(total(rows))).toBe("$1.00");
    expect(costText(total([row(TODAY, { unpriced: 1 })]))).toBe("price not known");
    expect(costText(total([row(TODAY, { unpriced: 1, cost: 2 })]))).toBe("$2.00+");
  });
  it("reads well", () => {
    expect([niceMax(0), niceMax(7), niceMax(1200), niceMax(5000)]).toEqual([1, 10, 2000, 5000]);
    expect([tokens(9999), tokens(12_345), percent(0.4), percent(0), percent(89.6)]).toEqual(["9,999", "12.3K", "<1%", "0%", "90%"]);
    expect([levelOf(74), levelOf(75), levelOf(90)]).toEqual(["ok", "warn", "high"]);
  });
  it("ignores a limit that has started again", () => {
    const l = { kind: "claude-cli" as const, at: 0, windows: [{ name: "5-hour", percent: 90, resetsAt: 50 }, { name: "Weekly", percent: 5, resetsAt: 500 }] };
    expect(tightest(l, 10)?.name).toBe("5-hour");
    expect(tightest(l, 100)?.name).toBe("Weekly");
    expect(tightest(l, 1000)).toBeUndefined();
  });
});
