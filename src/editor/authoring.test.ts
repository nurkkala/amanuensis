// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Editor } from "@tiptap/core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { diagramKey, ExportOptionsSchema } from "../../shared/export";
import { exportDocument } from "../../server/export/pipeline";
import { findPandoc } from "../../server/export/tools";
import { numberCitations } from "./citation";
import { addTableCaption, crossRefIndex, insertReference, setLabel, setNumberSections, suggestLabel } from "./crossrefs";
import { captionCode, captionImage } from "./figure";
import { find, open as openEditor } from "./markdown/testing";
import { buildModel } from "../lib/checks/model";
import { references } from "../lib/checks/rules";
import { targetName } from "../lib/crossref";

const editors: Editor[] = [];
const open = (md: string) => {
  const e = openEditor(md);
  editors.push(e);
  return e;
};
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const targets = (e: Editor) => crossRefIndex(e.state).targets;
const at = (e: Editor, id: string) => crossRefIndex(e.state).labels.get(id)!;
const relabel = (e: Editor, id: string, to: string) => {
  const { tr } = e.state;
  setLabel(tr, crossRefIndex(e.state), at(e, id).pos, to);
  e.view.dispatch(tr);
};
/** Without the empty paragraph the editor keeps at the end. */
const types = (e: Editor) => e.state.doc.children.filter((n) => n.type.name !== "paragraph" || n.content.size).map((n) => n.type.name);

// ------------------------------------------------------------------ against the export

const docsDir = mkdtempSync(path.join(os.tmpdir(), "amanuensis-xref-"));
afterAll(() => rmSync(docsDir, { recursive: true, force: true }));
const tidy = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

