import { expect, it } from "vitest";
import { course } from "./course";
import { confirmTerm, demand } from "./teaching";
import { partition } from "./production";
it("distinguishes mentions from prerequisites and follows depth", () => {
  const markdown = "## First\n\nThread: Worker.\n\n## Then\n\nTasks: Units.\n\nUse a thread.\n\n## Last\n\nRequires: Tasks";
  const model = (markdown: string) => course([{ id: "a", order: 1, markdown, links: [] }]);
  const c = model(markdown);
  expect(demand(c).map((r) => r.depth)).toEqual([0, 0, 1]);
  const next = confirmTerm(partition(markdown), c.steps[1], "thread");
  expect(demand(model(next)).map((r) => r.depth)).toEqual([0, 1, 2]);
});
it("matches row labels and ignores numeric substrings and code", async () => {
  const { numericalChanges } = await import("./numerical");
  const markdown =
    "## Results\n\n| Test | Cost |\n|---|---|\n| Dispatch | 40 ms |\n\nWe measured 40 ms.\n\nAlso 140 ms.\n\n```\n40 ms\n```";
  const d = { id: "a", order: 1, links: [], markdown };
  const updates = numericalChanges([d], [{ ...d, markdown: markdown.replace("40 ms", "100 ms") }]);
  expect(updates[0].hits.map((h) => h.passage)).toEqual(["We measured 40 ms."]);
});
it("packages starter code, validates choices and recomputes graded variants", async () => {
  const { bank, qti, starters } = await import("./resources");
  const { unzipSync, strFromU8 } = await import("fflate");
  const zip = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()));
  const source = "\x60\x60\x60javascript file=test.js\nconst a=2;\n\x60\x60\x60";
  expect(strFromU8((await zip(starters(source)))["test.js"])).toContain("const a=2;");
  expect(() => starters(source.replace("test.js", "../test.js"))).toThrow();
  const rows = bank(`- outcome: Speed & time
  difficulty: introductory
  question: "Double {{x}}"
  choices: ["{{x}}", "{{twice}}"]
  correct: 2
  variants: [{x: 2, twice: x*2}, {x: 5, twice: x*2}]`);
  expect(rows[1].choices).toEqual(["5", "10"]);
  const file = strFromU8((await zip(qti(rows)))["item1.xml"]);
  expect(file).toContain("Speed &amp; time");
  expect(file).toContain("<value>c2</value>");
});
it("joins overlapping exact phrase matches without matching paraphrases", async () => {
  const { commonPhrases } = await import("./wording");
  const source = "When several tasks finish at once, the workers leave together.";
  expect(commonPhrases(source, "An observation. WHEN several tasks finish at once the workers leave together.")).toEqual([
    "when several tasks finish at once the workers leave together",
  ]);
  expect(commonPhrases(source, "Simultaneous completion releases workers.")).toEqual([]);
});
