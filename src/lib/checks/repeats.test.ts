import { describe, expect, it } from "vitest";
import { emptyGuide } from "../../../shared/checks";
import { instantChecks } from ".";
import { buildModel } from "./model";
import { repeats } from "./repeats";
import { docOf } from "./testing";

const of = (md: string) => repeats(docOf(md));
const titles = (md: string) => of(md).map((f) => f.title);
const INTRO = "Bread rises because yeast turns sugar into gas, and the gas is trapped by gluten.";
const drawing = (lines: string, attrs = "mermaid") => `\`\`\`${attrs}\n${lines}\n\`\`\``;
const ONE = drawing('flowchart LR\n a["Mix"] --> b["Rise"] --> c["Bake"] --> d["Cool"]', '{#fig:steps .mermaid caption="Steps"}');
const TWO = drawing("graph TD\n x[Mix] --> y[Rise]\n y --> z[Bake]\n z --> w[Cool]\n style x fill:#f9f");

describe("repeated passages", () => {
  it("finds versions of a section, though the figure was redrawn and the text edited", () => {
    const md = `# Bread\n\n## Steps\n\n${INTRO}\n\n${ONE}\n\nThen it is cooled on a rack.\n\n## Steps\n\n${INTRO} Salt slows it.\n\n${TWO}\n\n## Steps\n\n${INTRO}\n\n${TWO}\n\n## Storage\n\nKeep it dry.`;
    const [f, ...rest] = of(md);
    expect(rest).toEqual([]);
    expect(f.title).toBe("“Steps” is here three times");
    expect(f.detail).toContain("differ");
    // Keeping the second leaves everything else, and one of them.
    const doc = docOf(md);
    const cuts = f.fixes[1].edits;
    const left = doc.textBetween(0, cuts[0].from, "\n") + doc.textBetween(cuts[0].to, cuts[1].from, "\n") + doc.textBetween(cuts[1].to, doc.content.size, "\n");
    expect(left.match(/Bread rises/g)).toHaveLength(1);
    expect(left).toContain("Salt slows it.");
    expect(left).toContain("Keep it dry.");
  });
  it("finds a paragraph or a figure that was pasted twice", () => {
    expect(titles(`${INTRO}\n\nOther words.\n\n${INTRO}`)).toEqual(["A passage is here twice"]);
    expect(titles(`# A\n\n${ONE}\n\n# B\n\n${TWO}`)).toEqual(["Two versions of one figure"]);
    expect(titles(`# A\n\n${ONE}\n\n# B\n\n${ONE}`)).toEqual(["One figure is here twice"]);
  });
  it("leaves alone what is alike on purpose", () => {
    expect(titles("## Exercises\n\nMeasure the flour, then compare its weight with the weight of the water you used.\n\n## Yeast\n\nText.\n\n## Exercises\n\nExplain how salt changes the crumb and why bakers add it only after the dough rests.")).toEqual([]);
    expect(titles("To install it on a Mac, open the terminal, paste the command below and wait until it says that it has finished.\n\nTo install it on Windows, open the console, type the command below and wait until it says that it has finished.")).toEqual([]);
    expect(titles("Click Save.\n\nClick Save.")).toEqual([]);
    expect(titles(`${drawing("graph TD\n a[Start] --> b[Read] --> c[End]")}\n\n${drawing("graph TD\n a[Start] --> b[Write] --> c[Check] --> d[End]")}`)).toEqual([]);
  });
  it("doesn't offer to remove a section that has other sections under it", () => {
    const [f] = of(`# Dough\n\n${INTRO}\n\n# Dough\n\n${INTRO}\n\n## Kneading\n\nFold and turn.`);
    expect(f.places).toHaveLength(2);
    expect(f.fixes).toEqual([]);
  });
  it("is reported once, with no remark about the titles", () => {
    const list = instantChecks(buildModel(docOf(`## Steps\n\n${INTRO}\n\n## Steps\n\n${INTRO}`)), "general", emptyGuide());
    expect(list.map((f) => f.key).filter((k) => /^(repeat|heading-twice)/.test(k))).toEqual(["repeat:section:Steps"]);
  });
});
