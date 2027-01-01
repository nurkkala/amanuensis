// @vitest-environment jsdom
import { expect, it } from "vitest";
import { open } from "../editor/markdown/testing";
import { headingCitations, decorateCitations } from "./headingCitations";
import { partLevels } from "../../shared/curriculum";

function index(markdown: string, curriculum = false) {
  const editor = open(markdown);
  const citations = headingCitations(
    editor.state.doc,
    curriculum ? partLevels({ mode: "curriculum", level: "course" }) : null,
  );
  editor.destroy();
  return citations;
}
it("matches complete, unique headings, with the longest matching title winning", () => {
  const model = index(
    "# Choosing keys\n\n## Choosing keys carefully\n\n## Results\n\n## Choosing keys twice\n\n## Choosing keys twice\n\n## Cost (A+B)?",
  );
  expect(
    model
      .matches("See Choosing keys carefully, then “Choosing keys” and Cost (A+B)?")
      .map((m) => m.location.label.replaceAll("\u2009", "")),
  ).toEqual(["1·1", "1", "1·5"]);
  expect(model.matches("Bad results from choosing keys twice or choosing keystrokes.")).toEqual([]);
  expect(model.matches("See “Results”.")).toHaveLength(1);
  expect(index("").matches("Nothing here")).toEqual([]);
});
it("uses current heading roles, activity numbers, and typographic punctuation", () => {
  const model = index(
    "# Unit {.unit}\n\n## Bookings {.lesson}\n\n### Test the curator's proposals {.lab}\n\n### Check answers {.assessment .formative}",
    true,
  );
  expect(
    model.matches("See “Test the curator’s proposals”, then Check answers.").map((m) => m.location.label),
  ).toEqual(["U1 L1 Lab 1", "U1 L1 Form 1"]);
  expect(model.matches("check answers")[0].location.tone).toBe("assessment");
});
it("leaves links, math and code intact, and adds keyboard accessible local buttons to prose", () => {
  const model = index("# Writing clearly");
  const root = document.createElement("div");
  root.innerHTML =
    '<p>See <strong>Writing</strong> clearly or “Writing <em>clearly</em>”.</p><p>Writing </p><p>clearly</p><p>Writing <code>omit</code>clearly</p><pre>Writing clearly</pre><code>Writing clearly</code><a href="/">Writing clearly</a><span class="katex">Writing clearly</span>';
  const visits: number[] = [];
  decorateCitations(root, model, (p) => visits.push(p));
  const buttons = root.querySelectorAll("button");
  expect(buttons).toHaveLength(2);
  expect(root.querySelectorAll("p button")).toHaveLength(2);
  expect(buttons[0].getAttribute("aria-label")).toContain("Writing clearly");
  buttons[1].click();
  expect(visits).toEqual([model.locations[0].pos]);
});
