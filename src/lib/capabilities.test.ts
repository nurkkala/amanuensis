import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import { ids, available, tools, questionFor, searchTools, tourFor } from "./capabilities";
import { discovery, starters, tipFor, locationFor, type Context } from "./discovery";
import type { SectionInfo } from "./outline";
import { tours } from "../training/catalog";

test("every destination is discoverable, documented, and demonstrated", () => {
  const headings = readFileSync("docs/user-guide.md", "utf8")
    .split("\n")
    .filter((s) => /^#{1,4} /.test(s))
    .map((s) =>
      s
        .replace(/^#+ /, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replaceAll(" ", "-"),
    );
  for (const id of ids) {
    const item = tools[id];
    expect(item.description.length, id).toBeGreaterThan(50);
    if (!item.tour) expect(item.target, id).toBeTruthy();
    expect(item.question, id).toMatch(/\?$/);
    expect(headings, id).toContain(item.guide);
    expect(
      tours.filter((t) => t.id === tourFor(id)),
      id,
    ).toHaveLength(1);
    expect(questionFor(item.question, true), id).toBe(id);
    expect(questionFor("Open " + item.name, true), id).toBe(id);
    expect(searchTools(item.name, true)[0], id).toBe(id);
    expect(searchTools(item.question, true)[0], id).toBe(id);
    expect(searchTools("", false).includes(id), id).toBe(available(id, false));
    if (item.course) expect(questionFor(item.question, false)).toBeUndefined();
  }
});
test("plain language has a narrow local interpretation", () => {
  for (const q of [
    "Am I throwing too much at students here?",
    "Is this lesson too dense?",
    "How many new ideas have I introduced?",
    "Where might a student get overwhelmed?",
    "Am I introducing too many concepts at once?",
  ]) {
    expect(questionFor(q, true)).toBe("Concept load");
    expect(searchTools(q, true)[0]).toBe("Concept load");
    expect(questionFor(q, false)).toBeUndefined();
  }
  expect(questionFor("Can a beginner complete this exercise?", true)).toBe("Try a lab");
  expect(questionFor("Are these lessons in the right order?", true)).toBe("Canvas");
  expect(questionFor("Does this quiz match the learning outcome?", true)).toBe("Assessment quality");
  expect(questionFor("Is this ready for readers?", false)).toBe("Preflight");
  for (const q of [
    "Why is this lesson too dense?",
    "Is this lesson too dense? Please explain.",
    "Rewrite this densely worded introduction",
    "What do you mean by concept load?",
  ])
    expect(questionFor(q, true)).toBeUndefined();
});
test("only two or three starters appear, specific to the current passage", () => {
  for (const where of [
    "unit",
    "lesson",
    "topic",
    "lab",
    "assessment",
    "section",
    "paragraph",
    "selection",
    "document",
  ] as Context[]) {
    const options = starters(where, false);
    expect(new Set(options).size).toBe(3);
    expect(starters(where, false, options[0])).toEqual(options.slice(1));
    expect(starters(where, true)).toEqual(["draft", "outline"]);
  }
  const lesson = { kind: "lesson" } as SectionInfo;
  expect(locationFor(lesson, "Section", true)).toBe("lesson");
  expect(locationFor(lesson, "Selection", true)).toBe("selection");
  expect(locationFor(lesson, "Paragraph", false)).toBe("paragraph");
  expect(starters("lesson", false)[0]).toBe("Concept load");
  expect(starters("lab", false)[0]).toBe("readiness");
  expect(starters("assessment", false)[0]).toBe("Assessment quality");
});
test("quiet suggestions skip seen, dismissed and used tools, and respect the daily limit", () => {
  const time = 86400001,
    s = discovery.get();
  expect(tipFor("section", false, s, time)).toBe("Replay");
  expect(tipFor("section", false, { ...s, enabled: false }, time)).toBeUndefined();
  expect(tipFor("section", false, { ...s, last: time - 3600000 }, time)).toBeUndefined();
  expect(
    tipFor(
      "section",
      false,
      { ...s, skipped: ["Replay"], shown: ["Contradictions"], opened: { Branches: 1 } },
      time,
    ),
  ).toBe("Revisions");
  expect(tipFor("lesson", true, s, time)).not.toBe("Concept load");
});

test("student readiness shorthand only resolves in a curriculum task", () => {
  for (const q of [
    "are student ready for this?",
    "Are my students ready?",
    "Is a student prepared for it?",
    "Are they ready for that?",
    "Are our learners prepared for this?",
  ]) {
    expect(questionFor(q, true, true)).toBe("readiness");
    expect(questionFor(q, true)).toBeUndefined();
    expect(questionFor(q, false, true)).toBeUndefined();
  }
  expect(questionFor("Are students ready for the exercise?", true)).toBe("readiness");
  expect(questionFor("Is this ready for students?", true, true)).toBe("Preflight");
  expect(questionFor("Are students ready for this exam?", true, true)).toBeUndefined();
  expect(questionFor("Are students ready for this? Write an introduction.", true, true)).toBeUndefined();
});
