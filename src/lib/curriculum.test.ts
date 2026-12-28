// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { ASSESSMENT_TYPES, assessmentInstruction, assessmentOf, levelOf, markAssessment } from "../../shared/curriculum";
import { CurriculumGapsSchema, CurriculumOutlineSchema } from "../../shared/schemas";
import { curriculumGuide, persona } from "../../server/prompts";
import { attrsInWords } from "../editor/crossrefs";
import { open as openEditor } from "../editor/markdown/testing";
import { editorRef } from "./app";
import { joinFrontMatter, splitFrontMatter } from "./doc";
import { restore } from "./docstate";
import { insertSections, lessonAt, outcomesOf, partNames, sections, setKind } from "./outline";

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
  it("are numbered within the part above, and flagged when out of place", () => {
    const e = open(COURSE);
    const all = sections(e.state.doc);
    const names = partNames(all);
    expect(all.map((s) => names.get(s.pos)?.name ?? s.assessment ?? "-")).toEqual(["Unit 1", "Lesson 1", "Topic 1", "Lesson 2", "-", "summative", "Unit 2", "Lesson 1"]);
    expect([...names.values()].every((n) => !n.misplaced)).toBe(true);
    const bad = sections(open("## A {.lesson}\n\n### B {.unit}\n").state.doc);
    expect(partNames(bad).get(bad[1].pos)!.misplaced).toBe("lesson");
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
  it("lay the document's own levels out from heading level 2", () => {
    expect(curriculumGuide("course")).toContain("units at heading level 2, lessons at heading level 3, topics at heading level 4");
    expect(curriculumGuide("lesson")).toContain("topics at heading level 2");
    const ctx = { title: "T", mode: "curriculum" as const, purpose: "", audience: "", styleNotes: "", outline: [] };
    expect(persona({ ...ctx, level: "unit" })).toContain("The document as a whole is a unit.");
    expect(persona({ ...ctx, mode: "technical" })).not.toContain("as a whole is a");
  });
  it("ask for each section's kind", () => {
    const section = { level: 2, title: "T", intent: "i", kind: "unit" };
    expect(CurriculumOutlineSchema.safeParse({ note: "", sections: [section] }).success).toBe(true);
    expect(CurriculumGapsSchema.safeParse({ summary: "", additions: [{ ...section, after: "", why: "" }] }).success).toBe(true);
    expect(CurriculumOutlineSchema.safeParse({ note: "", sections: [{ ...section, kind: "module" }] }).success).toBe(false);
  });
});
