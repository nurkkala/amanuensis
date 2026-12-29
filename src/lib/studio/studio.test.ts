// @vitest-environment jsdom
import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { diagramKey, ExportOptionsSchema } from "../../../shared/export";
import { type FigureRecord, type FigureVersion, type SuggestedFigure, VersionSchema, withRequest } from "../../../shared/studio";
import { exportDocument } from "../../../server/export/pipeline";
import { figurePrompt } from "../../../server/prompts/authoring";
import { tidySource } from "../../../server/routes/authoring";
import { readFigures, writeFigures } from "../../../server/routes/studio";
import { crossRefIndex } from "../../editor/crossrefs";
import { open as openEditor } from "../../editor/markdown/testing";
import { drawFigure, FigureError, softenBands } from "../figures";
import { app } from "../app";
import { track } from "../authoring";
import { basisFromRange, checkBasis, docBlocks, findTables, sectionRange, tableBasis } from "./basis";
import { designChart, make, NUMBERS_DRAWN, refillChart, toIllustration, strayNumbers, usableSuggestions, lostLabels, redrawWords } from "./make";
import { fingerprint, placeRecords } from "./memory";
import { saveFigure, type StudioSession } from "./open";
import { findLabels, refusePlots, replaceColor, setFlowDirection, setLabel, setMermaidColor, svgColors } from "./source";

const editors: Editor[] = [];
const open = (md: string) => {
  const e = openEditor(md);
  editors.push(e);
  return e;
};
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const DOC = `# Title

*Odd*   spacing  stays __as typed__.

The gateway checks the token. Then it calls the service.

1. Open the file
2. Read the header
3. Close the file

| Size | Time |
|---|--:|
| 1 | 5 |
| 2 | 9 |

: Times {#tbl:times}

After the table.
`;
const v = (language: FigureVersion["language"], source: string, caption = "A caption"): FigureVersion => ({ language, source, caption, note: "" });
const markdown = (e: Editor) => (e as unknown as { getMarkdown(): string }).getMarkdown();

/** The position of a block that starts with this text. */
function block(e: Editor, text: string) {
  let at = -1;
  e.state.doc.forEach((n, pos) => {
    if (at < 0 && n.textContent.startsWith(text)) at = pos;
  });
  return { from: at, to: at + e.state.doc.nodeAt(at)!.nodeSize };
}
const replace = (e: Editor, from: string, to: string) => {
  let done = false;
  e.state.doc.descendants((n, pos) => {
    const i = !done && n.isText ? n.text!.indexOf(from) : -1;
    if (i >= 0) {
      done = true;
      e.view.dispatch(e.state.tr.insertText(to, pos + i, pos + i + from.length));
    }
  });
  expect(done).toBe(true);
};

