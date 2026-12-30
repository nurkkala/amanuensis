import { expect, test } from "vitest";
import { passageAt, verifiedClaims } from "./replay";
import { partition } from "./production";
import { liveDocument } from "./liveDocument";
import { numericalChanges } from "./numerical";
import { localTask } from "./deskIntent";

test("follow an ID through a rename and reject ambiguous headings", () => {
  const selected = partition("# After {#fixed}\n\nBody").parts[0];
  expect(passageAt("# Before {#fixed}\n\nOld\n\n## Child\n\nNested.\n\n# Later", selected, "")).toContain("Nested.");
  expect(passageAt("# After {#other}\n\nDifferent", selected, "")).toBe("");
  expect(passageAt("# After\n\nA\n\n# After\n\nB", selected, "")).toContain("Ambiguous");
  expect(passageAt("# A\n\nA key.\n\nOther.\n\n# B\n\nKey fact.", selected, "key")).not.toContain("Other.");
});
test("quote pairs require two distinct exact matches in the claimed locations", () => {
  const left = "A key cannot be null.",
    right = "Missing identifiers are permitted.";
  const pair = { first: 0, second: 1, left, right, reason: "Check terminology" };
  const parts = partition("# Alpha\n\n" + left + "\n\n# Beta\n\n" + right).parts;
  expect(
    verifiedClaims(parts, { pairs: [pair, pair, { ...pair, left: "This is fabricated." }, { ...pair, first: 1 }] }),
  ).toMatchObject({ skipped: 3, accepted: [{ first: "Alpha", second: "Beta" }] });
});
test("live values update chart data, practice and answers without touching ordinary code", () => {
  const md =
    "# Task\n\nTry {{items}}.\n\n~~~chart\nvalue: {{total|number}}\n~~~\n\n~~~sql\nSELECT {{items}}\n~~~\n\n# Answers {.instructor}\n\nResult = {{total}}";
  const live = liveDocument(md, { items: 4, total: "items * 6" });
  expect(live.uses.map((u) => u.line)).toEqual(["Try 4.", "value: 24", "Result = 24"]);
  expect(live.next).toContain("{{items}}");
});
test("follow a changed cell beyond a literal repetition into a conclusion in another document", () => {
  const d = { id: "a", order: 1, links: [], markdown: "# Results\n\n| Task | Time |\n|---|---|\n| Dispatch | 10 ms |" };
  const e = {
    ...d,
    id: "b",
    markdown: "# Impact\n\nIt takes 10 ms.\n\nTherefore choose a single core.\n\n# Other\n\nThus we agree.",
  };
  expect(
    numericalChanges([d, e], [{ ...d, markdown: d.markdown.replace("10 ms", "30 ms") }, e])[0].leads,
  ).toMatchObject([{ id: "b", passage: "Therefore choose a single core." }]);
  expect(localTask("show editorial roundtable")).toBe("Debate");
});
