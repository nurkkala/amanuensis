import { describe, expect, it } from "vitest";
import { laterKey, nextPlace, nextStep, type Situation } from "./nextStep";

const calm: Situation = {
  typing: false,
  empty: false,
  reading: false,
  selected: false,
  concern: false,
  notes: 0,
  paragraphs: 4,
  unreviewed: 0,
  later: new Set(),
  passage: "Keys",
};
const kind = (s: Partial<Situation>) => nextStep({ ...calm, ...s }).kind;

describe("the next step", () => {
  it("stays quiet while the author types, whatever else is waiting", () => {
    expect(kind({ typing: true, notes: 3, concern: true, empty: true })).toBe(
      "writing",
    );
  });
  it("offers a start in an empty document", () =>
    expect(kind({ empty: true })).toBe("start"));
  it("puts a selection first, unless the selection holds a note", () => {
    expect(kind({ selected: true, concern: true, unreviewed: 4 })).toBe(
      "selection",
    );
    expect(kind({ selected: true, notes: 1 })).toBe("notes");
  });
  it("goes from a contradiction to notes to an unreviewed passage", () => {
    expect(kind({ concern: true, notes: 2, unreviewed: 4 })).toBe("concern");
    expect(kind({ notes: 2, unreviewed: 4 })).toBe("notes");
    expect(nextStep({ ...calm, unreviewed: 4 })).toEqual({
      kind: "review",
      partly: false,
    });
    expect(nextStep({ ...calm, unreviewed: 1 })).toEqual({
      kind: "review",
      partly: true,
    });
  });
  it("moves on after Not now, in this passage only", () => {
    const later = new Set([laterKey("concern", "Keys")]);
    expect(kind({ concern: true, notes: 2, later })).toBe("notes");
    expect(kind({ concern: true, notes: 2, later, passage: "Joins" })).toBe(
      "concern",
    );
  });
  it("says so when nothing is waiting", () => expect(kind({})).toBe("clear"));
});

describe("the next place", () => {
  const headings = [
    { title: "A", pos: 0 },
    { title: "B", pos: 10 },
    { title: "C", pos: 20 },
  ];
  const at = (
    here: number,
    notes: number[],
    open: number[],
    later: string[] = [],
  ) =>
    nextPlace(
      headings,
      30,
      here,
      notes.map((from) => ({ from, to: from + 2 })),
      open.map((from) => ({ from, to: from + 2 })),
      new Set(later),
    );
  it("looks ahead first, then returns to the top", () => {
    expect(at(0, [], [2, 22])?.title).toBe("C");
    expect(at(2, [], [2, 22])?.title).toBe("A");
  });
  it("counts notes", () =>
    expect(at(0, [12, 15], [])).toEqual({ title: "B", pos: 10, notes: 2 }));
  it("never names the section the author is in", () =>
    expect(at(1, [12], [12])).toBeUndefined());
  it("skips a section set aside", () =>
    expect(at(0, [], [12, 22], [laterKey("review", "B")])?.title).toBe("C"));
  it("starts at the first section from above every heading", () =>
    expect(at(-1, [], [2])?.title).toBe("A"));
});
