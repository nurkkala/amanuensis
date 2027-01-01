// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { levelName, ASSESSMENT_TYPES, assessmentInstruction, assessmentOf, betterWord, DEFAULT_HIERARCHY, docLevel, hierarchyProblem, kindFromWord, levelOf, markAssessment, newLevelId, plural, setHierarchy, withArticle, withLastingIds } from "../../shared/curriculum";
import { curriculumGapsSchema, curriculumOutlineSchema } from "../../shared/schemas";
import { curriculumGuide, persona } from "../../server/prompts";
import { attrsInWords } from "../editor/crossrefs";
import { open as openEditor } from "../editor/markdown/testing";
import { editorRef } from "./app";
import { joinFrontMatter, splitFrontMatter } from "./doc";
import { restore } from "./docstate";
import { applyLevelName, insertSections, lessonAt, otherWords, outcomesOf, sections, setKind } from "./outline";

const editors: Editor[] = [];
const open = (md: string) => {
  const e = openEditor(md);
  editors.push(e);
  editorRef.current = e;
  return e;
};
afterEach(() => {
  editors.splice(0).forEach((e) => e.destroy());
  editorRef.current = null;
  setHierarchy();
});

const COURSE = `## Networking {.unit}

### Pods {.lesson}

By the end of this lesson, you will be able to:

- List pods
- Diagnose a failing pod

#### Probes {.topic}

- not an outcome

### Services {.lesson}

#### Learning outcomes

1. Expose a service

### Unit practical {.assessment .summative}

- a task

## Storage {.unit}

### Volumes {.lesson}
`;

