import { it, expect } from "vitest";
import { buildAtlas, subtree } from "./atlas";
import { course } from "./course";

const parse = (markdown: string, id = "doc") => course([{ id, order: 0, links: [], markdown }]).steps;
it("separates shared words from authored dependencies and collects plural uses", () => {
  const steps = parse(`# Early
We use primary keys.
# Keys
**Primary key** means a chosen identifier.
# More
**Foreign key** means a reference.
# Lab {.lab}
Choose two primary keys.
# Decoy
A monkey.
\`\`\`sql
PRIMARY KEY
\`\`\``);
  const index = buildAtlas(steps);
  expect(index.definitions.has("key")).toBe(false);
  expect(index.hits.get("primary key")?.map((h) => [h.relation, h.type, h.early])).toEqual([
    ["Uses", "Explanation", true],
    ["Defines", "Definition", false],
    ["Uses", "Lab", false],
  ]);
  expect(index.hits.get("key")).toHaveLength(4);
  expect(index.relations.filter((r) => r.label === "Shares term")).toHaveLength(2);
  expect(index.impact("key").terms).toEqual([]);
});
it("traces multiple paths through a cycle, preserving definitions and identifying gaps", () => {
  const index = buildAtlas(
    parse(`# A
Root means a result of omega.
# B
Requires: root, missing
Beta means a detail.
# C
Gamma means another root.
# D
Requires: beta, gamma
Omega means a conclusion.
# E {.assessment .formative}
Explain omega.`),
  );
  const impact = index.impact("root");
  expect(impact.terms.sort()).toEqual(["beta", "gamma", "omega"]);
  expect(impact.distance.get("omega")).toBe(2);
  expect(impact.paths).toHaveLength(4);
  expect(impact.steps.map((s) => s.title)).toEqual(["A", "B", "C", "D", "E"]);
  expect(index.hits.get("missing")?.[0].relation).toBe("Requires");
  expect(index.definitions.has("missing")).toBe(false);
  expect(index.hits.get("omega")?.at(-1)?.type).toBe("Assessment");
});
it("keeps references to outside definitions visible inside an arbitrary section", () => {
  const steps = parse(`# Intro
A **telescope** is an optical instrument.
# Results
## A
Compare telescopes.
# Conclusion
No data.`);
  const index = buildAtlas(subtree(steps, steps[1]), false, buildAtlas(steps).terms);
  expect(index.terms).toEqual(["telescope"]);
  expect(index.hits.get("telescope")?.[0].step.title).toEqual("A");
  expect(index.definitions.size).toBe(0);
});
it("does not infer reading order between unrelated library documents", () => {
  const steps = [...parse("# A\nUse a lens."), ...parse("# B\nLens: a refracting element.", "another")];
  expect(buildAtlas(steps, true).hits.get("lens")?.[0].early).toBe(false);
  expect(buildAtlas(steps).hits.get("lens")?.[0].early).toBe(true);
});
