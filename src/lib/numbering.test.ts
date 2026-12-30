// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_HIERARCHY, levelLetters, partLevels, setHierarchy } from "../../shared/curriculum";
import { roleAttributes } from "../../shared/sectionRoles";
import { formatAttrs, parseAttrs } from "./pandoc";
import { edition } from "./production";
import { buildIndex } from "../editor/crossrefs";
import { open } from "../editor/markdown/testing";
import { picked, pickedSection, pickSection } from "../editor/picks";
import { refreshPills } from "../editor/pills";
import { dropPrefixes, fixNumbers, numberHeadings, prefixed, typedNumbers, wrongNumbers } from "./numbering";

const nowhere = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
Range.prototype.getBoundingClientRect = () => nowhere;
Range.prototype.getClientRects = () => [nowhere] as unknown as DOMRectList;
afterEach(() => setHierarchy());

/** Without the thin spaces around the dots. */
const tight = (label: string | null) => (label ?? "").replaceAll("\u2009", "");
const parts = (curriculum: boolean, level = "course") => partLevels({ mode: curriculum ? "curriculum" : "general", level });
const numbers = (md: string, curriculum = false, level?: string) => [...numberHeadings(open(md).state.doc, parts(curriculum, level)).values()].map(tight);

describe("section numbers", () => {
  it("keeps custom roles out of the counters and restores heading metadata", () => {
    const attrs = parseAttrs('{#start .optional lang=en}');
    const custom = roleAttributes(attrs, "Before class");
    const md = "# Arrival " + formatAttrs(custom) + "\n\n# First\n";
    expect(numbers(md)).toEqual(["Before class", "1"]);
    expect(numbers(md, true)).toEqual(["Before class", "Unit 1"]);
    expect(roleAttributes(custom, "")).toEqual(attrs);
  });
  it("hides an instructor section and its children from students", () => {
    const attrs = roleAttributes(parseAttrs("{#answers}"), "Instructor Note");
    const md = "# Guide " + formatAttrs(attrs) + "\n\n## Key\n\nSecret.\n\n# First\n\nVisible.";
    expect(edition(md, "Student")).not.toContain("Secret.");
    expect(edition(md, "Student")).toContain("Visible.");
    expect(edition(md, "Instructor")).toContain("Secret.");
  });
  it("are those an export gives", () => {
    const md = "## A\n\n### B\n\n### C\n\n#### D\n\n## E {-}\n\n## F\n\n#### G\n";
    expect(numbers(md)).toEqual(["1", "1·1", "1·2", "1·2·1", "Section", "2", "2·0·1"]);
    expect(buildIndex(open(md).state.doc, true).targets.map((t) => t.number?.replaceAll(".", "·") ?? "Section")).toEqual(numbers(md));
  });
  it("name the level in curriculum material, with separate activity counters", () => {
    const md = "## Overview\n\n## Unit 1: A\n\n### Goals\n\n### L {.lesson}\n\n#### T\n\n##### Deeper\n\n#### Quiz {.assessment .formative}\n\n### M {.unit}\n\n## Unlisted {-}\n\n#### Under it\n";
    expect(numbers(md, true)).toEqual(["Unit 1", "Unit 2", "U2·Lesson 1", "U2·Lesson 2", "U2·L2·Topic 1", "U2·L2·T1·1", "U2 L2 Form 1", "U2·Lesson 3", "Section", "Unit 3"]);
    expect(numbers("## A\n\n### B\n\n#### C\n", true, "unit")).toEqual(["Lesson 1", "L1·Topic 1", "L1·T1·1"]);
    expect(numbers("# A\n\n## B\n\n### C\n", true, "curriculum")).toEqual(["Course 1", "C1·Unit 1", "C1·U1·Lesson 1"]);
  });
  it("use enough letters to tell the kinds apart", () => {
    setHierarchy({ levels: [...DEFAULT_HIERARCHY.levels.slice(0, 4), { id: "lab", name: "Lab" }, { id: "activity", name: "Activity" }], outcomes: "lesson" });
    expect([...levelLetters()]).toEqual([["course", "C"], ["unit", "U"], ["lesson", "Le"], ["lab", "La"], ["activity", "A"]]);
  });
});