describe("has what a figure was drawn from changed?", () => {
  const list = (e: Editor) => {
    const at = block(e, "Open the file");
    return basisFromRange(e.state.doc, at.from, at.to, true)!;
  };

  it("not when it moves, or when other text changes", () => {
    const e = open(DOC);
    const basis = list(e);
    replace(e, "After the table", "Quite different");
    e.view.dispatch(e.state.tr.insert(0, e.schema.nodes.paragraph.create(null, e.schema.text("New first paragraph"))));
    expect(checkBasis(e.state.doc, basis).state).toBe("fresh");
  });

  it("when a word in it changes, giving the text as it is now", () => {
    const e = open(DOC);
    const at = block(e, "The gateway");
    const basis = basisFromRange(e.state.doc, at.from, at.to, true)!;
    replace(e, "the token", "the token and the quota");
    const now = checkBasis(e.state.doc, basis);
    expect(now).toMatchObject({ state: "changed", now: { parts: ["The gateway checks the token and the quota. Then it calls the service."] } });
    if (now.state === "changed") expect(checkBasis(e.state.doc, now.now).state).toBe("fresh");
  });

  it("when a step is added to the list", () => {
    const e = open(DOC.replace("3. Close", "3. Check the sum\n4. Close"));
    expect(checkBasis(e.state.doc, list(open(DOC)))).toMatchObject({ state: "changed", now: { parts: ["Open the file", "Read the header", "Check the sum", "Close the file"] } });
  });

  it("follows only the words selected", () => {
    const e = open(DOC);
    const { from } = block(e, "The gateway");
    const basis = basisFromRange(e.state.doc, from + 1, from + 1 + "The gateway checks the token.".length)!;
    expect(basis).toMatchObject({ parts: ["The gateway checks the token."] });
    replace(e, "the service", "another service");
    expect(checkBasis(e.state.doc, basis).state).toBe("fresh");
    replace(e, "checks", "ignores");
    expect(checkBasis(e.state.doc, basis).state).toBe("changed");
  });

  it("when a sentence is added to a paragraph selected whole", () => {
    const e = open(DOC);
    const { from, to } = block(e, "The gateway");
    const basis = basisFromRange(e.state.doc, from + 1, to - 1)!;
    replace(e, "the service.", "the service. It keeps a log.");
    expect(checkBasis(e.state.doc, basis).state).toBe("changed");
  });

  it("when it's gone", () => {
    const e = open(DOC);
    const at = block(e, "The gateway");
    const basis = basisFromRange(e.state.doc, at.from, at.to, true)!;
    e.view.dispatch(e.state.tr.delete(at.from, at.to));
    expect(checkBasis(e.state.doc, basis).state).toBe("gone");
  });

  it("for a chart, only when a column it draws changes", () => {
    const e = open(DOC.replace("| Size | Time |\n|---|--:|\n| 1 | 5 |\n| 2 | 9 |", "| Size | Time | Note |\n|---|--:|---|\n| 1 | 5 | a |\n| 2 | 9 | b |"));
    const basis = tableBasis(findTables(e.state.doc)[0]);
    const spec = { ...JSON.parse("{}"), type: "bar", x: "Size", y: ["Time"], group: "", error: [] };
    expect(basis).toMatchObject({ label: "tbl:times" });
    replace(e, "b", "changed");
    expect(checkBasis(e.state.doc, basis, spec).state).toBe("fresh");
    expect(checkBasis(e.state.doc, basis).state).toBe("changed");
    replace(e, "9", "11");
    expect(checkBasis(e.state.doc, basis, spec)).toMatchObject({ state: "changed", now: { data: { rows: [["1", "5", "a"], ["2", "11", "changed"]] } } });
  });

  it("finds the section round a place", () => {
    const e = open("# One\n\nFirst.\n\n# Two\n\nSecond.\n");
    const at = block(e, "Second").from + 2;
    expect(sectionRange(e.state.doc, at).title).toBe("Two");
    expect(sectionRange(e.state.doc, block(e, "Two").from).title).toBe("One");
  });
});

describe("remembering figures", () => {
  const FIG = '```{.mermaid #fig:a caption="A"}\nflowchart LR\n  a --> b\n```\n';
  const record = (r: Partial<FigureRecord>): FigureRecord => ({ id: "1", label: "fig:a", hash: fingerprint("mermaid", "flowchart LR\n  a --> b"), basis: null, original: null, versions: [], at: 1, ...r });
  it("finds one again by its label, or by what it holds", () => {
    const doc = open(`Text\n\n${FIG}`).state.doc;
    const byLabel = placeRecords([{ record: record({ hash: "old" }), pos: null }], doc);
    expect(byLabel.live[0].pos).toBe(6);
    expect(byLabel.changed).toBe(true);
    expect(placeRecords([{ record: record({ label: "fig:renamed" }), pos: null }], doc).live[0]).toMatchObject({ pos: 6, record: { label: "fig:a" } });
    expect(placeRecords([{ record: record({ label: "x", hash: "x" }), pos: null }], doc).live[0].pos).toBeNull();
  });

  it("stores them in the sidecar, and only when there's something to store", () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "amanuensis-fig-")), "side");
    writeFigures(dir, []);
    expect(existsSync(dir)).toBe(false);
    const one = record({ versions: [v("mermaid", "flowchart LR")], basis: { kind: "text", parts: ["x"], whole: true } });
    writeFigures(dir, [one]);
    expect(readdirSync(dir)).toEqual(["figures.json"]);
    expect(readFigures(dir)).toEqual([one]);
    expect(() => writeFigures(dir, [{ id: 3 }])).toThrow();
    writeFileSync(path.join(dir, "figures.json"), "{broken");
    expect(readFigures(dir)).toEqual([]);
    rmSync(path.dirname(dir), { recursive: true });
  });
});

