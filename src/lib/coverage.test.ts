import { expect, it } from "vitest";
import { coverage, extract, linkFor, type Chapter } from "./coverage";
import { DEFAULT_HIERARCHY, setHierarchy } from "../../shared/curriculum";

const chapter: Chapter = {
  title: "Concurrency",
  order: 1,
  id: "a",
  audience: "Beginners",
  body: `## Lesson 1: Threads {.lesson}

By the end of this lesson, you will be able to:

- Diagnose a race condition.

### Example

An interleaving that loses a write is a race condition.

### Lab

Diagnose a race condition in the trace.

### Quiz {.assessment .formative}

Define a race condition.
`,
};
const exam = {
  ...chapter,
  title: "Exam",
  order: 2,
  id: "b",
  body: "## Test {.assessment .summative}\n\nDiagnose a race condition from a trace.",
};
it("separates lexical suggestions from confirmed links across chapters", () => {
  const model = coverage([exam, chapter], []);
  expect(model.rows).toHaveLength(1);
  expect(model.rows[0].suggestions.map((x) => x.source.stage)).toEqual(["Practice", "Summative", "Teaching", "Formative"]);
  expect(model.rows[0].gaps).toHaveLength(4);
  const links = model.evidence.map((e) => linkFor(model.rows[0].outcome, e, e.stage!));
  const reviewed = coverage([exam, chapter], links);
  expect(reviewed.rows[0].gaps).toEqual([]);
  expect(reviewed.rows[0].warnings.join(" ")).toContain("recall");
  expect(reviewed.unmapped).toHaveLength(0);
  expect(coverage([chapter, { ...exam, order: 0 }], links).changes).toHaveLength(1);
  expect(coverage([chapter], links).changes).toHaveLength(1);
  expect(coverage([{ ...chapter, audience: "Experts" }, exam], links).changes).toHaveLength(4);
  expect(coverage([{ ...chapter, body: chapter.body.replace("Define", "Explain") }, exam], links).changes).toHaveLength(1);
  expect(coverage([{ ...chapter, body: chapter.body.replace("Diagnose", "Prevent") }, exam], links).changes).toHaveLength(4);
});
it("excludes code and assessment answer lists and respects custom outcome levels", () => {
  setHierarchy({ ...DEFAULT_HIERARCHY, outcomes: "unit" });
  try {
    const model = extract({
      ...chapter,
      body: "# Scheduling {.unit}\n\n## Learning outcomes\n\n1. Explain fairness.\n\n~~~\n- sample\n~~~\n\n## Exit ticket {.formative}\n\n### Learning outcomes\n\n- Distractor.",
    });
    expect(model.outcomes.map((o) => o.lesson)).toEqual(["Scheduling"]);
    expect(model.evidence.at(-1)?.stage).toBe("Formative");
  } finally {
    setHierarchy(DEFAULT_HIERARCHY);
  }
});
it("never silently transfers a link to an ambiguous section", () => {
  const { outcomes, evidence } = extract(chapter);
  const link = linkFor(outcomes[0], evidence[0], "Teaching");
  const model = coverage([{ ...chapter, body: chapter.body + "\n### Example\n\nOther text." }], [link]);
  expect(model.changes[0].changes).toContain("Repeated heading");
  expect(model.rows[0].linked).toHaveLength(0);
});

it("checks only links affected by a revised measurement", async () => {
  const { chapterFromMarkdown } = await import("./coverage");
  const version = (cost: number) =>
    chapterFromMarkdown({
      id: "a",
      order: 1,
      markdown: "---\nvariables:\n  cost: " + cost + " ms\n---\n" + chapter.body + "\nAdd {{cost}} for the switch.",
    });
  const { rows, evidence } = coverage([version(1)], []);
  const links = evidence.map((e) => linkFor(rows[0].outcome, e, e.stage!));
  expect(coverage([version(2)], links).changes.map((c) => c.link.stage)).toEqual(["Formative"]);
});
it("requires a unique current quote before suggesting a saved alignment", async () => {
  const { alignmentLead } = await import("./coverage");
  const { outcomes, evidence } = extract(chapter);
  const report = {
    summary: "",
    outcomes: [
      {
        outcome: outcomes[0].text,
        stated: true,
        lesson: "Threads",
        measurable: true,
        rewrite: "",
        taught: "",
        practised: "",
        formative: "Define a race condition.",
        summative: "",
        gap: "",
      },
    ],
    orphans: [],
    suggestions: [],
  };
  expect(alignmentLead(report, outcomes[0], "Formative", evidence)?.source?.stage).toBe("Formative");
  expect(alignmentLead(report, outcomes[0], "Formative", [...evidence, ...evidence])?.source).toBeUndefined();
  expect(alignmentLead(report, outcomes[0], "Formative", [])?.source).toBeUndefined();
});
it("anchors lesson and evidence identities across renames and still detects edits", async () => {
  const { anchorHeadings, partition } = await import("./production");
  const body = anchorHeadings(partition(chapter.body));
  expect(anchorHeadings(partition(body))).toBe(body);
  const original = extract({ ...chapter, body });
  const link = linkFor(original.outcomes[0], original.evidence[1], "Practice");
  expect(link.lessonId).toBeTruthy();
  expect(link.sectionId).toBeTruthy();
  const moved = {
    ...chapter,
    body: "## Unit {.unit}\n" + body.replace("Lesson 1: Threads", "Lesson 2: Tasks").replace("### Lab", "### Practice"),
  };
  expect(coverage([moved], [link]).changes).toHaveLength(0);
  expect(coverage([{ ...moved, body: moved.body.replace("in the trace", "in another trace") }], [link]).changes).toHaveLength(1);
});