async function exported(markdown: string, numbered: boolean) {
  const made = await exportDocument({ docId: "doc", docsDir, markdown: `---\ntitle: T\n---\n\n${markdown}`, options: ExportOptionsSchema.parse({ format: "html", numbered }), diagrams: { [await diagramKey("flowchart LR\n A-->B")]: '<svg viewBox="0 0 9 9"><path d="M0 0"/></svg>' } });
  const page = new DOMParser().parseFromString(made.data.toString(), "text/html");
  return {
    labels: [...page.querySelectorAll(".caption-label")].map((e) => e.textContent!.replace(/:$/, "")),
    equations: [...page.querySelectorAll(".equation-number")].map((e) => e.textContent!),
    refs: [...page.querySelectorAll("p")].map((p) => tidy(p.textContent!)).filter((t) => t.startsWith("REF")),
    missing: made.warnings.filter((w) => /There's no/.test(w.message)).length,
  };
}

function edited(markdown: string, numbered: boolean) {
  const e = open(markdown);
  setNumberSections(e, numbered);
  numberCitations(e.view.dom, [], crossRefIndex(e.state));
  const all = targets(e).filter((t) => t.number !== null);
  // Exports list captions in reading order; the index lists each kind that way.
  const refs: string[] = [];
  e.view.dom.querySelectorAll("p").forEach((p) => {
    if (p.textContent!.startsWith("REF")) refs.push(tidy(p.textContent!));
  });
  return {
    labels: all.filter((t) => t.kind !== "eq" && t.kind !== "sec").map(targetName),
    equations: all.filter((t) => t.kind === "eq").map((t) => `(${t.number})`),
    refs,
    missing: new Set([...e.view.dom.querySelectorAll<HTMLElement>(".cite-missing")].map((c) => c.dataset.key)).size,
  };
}

const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";
const CASES: Record<string, string> = {
  figures: "![One](a.png){#fig:a width=40%}\n\n![](b.png)\n\n![](c.png){#fig:c}\n\n![Two *words*](d.png){#fig:d}\n\nREF [@fig:a], [@fig:c] and @fig:d; [-@fig:d]; [@fig:a; @fig:c; @fig:d]; [see @fig:a, left].",
  "a missing label": "![One](a.png){#fig:a}\n\nREF [@fig:nope] and [@tbl:nope] but [@fig:a; @fig:gone].",
  "other ids": "![One](a.png){#one}\n\n![Two](b.png){#fig:two .wide}\n\nREF [@fig:two]",
  tables: `${TABLE}\n\n: After {#tbl:a}\n\n${TABLE}\n\nTable: Before the next {#tbl:b}\n\n${TABLE}\n\n${TABLE}\n\n: {#tbl:c}\n\nREF [@tbl:a; @tbl:b] and [@tbl:c]`,
  "captions in front": `# H\n\n: Front {#tbl:f}\n\n${TABLE}\n\n: Next {#tbl:n}\n\n${TABLE}\n\nREF [@tbl:f; @tbl:n]`,
  "a caption with no blank line": `${TABLE}\n: Tight {#tbl:t}\n\nREF [@tbl:t]`,
  "grid tables": "+---+---+\n| a | b |\n+===+===+\n| 1 | 2 |\n+---+---+\n\n: Grid {#tbl:g}\n\nREF [@tbl:g]",
  "tables and figures in HTML": '<table><caption>Web</caption><tr><td>1</td></tr></table>\n\n![After](a.png){#fig:a}\n\nREF [@fig:a]',
  equations: "$$ a $$ {#eq:a}\n\n$$ b $$\n\n$$\nc\n$$ {#eq:c}\n\nREF [@eq:a; @eq:c] then [@eq:c] and [-@eq:c].",
  "equations in a line": "Take $$ a $$ {#eq:in} here.\n\n$$ b $$ {#eq:b}\n\nREF [@eq:in] and [@eq:b]",
  "lists, quotes and notes": "1. Step\n\n   ![In a list](a.png){#fig:l}\n\n2. Next[^n]\n\n> ![Quoted](b.png){#fig:q}\n\n![Last](c.png){#fig:z}\n\n[^n]: Note.\n\n    ![In a note](d.png){#fig:n}\n\nREF [@fig:l], [@fig:n], [@fig:q], [@fig:z]",
  "pictures in lines and cells": "| a |\n|---|\n| ![cell](a.png) |\n\nText ![inline](b.png) here.\n\n![Real](c.png){#fig:r}\n\nREF [@fig:r]",
  diagrams: '```{.mermaid #fig:m caption="How it flows"}\nflowchart LR\n A-->B\n```\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n```{.mermaid #fig:undrawn caption="Broken"}\nnonsense\n```\n\n![After](a.png){#fig:a}\n\nREF [@fig:m; @fig:undrawn; @fig:a]',
  listings: '```{.python #lst:p caption="Mean of `x`"}\nx = 1\n```\n\n```python\ny\n```\n\n```{#lst:bare .c}\nz\n```\n\nREF [@lst:p] and [@lst:bare]'.replace(/`x`/, "x"),
  sections: "## Methods {#sec:m}\n\n### Set *up* & run\n\n## Results\n\n## Results\n\n## Aside {.unnumbered #sec:aside}\n\n## More {#more}\n\nREF [@sec:m], [@sec:set-up-run], [@sec:results-1], [@sec:aside], [@sec:more], [@sec:m; @sec:results].",
  "skipped levels": "# One\n\n### Deep {#sec:d}\n\n# Two {#sec:t}\n\nREF [@sec:d] and [@sec:t]",
  mixed: `# Intro\n\n![F](a.png){#fig:a}\n\n${TABLE}\n\n: T {#tbl:a}\n\nREF [@fig:a; @tbl:a], [@fig:a, top; @fig:a, bottom]`,
};

describe.skipIf(!(await findPandoc()))("numbers and wording agree with exports", () => {
  for (const [name, markdown] of Object.entries(CASES))
    for (const numbered of [false, true])
      it(`${name}${numbered ? ", sections numbered" : ""}`, async () => {
        const [there, here] = [await exported(markdown, numbered), edited(markdown, numbered)];
        const byKind = (l: string[]) => [...l].sort();
        expect({ ...here, labels: byKind(here.labels) }).toEqual({ ...there, labels: byKind(there.labels) });
        expect(here.refs.length).toBeGreaterThan(0);
      });
});

// ------------------------------------------------------------------ saving

describe("round trips", () => {
  it("keeps every construct byte for byte", () => {
    for (const md of Object.values(CASES)) expect(open(`${md}\n`).getMarkdown()).toBe(`${md}\n`);
  });
  it("reads captions as captions only beside a table", () => {
    expect(types(open(`${TABLE}\n\n: Cap {#tbl:x}`))).toEqual(["table", "tableCaption"]);
    expect(types(open("# H\n\n: Not a caption"))).toEqual(["heading", "paragraph"]);
    expect(types(open("# H\n\nTable: of contents"))).toEqual(["heading", "paragraph"]);
  });
  it("writes an edited caption, its prefix and its label", () => {
    const e = open(`${TABLE}\n\nTable: Old *words* {#tbl:x .wide}\n\nEnd\n`);
    const { from, to } = find(e, "Old");
    e.view.dispatch(e.state.tr.insertText("New", from, to));
    expect(e.getMarkdown()).toBe(`${TABLE}\n\nTable: New *words* {#tbl:x .wide}\n\nEnd\n`);
  });
  it("adds a caption after a table, and writes nothing for an empty one", () => {
    const e = open(`${TABLE}\n\nEnd\n`);
    addTableCaption(e, e.state.doc.firstChild!.nodeSize);
    expect(e.getMarkdown()).toBe(`${TABLE}\n\nEnd\n`);
    e.commands.insertContent("Results");
    expect(e.getMarkdown()).toBe(`${TABLE}\n\n: Results\n\nEnd\n`);
  });
  it("turns a caption that lost its table into a paragraph", () => {
    const e = open(`Before\n\n${TABLE}\n\n: Cap {#tbl:x}\n`);
    const table = targets(e)[0].pos - e.state.doc.child(1).nodeSize;
    e.view.dispatch(e.state.tr.delete(table, targets(e)[0].pos));
    expect(e.getMarkdown()).toBe("Before\n\nCap\n");
  });
  it("never lets a caption in front become a definition list", () => {
    const e = open(`# H\n\n: Cap {#tbl:x}\n\n${TABLE}\n`);
    e.view.dispatch(e.state.tr.insert(e.state.doc.firstChild!.nodeSize, e.schema.nodes.paragraph.create(null, e.schema.text("As shown"))));
    const md = e.getMarkdown();
    expect(md).toBe(`# H\n\nAs shown\n\nTable: Cap {#tbl:x}\n\n${TABLE}\n`);
    expect(types(open(md))).toEqual(["heading", "paragraph", "tableCaption", "table"]);
  });
  it("gives a new caption a label, and keeps other attributes", () => {
    const e = open("![](a.png){width=40%}\n");
    e.view.dispatch(e.state.tr.setNodeMarkup(0, undefined, captionImage(e, e.state.doc.firstChild!, "The delay] against length")));
    expect(e.getMarkdown()).toBe("![The delay\\] against length](a.png){#fig:delay-against-length width=40%}\n");
    expect(open(e.getMarkdown()).state.doc.firstChild!.type.name).toBe("image");
  });
  it("captions a diagram without disturbing its source", () => {
    const e = open("```mermaid\nflowchart LR\n A-->B\n```\n");
    e.view.dispatch(e.state.tr.setNodeMarkup(0, undefined, captionCode(e, e.state.doc.firstChild!, 'A "quoted" `flow` {x}')!));
    const md = e.getMarkdown();
    expect(md).toBe('```{#fig:quoted-flow-x .mermaid caption="A \\"quoted\\" \'flow\' {x}"}\nflowchart LR\n A-->B\n```\n');
    expect(targets(open(md))[0]).toMatchObject({ kind: "fig", number: "1", title: "A \"quoted\" 'flow' {x}" });
  });
  it("leaves an opening line it can't rewrite alone", () => {
    const e = open('```python title="x y" {1,3}\nx\n```\n');
    expect(captionCode(e, e.state.doc.firstChild!, "Cap")).toBeNull();
  });
});

// ------------------------------------------------------------------ labels

describe("labels", () => {
  it("renames references with the label, and only those", () => {
    const e = open("![A](a.png){#fig:a}\n\n![See [@fig:a]](b.png){#fig:a-b}\n\nIn [@fig:a], [see @fig:a, left; @fig:a-b], @fig:a. And [here](#fig:a), [@fig:a-b].\n\n<p>[@fig:a]</p>\n");
    relabel(e, "fig:a", "fig:new");
    expect(e.getMarkdown()).toBe("![A](a.png){#fig:new}\n\n![See [@fig:new]](b.png){#fig:a-b}\n\nIn [@fig:new], [see @fig:new, left; @fig:a-b], @fig:new. And [here](#fig:new), [@fig:a-b].\n\n<p>[@fig:new]</p>\n");
    e.commands.undo();
    expect(e.getMarkdown()).toContain("![A](a.png){#fig:a}\n");
    expect(e.getMarkdown()).toContain("@fig:a.");
  });
  it("labels something when it's first referred to", () => {
    const e = open(`## My methods\n\n![The *delay* curve](a.png){width=50%}\n\n${TABLE}\n\n$$ x $$\n\nSee\n`);
    for (const kind of ["fig", "tbl", "eq", "sec"] as const) {
      const end = find(e, "See").from;
      const t = targets(e).find((x) => x.kind === kind)!;
      expect(insertReference(e, t, e.state.doc.resolve(end).end())).toBe(true);
    }
    expect(e.getMarkdown()).toBe(
      `## My methods {#sec:my-methods}\n\n![The *delay* curve](a.png){#fig:delay-curve width=50%}\n\n${TABLE}\n\n: {#tbl:b}\n\n$$\nx\n$$ {#eq:my-methods}\n\nSee [@fig:delay-curve] [@tbl:b] [@eq:my-methods] [@sec:my-methods]\n`,
    );
  });
  it("uses a heading's own id", () => {
    const e = open("# Intro {#start}\n\nSee\n");
    insertReference(e, targets(e)[0], find(e, "See").to);
    expect(e.getMarkdown()).toBe("# Intro {#start}\n\nSee [@sec:start]\n");
  });
  it("won't put a reference in code", () => {
    const e = open("![A](a.png)\n\n```\ncode\n```\n");
    expect(insertReference(e, targets(e)[0], find(e, "code").to)).toBe(false);
  });
  it("flags a label used twice, and gives references to the first", () => {
    const e = open("![A](a.png){#fig:x}\n\n![B](b.png){#fig:x}\n\n[@fig:x]\n");
    expect(targets(e).map((t) => !!t.duplicate)).toEqual([false, true]);
    const { tr } = e.state;
    setLabel(tr, crossRefIndex(e.state), targets(e)[1].pos, "fig:y");
    e.view.dispatch(tr);
    expect(e.getMarkdown()).toBe("![A](a.png){#fig:x}\n\n![B](b.png){#fig:y}\n\n[@fig:x]\n");
  });
  it("renumbers when figures change places", () => {
    const e = open("![A](a.png){#fig:a}\n\n![B](b.png){#fig:b}\n\n[@fig:b]\n");
    const text = () => (numberCitations(e.view.dom, [], crossRefIndex(e.state)), e.view.dom.querySelector(".cite")!.textContent);
    expect(text()).toBe("Figure\u00a02");
    const a = e.state.doc.firstChild!;
    e.view.dispatch(e.state.tr.delete(0, 1).insert(1, a));
    expect(text()).toBe("Figure\u00a01");
    expect(e.view.dom.querySelector(".cap-number")!.textContent).toBe("Figure\u00a01:");
  });
  it("suggests labels that are free", () => {
    const e = open("![Same](a.png){#fig:same}\n\n![Same](b.png)\n");
    expect(suggestLabel(crossRefIndex(e.state), targets(e)[1])).toBe("fig:same-2");
  });
});

it("doesn't count what can be referred to as missing in Checks", () => {
  const e = open('# My results\n\n![A](a.png){#fig:图}\n\n```{.mermaid #fig:m caption="M"}\nflowchart LR\n```\n\n| a |\n|---|\n| 1 |\n\n: T {#tbl:t}\n\nSee [@fig:图; @fig:m], [@tbl:t], [@sec:my-results], Figure 2 and [@fig:gone].\n');
  expect(references(buildModel(e.state.doc)).map((f) => f.title)).toEqual(["Nothing is labelled “fig:gone”"]);
});