describe("putting a figure in the document", () => {
  const session = (editor: Editor, at: number, existing = false): StudioSession => {
    app.set({ docId: "d" });
    return { id: "s", docId: "d", editor, place: track(editor, at), existing, versions: [], basis: null, original: null, width: "", update: null, start: { language: null, description: "", from: "none", selection: null, auto: false } };
  };
  const CHART = "type: bar\nx: Size\ny: Time\n---\nSize,Time\n1,5\n2,9";

  it("leaves every other byte alone, and the caption with its table", () => {
    const e = open(DOC);
    const table = findTables(e.state.doc)[0];
    expect(saveFigure(session(e, table.end), v("chart", CHART, "Time by size"), "60%", [], null, null)).toBe(true);
    const out = markdown(e);
    const figure = /```\{[^\n]*\}\n[\s\S]*?\n```\n\n/.exec(out)![0];
    expect(figure).toContain(CHART);
    expect(figure).toMatch(/#fig:time-size/);
    expect(figure).toContain("60%");
    expect(out.replace(figure, "").trim()).toBe(DOC.trim());
    expect(out.indexOf(": Times {#tbl:times}")).toBeLessThan(out.indexOf(figure));
    // And what was saved opens as the same figure, numbered.
    const again = open(out);
    expect(markdown(again).trim()).toBe(out.trim());
    expect(crossRefIndex(again.state).labels.get("fig:time-size")).toMatchObject({ number: "1" });
  });

  it("changes nothing when nothing changed", () => {
    const text = '```{#fig:x .illustration  caption=\'Kept\'}\n<svg viewBox="0 0 9 9"/>\n```\n';
    const e = open(text);
    let edits = 0;
    e.on("transaction", ({ transaction }) => transaction.docChanged && edits++);
    saveFigure(session(e, 0, true), v("illustration", '<svg viewBox="0 0 9 9"/>', "Kept"), "", [], null, null);
    expect(edits).toBe(0);
    expect(markdown(e).trim()).toBe(text.trim());
  });

  it("won't overwrite something that isn't a figure any more", () => {
    const e = open("Text");
    expect(saveFigure(session(e, 0, true), v("mermaid", "x"), "", [], null, null)).toBe(false);
  });
});

describe("changing a figure's source directly", () => {
  const FLOW = 'flowchart LR\n  a["First step"] --> b{Good?}\n  b -->|no| a\n  classDef x fill:#fff';
  it("finds and changes labels", () => {
    const labels = findLabels("mermaid", FLOW);
    expect(labels.map((l) => l.text)).toEqual(["First step", "Good?", "no"]);
    expect(setLabel(FLOW, labels[1], "Good (enough)?")).toContain('b{"Good (enough)?"}');
    expect(setLabel(FLOW, labels[0], 'Say "hi"')).toContain(`a["Say 'hi'"]`);
    const seq = "sequenceDiagram\n  participant A as Browser\n  A->>B: Ask for it";
    expect(findLabels("mermaid", seq).map((l) => l.text)).toEqual(["Browser", "Ask for it"]);
    const svg = '<svg><text x="1">A &amp; B</text><text><tspan>C</tspan></text></svg>';
    expect(findLabels("illustration", svg).map((l) => l.text)).toEqual(["A & B", "C"]);
    expect(setLabel(svg, findLabels("illustration", svg)[0], "x < y")).toContain(">x &lt; y</text>");
  });
  it("changes direction and colors", () => {
    expect(setFlowDirection(FLOW, "TB")).toContain("flowchart TB");
    const green = setMermaidColor(FLOW, "green");
    expect(green.endsWith("%% colors: green")).toBe(true);
    expect(setMermaidColor(setMermaidColor(green, "red"), "")).toBe(FLOW);
    const svg = '<svg><g id="abc"/><rect fill="#ABC" stroke="url(#abc)"/><rect fill="#abc"/></svg>';
    expect(svgColors(svg)).toEqual(["#abc"]);
    expect(replaceColor(svg, "#abc", "#112233")).toBe('<svg><g id="abc"/><rect fill="#112233" stroke="url(#abc)"/><rect fill="#112233"/></svg>');
  });
});

describe("what a model sends back", () => {
  it("can't draw numbers in Mermaid", () => {
    expect(() => refusePlots("pie\n  a: 3")).toThrow(FigureError);
    expect(() => refusePlots("xychart-beta\n  bar [1,2]")).toThrow(FigureError);
    expect(() => refusePlots("flowchart LR\n a-->b")).not.toThrow();
    // The author's own may be changed.
    expect(() => refusePlots("pie\n  a: 3", "pie\n  a: 3")).not.toThrow();
    expect(strayNumbers(v("mermaid", 'flowchart LR\n a["Step 1"] --> b["Waits 45 ms"]'), ["It waits."])).toEqual(["45"]);
  });

  it("is asked again once when a chart names a missing column", async () => {
    const data = { columns: ["Size", "Time"], rows: [["1", "5"], ["2", "9"]] };
    const design = { type: "bar", x: "Size", y: ["Speed"], group: "", error: [], stacked: false, horizontal: false, xScale: "linear", yScale: "linear", values: false, highlight: "", colors: [], xTitle: "", yTitle: "", caption: "Time by size", note: "" } as const;
    const ask = vi.fn().mockResolvedValueOnce(design).mockResolvedValueOnce({ ...design, y: ["Time"] });
    const made = await designChart({ language: "chart", description: "", basis: { kind: "table", label: "", data }, nearby: "" }, undefined, ask);
    expect(ask.mock.calls[1][0].failed.error).toContain("Speed");
    expect(made.version.source).toContain("---\nSize,Time\n1,5\n2,9");
  });

  it("is sent what the author asked for before", async () => {
    const data = { columns: ["Size", "Time"], rows: [["1", "5"], ["2", "9"]] };
    const design = { type: "bar", x: "Size", y: ["Time"], group: "", error: [], stacked: false, horizontal: false, xScale: "linear", yScale: "linear", values: false, highlight: "", colors: [], xTitle: "", yTitle: "", caption: "Time by size", note: "" } as const;
    const ask = vi.fn().mockResolvedValue(design);
    await designChart({ language: "chart", description: "wider", basis: { kind: "table", label: "", data }, nearby: "", earlier: ["No titles"] }, undefined, ask);
    expect(ask.mock.calls[0][0].earlier).toEqual(["No titles"]);
    const asked = { language: "mermaid" as const, selection: "", nearby: "", description: "Add a step", earlier: ["One-word labels", "Top to bottom"] };
    const change = figurePrompt({ ...asked, existing: { source: "flowchart LR\n a --> b", caption: "" } });
    expect(change).toMatch(/already has these changes[\s\S]*- One-word labels\n- Top to bottom[\s\S]*wants now: Add a step/);
    expect(figurePrompt({ ...asked, approach: "sideways" })).toMatch(/Keep to all of it[\s\S]*as far as those requests allow: sideways/);
    expect(figurePrompt({ ...asked, earlier: [] })).not.toContain("oldest first");
  });
  it("keeps the first request and the latest", () => {
    let asked: string[] = [];
    for (let i = 1; i <= 15; i++) asked = withRequest(asked, `Request  ${i}`);
    expect(asked).toHaveLength(12);
    expect(asked.slice(0, 2)).toEqual(["Request 1", "Request 5"]);
    expect(withRequest(asked, " ")).toEqual(asked);
    expect(VersionSchema.safeParse({ ...v("mermaid", "flowchart LR\n a --> b"), asked }).success).toBe(true);
  });

  it("brings a chart up to date without a model", () => {
    const source = "type: bar\nx: Size\ny: Time\n---\nSize,Time\n1,5\n2,9";
    expect(refillChart(source, { columns: ["Size", "Time (s)"], rows: [["1", "6"]] })).toBe("type: bar\nx: Size\ny: Time (s)\n---\nSize,Time (s)\n1,6");
    expect(() => refillChart(source, { columns: ["Size"], rows: [["1"]] })).toThrow(/Time/);
  });

  it("can't redraw a chart that was converted to SVG", async () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    const drawing = await toIllustration(v("chart", "type: bar\nx: Size\ny: Time\n---\nSize,Time\n1,5\n2,9"));
    await expect(make({ language: "illustration", description: "larger labels", basis: null, nearby: "", existing: drawing })).rejects.toThrow(NUMBERS_DRAWN);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it("suggests only what can be drawn", () => {
    const { blocks, places } = docBlocks(open(DOC).state.doc);
    const n = (kind: string) => blocks.find((b) => b.kind === kind)!.n;
    expect(places.get(n("number-table"))).toBeTruthy();
    const f = (block: number, kind: SuggestedFigure["kind"]): SuggestedFigure => ({ block, kind, shows: "Something", reason: "" });
    expect(usableSuggestions([f(n("number-table"), "chart"), f(n("text"), "chart"), f(99, "diagram"), f(n("text"), "diagram"), f(n("text"), "diagram")], blocks)).toEqual([f(n("number-table"), "chart"), f(n("text"), "diagram")]);
  });

  it("is cleaned of anything that runs or loads", async () => {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" onload="alert(1)"><script>alert(1)</script><image href="https://example.com/a.png"/><a href="javascript:alert(1)"><text>Hi</text></a><rect width="9" height="9" fill="url(https://example.com/x)"/></svg>';
    const { svg } = await drawFigure("illustration", bad, "light");
    expect(svg).not.toMatch(/script|onload|example\.com|javascript/i);
    expect(svg).toContain("Hi");
    await expect(drawFigure("illustration", "<svg><rect></svg>", "light")).rejects.toThrow(FigureError);
    await expect(drawFigure("illustration", "not a drawing", "light")).rejects.toThrow(FigureError);
    expect(tidySource("Here it is:\n```svg\n<svg><g/></svg>\n```", "illustration")).toBe("<svg>\n<g/>\n</svg>");
  });
});

it("keeps text readable on a highlighted band in the dark theme", () => {
  const seq = (color: string) => `sequenceDiagram\n  rect ${color}\n  A->>B: x\n  end`;
  expect(softenBands(seq("rgb(255, 225, 214)"))).toBe(seq("rgba(255, 225, 214, 0.2)"));
  expect(softenBands(seq("#ffe1d6"))).toBe(seq("rgba(255, 225, 214, 0.2)"));
  expect(softenBands(seq("rgba(1, 2, 3, 0.1)"))).toBe(seq("rgba(1, 2, 3, 0.1)"));
});

describe("exporting", () => {
  it("puts each kind in as a numbered picture, never as source", async () => {
    const chart = "type: bar\nx: Size\ny: Time\n---\nSize,Time\n1,5\n2,9";
    const drawing = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle r="3"/></svg>';
    const md = `\`\`\`{.chart #fig:c caption="A chart"}\n${chart}\n\`\`\`\n\n\`\`\`{.illustration #fig:i caption="A drawing"}\n${drawing}\n\`\`\`\n\nSee @fig:c and @fig:i.\n`;
    const diagrams: Record<string, string> = {};
    for (const [language, source] of [["chart", chart], ["illustration", drawing]]) diagrams[await diagramKey(source, language)] = (await drawFigure(language, source, "light")).svg;
    const docsDir = mkdtempSync(path.join(os.tmpdir(), "amanuensis-studio-"));
    const made = await exportDocument({ docId: "doc", docsDir, markdown: md, options: ExportOptionsSchema.parse({ format: "html" }), diagrams });
    rmSync(docsDir, { recursive: true });
    const page = new DOMParser().parseFromString(made.data.toString(), "text/html");
    expect(page.querySelectorAll("figure img, figure svg")).toHaveLength(2);
    expect(page.body.textContent).toMatch(/See Figure\s1 and Figure\s2/);
    expect(page.body.textContent).not.toContain("type: bar");
  });
});


describe("redrawing a figure from chat", () => {
  const before = "graph LR\n  X[Start] --> Y[Middle]\n  Y --> Z[End]";
  it("names the labels to keep", () => {
    expect(redrawWords({ language: "mermaid", source: before, caption: "", note: "" })).toContain("“Start”, “Middle”, “End”");
  });
  it("notices a figure of something else, and allows some rewording", () => {
    expect(lostLabels("mermaid", before, 'flowchart LR\n a["Start"] --> b["Halfway"] --> c["End"]')).toEqual([]);
    expect(lostLabels("mermaid", before, 'flowchart LR\n a["Loose one"] --> b["Choose"]')).toEqual(["Start", "Middle", "End"]);
    expect(lostLabels("mermaid", "graph LR\n A --> B", "graph LR\n C --> D")).toEqual([]);
  });
});