describe("a section's pill", () => {
  const MD = "## One\n\n<!-- intent: Why. -->\n\nText.\n\n### Sub\n\n![A cat](cat.png)\n\n## Two\n\nLast.\n";
  const pills = (e: ReturnType<typeof open>) => [...e.view.dom.querySelectorAll<HTMLButtonElement>(".section-pill")];
  it("follows the headings, and stays out of the file", () => {
    const e = open(MD);
    refreshPills(e, null);
    expect(pills(e).map((b) => tight(b.textContent))).toEqual(["1", "1·1", "2"]);
    expect(e.getMarkdown()).toBe(MD);
    refreshPills(e, parts(true));
    expect(pills(e).map((b) => tight(b.textContent))).toEqual(["Unit 1", "U1·Lesson 1", "Unit 2"]);
    refreshPills(e, null);
  });
  it("selects the section with its subsections, to the last block", () => {
    const e = open(MD);
    pills(e)[0].click();
    expect(picked(e.state).picks).toEqual([0, 1, 2, 3, 4]);
    expect(e.state.selection.empty).toBe(false);
    expect(e.state.doc.textBetween(e.state.selection.from, e.state.selection.to, "|")).toMatch(/^One\|.*Sub$/);
    pills(e)[0].click();
    expect([pickedSection(e.state), e.state.selection.empty]).toEqual([null, true]);
  });
  it("deletes all of it, figure and note included, in one step", () => {
    const e = open(MD);
    pills(e)[0].click();
    e.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
    expect(e.getMarkdown()).toBe("## Two\n\nLast.\n");
    e.commands.undo();
    expect(e.getMarkdown()).toBe(MD);
  });
  it("adds sections with ⌘ and runs to one with ⇧", () => {
    const e = open("## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n");
    const at = [...numberHeadings(e.state.doc, null).keys()];
    pickSection(e, at[0], { shift: false, add: false });
    pickSection(e, at[2], { shift: false, add: true });
    expect(picked(e.state).apart.map((b) => b.node.textContent)).toEqual(["A", "a", "C", "c"]);
    pickSection(e, at[0], { shift: false, add: true });
    expect(picked(e.state).picks).toEqual([4, 5]);
    pickSection(e, at[2], { shift: false, add: false });
    pickSection(e, at[2], { shift: false, add: false });
    pickSection(e, at[1], { shift: false, add: false });
    pickSection(e, at[2], { shift: true, add: false });
    expect(picked(e.state).picks).toEqual([2, 3, 4, 5]);
  });
  it("leaves a selection that a rewrite can replace without breaking the headings", () => {
    const md = "Before.\n\n## One {.unit}\n\n<!-- intent: Why. -->\n\nText.\n\n### Sub\n\nMore.\n\n## Two\n";
    const e = open(md);
    pickSection(e, [...numberHeadings(e.state.doc, null).keys()][0], { shift: false, add: false });
    const { from, to } = e.state.selection;
    e.chain().insertContentAt({ from, to }, "## One {.unit}\n\n<!-- intent: Why. -->\n\nBetter.\n\n### Sub\n\nMore.", { contentType: "markdown" }).run();
    expect(e.getMarkdown()).toBe(md.replace("Text.", "Better."));
  });
});

