import { expect, test } from "vitest";
import { bookmark, conflicts, conventions, nextPassage } from "./continuity";
import { coordinated } from "./deskIntent";
import { course } from "./course";
const steps = (markdown: string) => course([{ id: "a", order: 0, links: [], markdown }]).steps;
test("a return visit can follow a changed explanation to a still unchanged exercise", () => {
  const a = "# Lesson {.lesson}\n\n## Keys\n\nPrimary key means ID.\n\n## Try {.lab}\n\nPick a primary key.";
  const old = steps(a),
    now = steps(a.replace("ID.", "an identifier."));
  const saved = bookmark(now, now[1], bookmark(old, old[1]));
  expect(JSON.stringify(saved)).not.toContain("Keys");
  expect(nextPassage(now, saved)).toMatchObject({ related: { title: "Try" }, changed: { title: "Keys" } });
});
test("compare opposed wording and amounts, skipping questions and excerpts in code", () => {
  const list = steps(
    "# Old\n\nA row must have a key. The cap is 3.\n\n# New\n\nA row must not have a key. The cap is 6. The cap is 8?\n\n~~~\nThe cap is 10.\n~~~",
  );
  expect(conflicts(list).map((c) => c.quote)).toEqual(["A row must not have a key.", "The cap is 6."]);
});
test("a recommendation needs different surrounding text", () => {
  const decision = { was: "utilize", now: "use", before: "", after: " a key" };
  expect(conventions([decision, decision], [])).toHaveLength(0);
  expect(conventions([decision, { ...decision, after: " a table" }], [])).toHaveLength(1);
  expect(coordinated("Move the material into lesson 3 and update exercises")).toBe(true);
  expect(coordinated("Should I move this to a later lesson?")).toBe(false);
});
