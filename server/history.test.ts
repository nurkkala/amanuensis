import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listVersions, snapshot, snapshotBeforeSave, SPACING, toThin, type Entry } from "./history.js";

const roots: string[] = [];
let side = "";
beforeEach(() => roots.push((side = mkdtempSync(path.join(tmpdir(), "am-hist-")))));
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

const T0 = 1_780_000_000_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const kinds = () => listVersions(side).map((v) => v.kind);

describe("when versions are kept", () => {
  it("spaces automatic ones out", () => {
    snapshotBeforeSave(side, "v0 a", "v1", T0);
    snapshotBeforeSave(side, "v1 a", "v2", T0 + 60_000);
    snapshotBeforeSave(side, "v2 a", "v3", T0 + SPACING + 1);
    expect(listVersions(side)).toHaveLength(2);
  });

  it("always keeps the text before a large deletion", () => {
    const long = "word ".repeat(300);
    snapshotBeforeSave(side, `${long}start`, long, T0);
    snapshotBeforeSave(side, long, "gone", T0 + 1000);
    expect(kinds()).toEqual(["cut", "auto"]);
  });

  it("doesn't keep the same text twice, unless named", () => {
    snapshot(side, "same", "auto", "", T0);
    snapshot(side, "same", "restore", "", T0 + 1);
    expect(kinds()).toEqual(["auto"]);
    snapshot(side, "same", "named", "Final", T0 + 2);
    expect(listVersions(side)[0]).toMatchObject({ kind: "named", name: "Final", words: 1 });
  });

  it("keeps two made in the same millisecond, and survives a damaged name", () => {
    snapshot(side, "a", "named", "A", T0);
    const id = snapshot(side, "b", "named", "B", T0);
    writeFileSync(path.join(side, "history", `${id}.json`), "{");
    expect(listVersions(side).map((v) => v.name)).toEqual(["", "A"]);
  });
});

describe("thinning", () => {
  const every = (step: number, span: number, kind: Entry["kind"] = "auto"): Entry[] =>
    Array.from({ length: Math.floor(span / step) }, (_, i) => ({ id: `${T0 - i * step}-${kind}`, at: T0 - i * step, kind }));
  const left = (all: Entry[], now = T0) => {
    const drop = new Set(toThin(all, now));
    return all.filter((e) => !drop.has(e.id));
  };

  it("keeps the last day whole, then hourly, daily and weekly", () => {
    const kept = left(every(10 * 60_000, 100 * DAY));
    const between = (a: number, b: number) => kept.filter((e) => T0 - e.at >= a && T0 - e.at < b).length;
    expect(between(0, DAY)).toBe(144);
    expect(between(DAY, 7 * DAY)).toBeGreaterThanOrEqual(143);
    expect(between(DAY, 7 * DAY)).toBeLessThanOrEqual(146);
    expect(between(7 * DAY, 60 * DAY)).toBeLessThanOrEqual(55);
    expect(between(60 * DAY, 100 * DAY)).toBeLessThanOrEqual(7);
  });

  it("never drops named versions, and is stable when repeated", () => {
    const all = [...every(HOUR, 90 * DAY), ...every(DAY, 90 * DAY, "named")];
    const once = left(all);
    expect(once.filter((e) => e.kind === "named")).toHaveLength(90);
    expect(left(once)).toEqual(once);
  });

  it("keeps versions from before a risky change for a month", () => {
    const all: Entry[] = [0, 1, 2].map((i) => ({ id: `r${i}`, at: T0 - 20 * DAY - i, kind: "restore" }));
    expect(left(all)).toHaveLength(3);
    expect(left(all, T0 + 20 * DAY)).toHaveLength(1);
  });

  it("keeps the newest version whatever its age", () => {
    const [newest] = every(HOUR, 5 * HOUR);
    expect(left(every(HOUR, 5 * HOUR), T0 + 400 * DAY).map((e) => e.id)).toContain(newest.id);
  });
});
