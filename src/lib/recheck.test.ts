import { expect, it } from "vitest";
import { followTopic, compareFindings } from "./recheck";
import { questionFor } from "./capabilities";
import { deskIntent } from "./deskIntent";

it("recognizes natural wording without taking over open questions or editing requests", () => {
  for (const [question, mode] of [
    ["Do my students have enough background to tackle this exercise?", "readiness"],
    ["Have they practiced what this lab requires?", "readiness"],
    ["Is every outcome taught and assessed?", "alignment"],
    ["What else would I need to change if I rewrote this lesson?", "dependencies"],
    ["How readable is this paragraph?", "writing"],
    ["Is this claim well supported?", "evidence"],
    ["Could you tell me how clear is this passage?", "writing"],
  ])
    expect(questionFor(question, true)).toBe(mode);
  expect(deskIntent("Which sections use primary keys?")).toBe("graph");
  expect(questionFor("Have they practiced what this lab requires?", false)).toBeUndefined();
  expect(questionFor("Please revise this lab and check it.", true)).toBeUndefined();
  expect(questionFor("What if I removed this example and added a lab?", true)).toBeUndefined();
});
it("short follow-ups use only evidence from the open investigation", () => {
  expect(followTopic("Where did they practice that?", "readiness")).toBe("findEarlierPractice");
  expect(followTopic("What about concept load?", "readiness")).toBe("checkConceptLoad");
  expect(followTopic("Which outcome does this support?", "readiness")).toBe("checkOutcomeCoverage");
  expect(followTopic("Which outcome does this support?", "writing")).toBeUndefined();
  expect(followTopic("And where else is it used?", "graph")).toBe("findAffectedPassages");
  expect(followTopic("Why?", "writing")).toBe("why");
  expect(followTopic("What's still missing?", "alignment")).toBe("gaps");
  expect(followTopic("What should I do next?", "dependencies")).toBe("next");
  expect(followTopic("What changed?", "evidence")).toBe("changes");
  expect(followTopic("What changed since my checkpoint?", "graph")).toBeUndefined();
  expect(followTopic("Why does this matter for writers?", "graph")).toBeUndefined();
});
it("detects substitutions and repeated items, ignoring order and restored edits", () => {
  const before = ["A", "A", "B"];
  expect(compareFindings(before, ["B", "A", "C"])).toEqual({ removed: ["A"], added: ["C"] });
  expect(compareFindings(before, ["B", "A", "A"])).toEqual({ removed: [], added: [] });
});
