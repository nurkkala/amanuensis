import { expect, test } from "vitest";
import { editorialRequest, localTask } from "./deskIntent";
import { savedPassage, stamp, wordingChoices, localConcern } from "./deskContext";
import { assessmentCoverage, pathways } from "./deskPaths";
import { revisionChoices } from "./diff";
import { chapterFromMarkdown, extract, linkFor } from "./coverage";
import { course } from "./course";
import { docOf } from "./checks/testing";

test("follow-ups and explicit tool commands stay distinct from questions", () => {
  expect(editorialRequest("Do what you just suggested.").kind).toBe("follow");
  expect(editorialRequest("Please use your second suggestion.").kind).toBe("follow");
  expect(editorialRequest("Should I do what you suggested?").kind).toBe("ask");
  expect(editorialRequest("Actually, combine those two lessons")).toEqual({ kind: "combine", unit: "lessons" });
  expect(localTask("Show me assessment coverage")).toBe("coverage");
  expect(localTask("What changed since the last checkpoint?")).toBe("impact");
  expect(localTask("Open teaching materials")).toBe("Materials");
  expect(localTask("What should I include in teaching materials?")).toBeUndefined();
});

test("passage fingerprints reject stale, overlapping and invalid ranges", () => {
  const doc = docOf("One.\n\nTwo.");
  const blocks = [{ from: 0, to: doc.child(0).nodeSize }];
  const target = { blocks, scope: "Paragraph", title: "", stamp: stamp(doc, blocks) };
  const turn = { id: "1", role: "user" as const, content: "Thoughts?", target };
  expect(savedPassage(docOf("One.\n\nElse."), turn)).toEqual(target);
  expect(savedPassage(docOf("Two.\n\nElse."), turn)).toBeUndefined();
  expect(stamp(doc, [...blocks, ...blocks])).toBe("");
  expect(stamp(doc, [{ from: 0, to: 999 }])).toBe("");
});

test("individual changes round-trip and preserve fenced code", () => {
  const before = "The left key.\n\n~~~sql\nSELECT 1;\n\nSELECT 2;\n~~~\n\nThe right key.";
  const after = before.replace("left", "first").replace("right", "second").replace("1;", "3;");
  const parts = revisionChoices(before, after);
  expect(parts).toHaveLength(3);
  expect(parts.map((p) => p.before).join("\n\n")).toEqual(before);
  expect(parts.map((p) => p.after).join("\n\n")).toEqual(after);
  expect(revisionChoices(before + "\n", after)).toEqual([]);
  expect(wordingChoices("The tiny row.", "The short row.")).toMatchObject([{ was: "tiny", now: "short" }]);
});

const chapter = (markdown: string, id = "a", order = 1) => ({ id, order, markdown, links: [] });
test("one assessment supports multiple outcomes, while stale and practice links do not count", () => {
  const a = chapter(
    "# Keys {.lesson}\n\nLearning outcomes:\n\n- Select.\n- Explain.\n- Test.\n\n## Quiz {.assessment .formative}\n\nChoose a key.",
  );
  const data = extract(chapterFromMarkdown(a));
  const links = data.outcomes.map((o, i) => linkFor(o, data.evidence[0], i === 2 ? "Practice" : "Formative"));
  const coverage = assessmentCoverage(course([{ ...a, links }]));
  expect(coverage.forTest(coverage.tests[0]).map((r) => r.text)).toEqual(["Select.", "Explain."]);
  expect(coverage.missing.map((r) => r.text)).toEqual(["Test."]);
  expect(assessmentCoverage(course([{ ...a, links, markdown: a.markdown + " Extra." }])).missing).toHaveLength(3);
});
test("cross-chapter pathways preserve converging routes once and stop on cycles", () => {
  const a = chapter("# A\n\nAlpha means start.\n\n# B\n\nRequires: Alpha\n\nBeta means middle.");
  const b = chapter("# C\n\nRequires: Alpha\n\nGamma means side.\n\n# D\n\nRequires: Beta, Gamma, Unknown", "b", 2);
  const model = course([b, a]);
  const path = pathways(model, model.steps[3]);
  expect(path.steps.map((s) => s.title)).toEqual(["A", "B", "C", "D"]);
  expect(path.missing).toEqual(["unknown"]);
  const now = course([{ ...a, markdown: a.markdown.replace("start.", "start.\n\nRequires: Gamma") }, b]);
  const impact = pathways(now, now.steps[0], model);
  expect(impact.steps).toHaveLength(4);
  expect(impact.routes.filter((r) => r.to.title === "D")).toHaveLength(2);
  expect(localConcern(now.steps, now.steps[0])?.step.title).toBe("C");
});
