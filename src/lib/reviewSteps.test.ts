import { expect, test } from "vitest";
import { reviewSteps, reviewFinding, mentionedHeading } from "./reviewSteps";
import { namedScope } from "./deskIntent";

test("the review keeps each suggestion separate and leaves the closing invitation out", () => {
  expect(
    reviewSteps(
      "Here are my priorities.\n\n1. **Opening** — shorten it.\n2. **Field kit** — add a case.\n\nWhich should we address first?",
    ),
  ).toEqual(["Opening — shorten it.", "Field kit — add a case."]);
  expect(reviewSteps("Start here.\n\n- Try A.\n- Try B.\n\n```insert\nShould not appear\n```")).toEqual([
    "Try A.",
    "Try B.",
  ]);
  expect(
    reviewSteps("# Review\n\n## 1. Opening\n\nAdd context.\n\n## 2. Field kit\n\n- Explain assumptions."),
  ).toEqual(["Opening\nAdd context.", "Field kit\n- Explain assumptions."]);
  expect(reviewSteps("A first paragraph.\n\nA second one.")).toEqual(["A first paragraph.", "A second one."]);
});
test("heading shortcuts require a unique phrase and avoid ambiguous matches", () => {
  const headings = [{ title: "A simple test" }, { title: "What’s next?" }];
  expect(mentionedHeading("In **What’s next?**, link back to the example.", headings)).toBe(1);
  expect(mentionedHeading("A simple test and what's next", headings)).toBeUndefined();
  expect(mentionedHeading("A simple test", headings.concat(headings))).toBeUndefined();
  expect(mentionedHeading("A simple testing idea", headings)).toBeUndefined();
  expect(namedScope("Review my entire document.")).toBe("Document");
  expect(namedScope("Review my book title.")).toBe("");
});

test("one labelled finding keeps its five fields together despite blank lines and formatting", () => {
  const reply =
    "### Suggestion 1\n\n**Where:** Opening\n\n**Quote:** “The fox jumps.”\n\nWhat: Too vague.\n\nWhy: Readers need a cue.\n\nSuggested action: Give it a color.";
  expect(reviewSteps(reply).map(reviewFinding)).toEqual([
    {
      where: "Opening",
      quote: "The fox jumps.",
      what: "Too vague.",
      why: "Readers need a cue.",
      action: "Give it a color.",
    },
  ]);
});
