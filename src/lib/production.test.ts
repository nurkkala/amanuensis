import { it, expect } from "vitest";
import { partition, moveLesson, edition, publishedEdition, revised, minutes } from "./production";
const content =
  "---\ntitle: Course\n---\n\n## A {.unit}\n\n### Start {.lesson}\n\nDuration: 10 min\n\n#### Try {.lab}\n\nDo it.\n\n#### Answers {.instructor}\n\nSecret.\n\n##### Notes\n\nPrivate\n\n## B {.unit}\n\n### Finish {.lesson}\n\nFinal.\n";
it("keeps the full hierarchy, front matter and activities during moves", () => {
  const b = partition(content);
  expect(b.lessons).toHaveLength(2);
  expect(b.slice(b.lessons[0])).toContain("Secret.");
  expect(minutes(b, b.lessons[0]).estimate).toBeGreaterThan(10);
  const next = moveLesson(b, b.lessons[0], b.units[1]);
  expect(next.indexOf("Final.")).toBeLessThan(next.indexOf("Do it."));
  expect(next).toContain("title: Course");
  expect(next.match(/Secret/g)).toHaveLength(1);
});
it("filters nested private headings from every learner edition", () => {
  for (const name of ["Student", "LMS", "Accessible", "Self-paced", "Accelerated"]) {
    const text = edition(content, name);
    expect(text).not.toMatch(/Secret|Private/);
    expect(text).toContain("Final.");
  }
  expect(edition(content, "Instructor")).toContain("Private");
});
it("applies only selected changes, preserving untouched text even with duplicate headings", () => {
  const b = partition("# A\n\nBody\n\n# A\n\nAnother.\n");
  expect(b.parts[0].text).toContain("Body");
  const edit = { index: 0, reason: "Focus", replacement: "# Revised" };
  const plan = { summary: "", edits: [edit] };
  expect(revised(b, plan, [0])).toBe("# Revised\n\n# A\n\nAnother.\n");
  expect(() => revised(b, { ...plan, edits: [edit, edit] }, [0])).toThrow();
});
it("ignores apparent headings in code when the same heading appears later", () => {
  const md = "# A\n\n~~~\n## Private {.instructor}\n~~~\n\n## Private {.instructor}\n\nSecret";
  const b = partition(md);
  expect(b.parts[0].text).toContain("~~~\n\n");
  expect(edition(md, "Student")).not.toContain("Secret");
});
it("keeps instructor solutions out of derivative versions and handles optional sections", () => {
  const md =
    "## A {.unit}\n\n### Main {.lesson}\n\nRead.\n\nAnswer: 42.\n\n#### Advanced {.optional}\n\nGo further.\n\n#### Feedback {.solution}\n\nSecret.";
  expect(edition(md, "Accelerated")).not.toMatch(/42|further|Secret/);
  expect(edition(md, "Self-paced")).toContain("Before you continue");
  expect(edition(md, "Student")).toContain("Go further.");
});

it("numbers the remaining activities in a published course edition", () => {
  const md =
    "---\nmode: curriculum\ncurriculum-level: course\n---\n\n## Intro {.unit}\n\n### One {.lesson}\n\n#### Hidden {.lab .instructor}\n\n#### Try {.lab}\n\n#### Check {.assessment}";
  expect(publishedEdition(md, "Student")).toContain("Lab 1.1.1: Try");
  expect(publishedEdition(md, "Instructor")).toContain("Lab 1.1.2: Try");
  expect(publishedEdition(md, "LMS")).toContain("Assessment 1.1.1: Check");
});