describe("levels", () => {
  it("come from a class, or from a title that says so", () => {
    expect(levelOf("Pods", ["unit"])).toBe("unit");
    expect(levelOf("Module 2: Pods", [])).toBe("unit");
    expect(levelOf("Lesson 3.1 – Probes", [])).toBe("lesson");
    expect(levelOf("Unit 4", ["lesson"])).toBe("lesson");
    for (const t of ["Lesson plan", "Course overview", "Topics", "Unit a test", "Unit tests", "Lessons learned"]) expect(levelOf(t, []), t).toBeNull();
    expect(levelOf("Unit 2: Practical", ["assessment", "summative"])).toBeNull();
  });
  it("change only their own heading, keeping its label and other classes", () => {
    const md = "## One {#sec:one .wide .unit}\n\n*  odd   spacing\n\n## Two\n";
    const e = open(md);
    setKind(0, "lesson");
    expect(e.getMarkdown()).toBe(md.replace(".wide .unit", ".wide .lesson"));
    setKind(0, "formative");
    expect(e.getMarkdown()).toContain("## One {#sec:one .wide .assessment .formative}");
    setKind(0, "none");
    expect(e.getMarkdown()).toContain("## One {#sec:one .wide}\n");
  });
  it("go into the document with a proposed outline", () => {
    const e = open("");
    insertSections(0, [{ level: 2, title: "U", intent: "", kind: "unit" }, { level: 3, title: "Q", intent: "", kind: "summative" }, { level: 3, title: "N", intent: "", kind: "none" }]);
    expect(e.getMarkdown()).toMatch(/## U \{\.unit\}\s+### Q \{\.assessment \.summative\}\s+### N\n/);
  });
  it("are shown in words, unless the heading has more attributes", () => {
    expect(["{.unit}", "{.assessment .formative}", "{.assessment}", "{#a .unit}", "{.wide}", "{-}"].map(attrsInWords)).toEqual(["Unit", "Formative assessment", "Assessment", "{#a .unit}", "{.wide}", "{-}"]);
  });
  it("of the document are kept in its front matter only when chosen", () => {
    const file = "---\ntitle: T\nmode: curriculum\n---\n\nx\n";
    const { meta, body } = splitFrontMatter(file);
    expect(meta.level).toBeUndefined();
    expect(joinFrontMatter(meta, body)).toBe(file);
    const set = joinFrontMatter({ ...meta, level: "unit" }, body);
    expect(set).toContain("curriculum-level: unit");
    expect(splitFrontMatter(set).meta.level).toBe("unit");
  });
});

describe("outcomes", () => {
  it("belong to lessons; a unit has those of its lessons", () => {
    const { doc } = open(COURSE).state;
    const all = sections(doc);
    const part = (t: string) => all.find((s) => s.title === t)!;
    expect(outcomesOf(doc, part("Pods"))).toEqual(["List pods", "Diagnose a failing pod"]);
    expect(outcomesOf(doc, part("Services"))).toEqual(["Expose a service"]);
    expect(outcomesOf(doc, part("Networking"))).toEqual(["List pods", "Diagnose a failing pod", "Expose a service"]);
    expect(outcomesOf(doc, part("Storage"))).toEqual([]);
    expect(lessonAt(doc, part("Probes").pos + 1)?.title).toBe("Pods");
    expect(lessonAt(doc, part("Unit practical").pos + 1)).toBeUndefined();
  });
  it("from checks saved before are still shown", () => {
    const { doc } = open("Text.").state;
    const old = { summary: "s", objectives: [{ objective: "Do it", stated: true, measurable: true, rewrite: "", taught: "t", practised: "", assessed: "q", gap: "" }], orphans: [], suggestions: [] };
    const live = restore({ research: [{ id: "1", kind: "alignment", title: "", passage: "", anchor: null, status: "done", alignment: old }] }, doc);
    expect(live.research[0].alignment!.outcomes[0]).toMatchObject({ outcome: "Do it", formative: "q", summative: "" });
  });
});

describe("assessments", () => {
  it("are marked with their purpose", () => {
    expect(markAssessment("### Quiz: Pods\n\n1. What?", "formative", "Quiz", 3)).toBe("### Quiz: Pods {.assessment .formative}\n\n1. What?");
    expect(markAssessment("### Quiz {.x}\n\na", "summative", "Quiz", 3)).toBe("### Quiz {.assessment .summative}\n\na");
    expect(markAssessment("1. What?\n\n## Answers", "formative", "Quiz", 4)).toBe("#### Quiz {.assessment .formative}\n\n1. What?\n\n## Answers");
    expect(assessmentOf(["assessment"])).toBe("unspecified");
  });
  it("ask for answers under a heading that student editions leave out", () => {
    for (const purpose of ["formative", "summative"] as const)
      for (const type of [...ASSESSMENT_TYPES, null]) {
        const text = assessmentInstruction({ purpose, type, other: "Oral exam", level: "lesson", depth: 3, outcomes: [] });
        expect(text).toContain('"Answers {.solution}" at heading level 4');
        expect(text).not.toMatch(/end with an "Answers" list/i);
      }
    expect(assessmentInstruction({ purpose: "formative", type: null, level: "lesson", depth: 6, outcomes: [] })).toContain("at heading level 6");
  });
  it("ask for a rubric or a pass mark only when summative", () => {
    const quiz = ASSESSMENT_TYPES.find((t) => t.id === "quiz")!;
    const project = ASSESSMENT_TYPES.find((t) => t.id === "project")!;
    const make = (purpose: "formative" | "summative", type: typeof quiz | null) => assessmentInstruction({ purpose, type, other: "Oral exam", level: "unit", outcomes: ["List pods"] });
    expect(make("summative", project)).toMatch(/rubric/);
    expect(make("summative", quiz)).toMatch(/score/);
    expect(make("formative", project)).not.toMatch(/rubric/);
    expect(make("summative", null)).toMatch(/oral exam/);
    expect(make("formative", quiz)).toContain("- List pods");
  });
});

describe("prompts", () => {
  it("lay the document's own levels out from heading level 1", () => {
    expect(curriculumGuide("course")).toContain("units at heading level 1, lessons at heading level 2, topics at heading level 3");
    expect(curriculumGuide("unit")).toContain("lessons at heading level 1, topics at heading level 2");
    expect(curriculumGuide("lesson")).toContain("topics at heading level 1");
    expect(markAssessment("### Quiz", "formative", "Quiz", 1)).toBe("# Quiz {.assessment .formative}");
    const ctx = { title: "T", mode: "curriculum" as const, purpose: "", audience: "", styleNotes: "", outline: [] };
    expect(persona({ ...ctx, level: "unit" })).toContain("The document as a whole is a unit.");
    expect(persona({ ...ctx, mode: "technical" })).not.toContain("as a whole is a");
  });
  it("ask for each section's kind", () => {
    const section = { level: 2, title: "T", intent: "i", kind: "unit" };
    expect(curriculumOutlineSchema().safeParse({ note: "", sections: [section] }).success).toBe(true);
    expect(curriculumGapsSchema().safeParse({ summary: "", additions: [{ ...section, after: "", why: "" }] }).success).toBe(true);
    expect(curriculumOutlineSchema().safeParse({ note: "", sections: [{ ...section, kind: "module" }] }).success).toBe(false);
  });
});

describe("levels chosen by the author", () => {
  // "Unit" renamed, "Course" named after the old top, and a level of the author's own.
  const mine = {
    levels: [
      { id: "curriculum", name: "Program" },
      { id: "unit", name: "Module" },
      { id: "week", name: "Week" },
      { id: "lesson", name: "Session" },
    ],
    outcomes: "lesson",
  };
  it("keep the parts of documents labeled before", () => {
    setHierarchy(mine);
    const all = sections(open("## A {.unit}\n\n### B {.week}\n\n#### C {.lesson}\n\n#### D {.topic}\n").state.doc);
    expect(all.map((s) => (s.kind ? levelName(s.kind) : "-"))).toEqual(["Module", "Week", "Session", "-"]);
    expect(levelOf("Module 2: Pods", [])).toBe("unit");
    expect(levelOf("Unit 2: Pods", [])).toBe("unit");
    expect(levelOf("Week 2", [])).toBe("week");
    expect(levelOf("Program 2", [])).toBeNull();
    expect(docLevel("course")).toBe("unit");
  });
  it("can swap names without mixing the levels up", () => {
    setHierarchy({ levels: [{ id: "curriculum", name: "Curriculum" }, { id: "course", name: "Unit" }, { id: "unit", name: "Course" }], outcomes: "unit" });
    expect(kindFromWord("unit")).toBe("course");
    expect(levelOf("Unit 1", [])).toBe("course");
    expect(levelOf("Unit 1", ["unit"])).toBe("unit");
  });
  it("are the words the AI is given, and may answer with", () => {
    setHierarchy(mine);
    const ctx = { title: "T", mode: "curriculum" as const, purpose: "", audience: "", styleNotes: "", outline: [], level: "unit" };
    const said = persona(ctx) + curriculumGuide("unit");
    expect(said).toContain("a program contains modules, a module contains weeks, and a week contains sessions");
    expect(said).toContain("{.unit} is a module");
    expect(said).toContain("Only sessions have learning outcomes");
    expect(said).not.toMatch(/\b(lesson|topic|course)s?\b(?!\})/);
    const kind = (k: string) => curriculumOutlineSchema().safeParse({ note: "", sections: [{ level: 2, title: "T", intent: "", kind: k }] }).success;
    expect([kind("module"), kind("session"), kind("lesson"), kind("program")]).toEqual([true, true, false, false]);
  });
  it("are refused when they can't work", () => {
    const like = (levels: { id: string; name: string }[], outcomes = "b") => hierarchyProblem({ levels, outcomes });
    const [a, b] = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
    expect(hierarchyProblem(DEFAULT_HIERARCHY)).toBeNull();
    expect(like([a, b])).toBeNull();
    expect(like([a])).toMatch(/two/);
    expect(like([a, { ...b, name: "a" }])).toMatch(/Two levels/);
    expect(like([a, { ...b, name: " " }])).toMatch(/name/);
    expect(like([a, { ...b, name: "Formative" }])).toMatch(/already/);
    expect(like([a, { ...b, name: "B) {.x}" }])).toMatch(/letters/);
    expect(like([a, b], "a")).toMatch(/outcomes/);
    expect(newLevelId("Block A", ["block-a"])).toBe("block-a-2");
    expect(withLastingIds({ levels: [a, { id: "level", name: " Activity " }, { id: "level-2", name: "Step" }], outcomes: "level" })).toEqual({
      levels: [a, { id: "activity", name: "Activity" }, { id: "step", name: "Step" }],
      outcomes: "activity",
    });
  });
  it("survive in a file whose level isn't in use", () => {
    const file = "---\ntitle: T\nmode: curriculum\ncurriculum-level: block\n---\n\nx\n";
    const { meta, body } = splitFrontMatter(file);
    expect(docLevel(meta.level)).toBe("course");
    expect(joinFrontMatter({ ...meta, title: "U" }, body)).toContain("curriculum-level: block");
  });
  it("read well in a sentence", () => {
    expect(["curriculum", "topic", "class", "study", "day"].map(plural)).toEqual(["curricula", "topics", "classes", "studies", "days"]);
    expect(["unit", "activity", "module", "hour"].map(withArticle)).toEqual(["a unit", "an activity", "a module", "an hour"]);
  });
});

describe("a title that uses another word for a level", () => {
  it("is offered the level's own name, with the references to it", () => {
    const e = open("## Module 1: Pods\n\nSee Module 2, module 1 and Module 9, or `Module 2`.\n\n## MODULE 2 {#two .wide}\n\n### Module design\n");
    expect(otherWords(sections(e.state.doc))).toEqual([{ word: "Module", name: "Unit", count: 2 }]);
    applyLevelName("Module");
    expect(e.getMarkdown()).toBe("## Unit 1: Pods\n\nSee Unit 2, unit 1 and Module 9, or `Module 2`.\n\n## UNIT 2 {#two .wide}\n\n### Module design\n");
    expect(otherWords(sections(e.state.doc))).toEqual([]);
    e.commands.undo();
    expect(e.getMarkdown()).toContain("## Module 1: Pods");
  });
  it("is left alone when the author calls the level that", () => {
    setHierarchy({ ...DEFAULT_HIERARCHY, levels: DEFAULT_HIERARCHY.levels.map((l) => (l.id === "unit" ? { ...l, name: "Module" } : l)) });
    expect(betterWord("Module 1: Pods")).toBeNull();
    expect(betterWord("Unit 1: Pods")).toMatchObject({ name: "Module" });
  });
});
