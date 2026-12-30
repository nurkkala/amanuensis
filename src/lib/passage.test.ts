import { describe as suite, expect, it } from "vitest";
import { docOf } from "./checks/testing";
import { describe, placePassage } from "./passage";

const C = "In the **Concurrency** model, you are dealing with both tasks at once by switching between them rapidly. You interleave the execution of both to give the illusion of progress, like a juggler with many balls.";
const P = "In the **Parallelism** model, you are executing both tasks at once because you have separate physical resources, such as cores. This is like two jugglers, each with their own ball.";
const C2 = C.replace("you are dealing with", "the system manages").replace("You interleave", "It interleaves");
const P2 = P.replace("you are executing", "the system executes").replace("you have", "it has");
const FIG = (extra = "", info = "mermaid") => `\`\`\`${info}\nflowchart LR\n a["Start"] --> b["Switch"] --> c["Resume"]${extra}\n\`\`\``;
const DOC = `# Course\n\nAn opening paragraph that welcomes the reader to the course.\n\n## Models\n\n<!-- intent: Compare them. -->\n\n${FIG("", '{#fig:t .mermaid caption="Tasks"}')}\n\n${C}\n\n${P}\n\n## Laws\n\n<!-- intent: Speedup. -->\n\n## Limits\n\nMemory bandwidth is shared among all the cores of a processor, so it limits speedup.`;

/** The document's text after the changes. */
function result(md: string, passage: string) {
  let doc = docOf(md);
  const placed = placePassage(doc, docOf(passage));
  const out: string[] = [];
  let at = 0;
  const read = (from: number, to: number) => doc.nodesBetween(from, to, (n, pos, parent) => (parent === doc && pos >= from && pos < to && out.push(n.textContent.slice(0, 34)), false));
  for (const c of placed.changes) (read(at, c.from), c.nodes.forEach((n) => out.push(`+${n.textContent.slice(0, 34)}`)), (at = c.to));
  read(at, doc.content.size);
  return { ...placed, text: out.filter(Boolean), says: describe(placed) };
}

suite("a passage from the chat", () => {
  it("replaces the paragraphs it rewrites", () => {
    const r = result(DOC, `${C2}\n\n${P2}`);
    expect(r.changes).toMatchObject([{ replaces: 1, section: "Models" }, { replaces: 1, section: "Models" }]);
    expect(r.says).toBe("Replace two parts of the document");
    expect(r.text.filter((t) => /model/.test(t))).toEqual(["+In the Concurrency model, the syste", "+In the Parallelism model, the syste"].map((t) => t.slice(0, 35)));
  });
  it("changes several places, and leaves alone what stays the same", () => {
    const r = result(DOC, `An opening paragraph that warmly welcomes every reader to this course.\n\n${C}\n\n${P2}\n\nMemory bandwidth is shared among the cores of one processor, which limits speedup.`);
    expect(r.changes.map((c) => [c.section, c.replaces])).toEqual([["Course", 1], ["Models", 1], ["Limits", 1]]);
    expect(r.says).toBe("Replace three parts of the document");
  });
  it("puts new paragraphs beside the ones they came with", () => {
    const r = result(DOC, `${C2}\n\nOperating systems have worked this way for sixty years.\n\n${P2}`);
    expect(r.says).toBe("Make three changes");
    expect(r.text.slice(-6, -2)).toEqual([expect.stringMatching(/^\+In the Con/), expect.stringMatching(/^\+Operating/), expect.stringMatching(/^\+In the Par/), "Laws"]);
  });
  it("leaves nothing behind when paragraphs are merged", () => {
    const r = result(`## A\n\n${C}\n\n${P}\n\nEnd.`, `${C2} ${P2}`);
    expect(r.changes).toMatchObject([{ replaces: 2 }]);
    expect(r.text).toHaveLength(3);
  });
  it("fills in a section that has only its heading and purpose", () => {
    const r = result(DOC, "## Laws\n\nAmdahl's law bounds speedup by the serial fraction.\n\nGustafson's law scales the problem.");
    expect(r.says).toBe("Add to “Laws”");
    expect(r.text.slice(-5)).toEqual(["Laws", "+Amdahl's law bounds speedup by the", "+Gustafson's law scales the problem", "Limits", "Memory bandwidth is shared among a"].map((t) => t.slice(0, t[0] === "+" ? 35 : 34)));
  });
  it("keeps a redrawn figure's label and caption", () => {
    const [c] = result(DOC, FIG(" --> d[\"End\"]")).changes;
    expect(c.replaces).toBe(1);
    expect(c.nodes[0].attrs.info).toContain("#fig:t");
    expect(c.nodes[0].attrs.info).toContain("Tasks");
  });
  it("is only inserted when it's new, and says when it's there already", () => {
    expect(result(DOC, "Caches keep copies of recently used data close to each core, and must agree on what it holds.").changes).toEqual([]);
    expect(result(DOC, `${"A long and wholly new discussion of caches, buses, interconnects and coherence protocols follows here. ".repeat(6)}\n\nMemory bandwidth is shared among all processor cores, so it limits speedup.`).changes).toEqual([]);
    expect(result(DOC, `${C}\n\n${P}`)).toMatchObject({ changes: [], present: true });
  });
});

suite("headed chat rewrites", () => {
  const title = "### Keys {#keys .topic}";
  const sql = "```sql\nSELECT * FROM artwork;\n```";
  const reply = [title, C, sql, P].join("\n\n");
  const original = [title, "<!-- intent: Demonstrate keys. -->", C, "Repeated Q&A.", sql, P, "#### Child", "Child text.", "### Exercise", "Exercise text."].join("\n\n");
  it("targets just the omission, preserving the note, SQL, children and sibling", () => {
    const doc = docOf(original);
    const placed = placePassage(doc, docOf(reply));
    expect(placed.sectionPreview).toBe(true);
    expect(placed.changes).toMatchObject([{ replaces: 1, nodes: [], section: "Keys" }]);
    const [change] = placed.changes;
    expect(doc.replace(change.from, change.to, doc.slice(0, 0)).eq(docOf(original.replace("Repeated Q&A.\n\n", "")))).toBe(true);
    expect(result(original.replace("Repeated Q&A.\n\n", ""), reply).present).toBe(true);
  });
  it("checks order and SQL operators even when all the words already occur", () => {
    expect(result(reply, [title, P, sql, C].join("\n\n")).sectionPreview).toBe(true);
    expect(result(reply, reply.replace("*", "1")).sectionPreview).toBe(true);
    expect(result(reply.replace("*", "a > b"), reply.replace("*", "a < b")).sectionPreview).toBe(true);
  });
  it("requires an unambiguous matching heading for a section preview", () => {
    expect(result(original + "\n\n" + original, reply).sectionPreview).toBeFalsy();
    expect(result(original, reply.replace("#keys", "#other")).sectionPreview).toBeFalsy();
    expect(result(original, reply.replace(title, "")).sectionPreview).toBeFalsy();
  });
});