describe("numbers typed into titles", () => {
  const wrong = (md: string, curriculum = false) => wrongNumbers(typedNumbers(open(md).state.doc, parts(curriculum))).map((t) => `${t.typed}>${t.right}`);
  const fixed = (md: string, curriculum = false) => {
    const e = open(md);
    e.view.dispatch(fixNumbers(e.state.tr, parts(curriculum)));
    return e.getMarkdown();
  };
  it("are held to the outline", () => {
    expect(wrong("## Unit 1: A\n\n### Lesson 1.1: B\n\n### Lesson 1.3: C\n\n## Unit 3: D\n\n### Lesson 3.1: E\n", true)).toEqual(["1.3>1.2", "3>2", "3.1>2.1"]);
    expect(wrong("## 1. A\n\n### 1.2 B\n\n## 2. C\n")).toEqual(["1.2>1.1"]);
    expect(wrong("## 1 Intro\n\n## 3 Methods\n")).toEqual(["3>2"]);
  });
  it("may count within each part, or straight through", () => {
    expect(wrong("## Unit 1: A\n\n### Lesson 1: B\n\n### Lesson 2: C\n\n## Unit 2: D\n\n### Lesson 1: E\n", true)).toEqual([]);
    expect(wrong("## Unit 1: A\n\n### Lesson 1: B\n\n### Lesson 2: C\n\n## Unit 2: D\n\n### Lesson 3: E\n", true)).toEqual([]);
  });
  it("aren't seen in titles that only begin with a figure", () => {
    expect(wrong("## 5 Reasons to test\n\n## 3 Ways to fail\n\n## 2024 Results\n\n## 3.5 Million Users\n\n## Part of the plan\n")).toEqual([]);
  });
  it("are fixed along with what refers to them, all at once", () => {
    const md = "## Unit 2: A\n\nSee Unit 1, unit 2 and Lesson 1.1, but not `Unit 1` or Unit 10.\n\n### Lesson 2.1: B\n\n## Unit 1: C\n\n### Lesson 1.1: D\n";
    expect(fixed(md, true)).toBe("## Unit 1: A\n\nSee Unit 2, unit 1 and Lesson 2.1, but not `Unit 1` or Unit 10.\n\n### Lesson 1.1: B\n\n## Unit 2: C\n\n### Lesson 2.1: D\n");
    expect(fixed("## 2 A\n\nAs in Section 1 and §2.\n\n## 1 B\n")).toBe("## 1 A\n\nAs in Section 2 and §1.\n\n## 2 B\n");
    // Two were number 1: which one was meant?
    expect(fixed("## Unit 1: A\n\n## Unit 1: B\n\nSee Unit 1.\n", true)).toBe("## Unit 1: A\n\n## Unit 2: B\n\nSee Unit 1.\n");
  });
});

describe("prefixes such as “Unit 2:”", () => {
  it("come off in one step, and what each part is stays", () => {
    const md = "## Module 1: Pods\n\nSee Lesson 1.\n\n### Lesson 1.1 – *Why* pods\n\n### Lesson 2 {#two}\n\n### Topic 3. Probes {.topic}\n\n## Unit 2: Test {.assessment .summative}\n\n## Lesson plans\n";
    const e = open(md);
    expect(prefixed(e.state.doc).map((p) => p.prefix)).toEqual(["Module 1: ", "Lesson 1.1 – ", "Topic 3. ", "Unit 2: "]);
    e.view.dispatch(dropPrefixes(e.state.tr));
    expect(e.getMarkdown()).toBe("## Pods {.unit}\n\nSee Lesson 1.\n\n### *Why* pods {.lesson}\n\n### Lesson 2 {#two}\n\n### Probes {.topic}\n\n## Test {.assessment .summative}\n\n## Lesson plans\n");
    expect(prefixed(e.state.doc)).toEqual([]);
    e.commands.undo();
    expect(e.getMarkdown()).toBe(md);
  });
});

it("scopes independent activity counters to the parent without consuming topic numbers", () => {
  const md =
    "## U {.unit}\n\n### A {.lesson}\n\n#### Alpha {.lab}\n\n#### Beta {.exercise}\n\n#### Q {.assessment .formative}\n\n#### S {.summative}\n\n#### Gamma {.lab}\n\n#### Topic {.topic}\n\n##### Nested {.lab}\n\n### B {.lesson}\n\n#### Delta {.lab}";
  expect([...numberHeadings(open(md).state.doc, parts(true), "published").values()]).toEqual([
    "Unit 1",
    "Lesson 1.1",
    "Lab 1.1.1",
    "Exercise 1.1.1",
    "Form 1.1.1",
    "Sum 1.1.1",
    "Lab 1.1.2",
    "Topic 1.1.1",
    "Lab 1.1.1.1",
    "Lesson 1.2",
    "Lab 1.2.1",
  ]);
  expect(numbers(md, true)).toEqual([
    "Unit 1",
    "U1·Lesson 1",
    "U1 L1 Lab 1",
    "U1 L1 Exercise 1",
    "U1 L1 Form 1",
    "U1 L1 Sum 1",
    "U1 L1 Lab 2",
    "U1·L1·Topic 1",
    "U1 L1 T1 Lab 1",
    "U1·Lesson 2",
    "U1 L2 Lab 1",
  ]);
});
