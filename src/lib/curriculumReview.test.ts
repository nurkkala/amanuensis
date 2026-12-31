import { test, expect } from "vitest";
import { course } from "./course";
import { chapterFromMarkdown, extract, linkFor } from "./coverage";
import { moveLesson, partition } from "./production";
import { assessmentFit, initialLoad, workload, sequence, trialText, faults } from "./curriculumReview";
import { localTask } from "./deskIntent";

const markdown = `# Intro {.unit}

## Identify {.lesson}

Learning outcomes

- Defend the primary key.

### Rows {.topic}

Primary key means identifier.

### Secret {.instructor}

Do not reveal.

### Try {.lab}

Use a primary key.

Answer: classified

## Join {.lesson}

Requires: primary key

Later spoiler.`;
const doc = { id: "demo", order: 2, links: [], markdown };
test("restrict the learner to earlier student text", () => {
  const b = partition(markdown);
  const text = trialText(
    b,
    b.parts.find((p) => p.title === "Try")!,
    [
      { ...doc, order: 1, markdown: "Earlier" },
      { ...doc, order: 3, markdown: "Future" },
    ],
    2,
  );
  expect(text).toContain("Earlier");
  expect(text).toContain("Use a primary key");
  expect(text).not.toMatch(/Future|reveal|classified|spoiler/);
});
test("a practice opportunity clears a term and changing the order reverses the dependency", () => {
  const rows = workload(course([doc]));
  expect(rows.find((r) => r.step.title === "Rows")?.pending).toContain("primary key");
  expect(rows.find((r) => r.step.title === "Try")?.relieved).toEqual(["primary key"]);
  const b = partition(markdown);
  const moved = partition(moveLesson(b, b.lessons[1], b.units[0], b.lessons[0]));
  const [edge] = sequence(moved, doc.id);
  expect(edge.from.index).toBeGreaterThan(edge.to.index);
  expect(b.lessons[0].title).toBe("Identify");
});
test("show cycles and unused definitions", () => {
  const data = course([
    {
      ...doc,
      markdown:
        "# One\n\nAlpha means A.\n\nRequires: Beta\n\n# Two\n\nBeta means B.\n\nRequires: Alpha\n\nGamma means C.",
    },
  ]);
  expect(
    faults(data)
      .map((f) => f.message)
      .join(" "),
  ).toMatch(/Circular prerequisite.*One → Two → One.*Gamma/i);
});
test("evidence order counts only current links", () => {
  const d = { ...doc, markdown: markdown.replace("### Secret {.instructor}", "### Test {.assessment .summative}") };
  const { outcomes, evidence } = extract(chapterFromMarkdown(d));
  const links = evidence.filter((e) => e.stage).map((e) => linkFor(outcomes[0], e, e.stage!));
  expect(
    faults(course([{ ...d, links }]))
      .map((f) => f.message)
      .join(" "),
  ).toContain("Assessment before confirmed practice");
  expect(
    faults(course([{ ...d, links, markdown: d.markdown.replace("reveal", "show") }]))
      .map((f) => f.message)
      .join(" "),
  ).toContain("Taught without a confirmed assessment");
});
test("reasoning and navigation", () => {
  expect(assessmentFit("Defend a primary key", "Name a primary key.").prompts.join(" ")).toContain("less reasoning");
  expect(localTask("show the cognitive load heatmap")).toBe("Concept load");
  expect(localTask("simulate this lab")).toBe("Try a lab");
});

test("concept load starts inside the selected lesson and preserves a specific topic", () => {
  const rows = workload(course([doc]));
  const heading = (title: string) => rows.find((row) => row.step.title === title)!.step.heading;
  rows.forEach((row) => {
    row.load = ({ Rows: 4, Secret: 1, Try: 10, Join: 20 } as Record<string, number>)[row.step.title] ?? 0;
  });
  const lesson = initialLoad(rows, "demo", heading("Identify"));
  expect(lesson.within).toBe("Identify");
  expect(rows[lesson.index].step.title).toBe("Rows");
  expect(rows[initialLoad(rows, "demo", heading("Secret")).index].step.title).toBe("Secret");
  expect(initialLoad(rows, "missing", 1)).toEqual({ index: 0 });
});
