// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { open } from "../editor/markdown/testing";
import { chatFigures, chatParts, proseOf, replaceFigure } from "./chatParts";

const DIAGRAM = '```mermaid\ngraph TD\n  subgraph "One"\n    A --> B\n  end\n\n    subgraph "Two"\n    C --> D\n    end\n```\n';
const inserts = (md: string, streaming = false) => chatParts(md, streaming).filter((p) => p.kind === "insert").map((p) => p.text);

describe("chatParts", () => {
  it("splits talk, passages and outline changes", () => {
    expect(chatParts('Hi\n```insert\nA\n```\nthen\n```outline\n[{"op":"x"}]\n```\nBye')).toEqual([
      { kind: "text", text: "Hi\n" },
      { kind: "insert", text: "A\n" },
      { kind: "text", text: "then\n" },
      { kind: "outline", text: '[{"op":"x"}]\n' },
      { kind: "text", text: "Bye" },
    ]);
  });

  it("keeps a diagram inside the passage, with fences of the same length", () => {
    expect(chatParts(`Here:\n\`\`\`insert\n### T\n\nText.\n\n${DIAGRAM}\nAfter.\n\`\`\`\nDone.`)).toEqual([
      { kind: "text", text: "Here:\n" },
      { kind: "insert", text: `### T\n\nText.\n\n${DIAGRAM}\nAfter.\n` },
      { kind: "text", text: "Done." },
    ]);
  });

  it("keeps code blocks inside a passage with a longer fence", () => {
    const body = `A\n\n${DIAGRAM}\n\`\`\`\nplain\n\`\`\`\n\nB\n`;
    expect(chatParts(`\`\`\`\`insert\n${body}\`\`\`\`\nDone.`)).toEqual([
      { kind: "insert", text: body },
      { kind: "text", text: "Done." },
    ]);
  });

  it("copes with a longer fence closed by a shorter one", () => {
    expect(chatParts("````insert\nA\n```\nDone.")).toEqual([
      { kind: "insert", text: "A\n" },
      { kind: "text", text: "Done." },
    ]);
  });

  it("leaves the talk out when one fence closes both the diagram and the passage", () => {
    const md = `\`\`\`insert\nText.\n\n${DIAGRAM}\nWant another?`;
    expect(inserts(md)).toEqual([`Text.\n\n${DIAGRAM}`]);
    expect(chatParts(md).at(-1)).toEqual({ kind: "text", text: "\nWant another?" });
  });

  it("shows an unfinished passage while it streams", () => {
    expect(inserts("```insert\nText.\n\n```mermaid\ngraph TD\n  A", true)).toEqual(["Text.\n\n```mermaid\ngraph TD\n  A"]);
    expect(inserts(`\`\`\`insert\n${DIAGRAM}\nMore`, true)).toEqual([`${DIAGRAM}\nMore`]);
  });

  it("accepts a closing fence at the end of a line", () => {
    expect(chatParts("```insert\nUse `x`.```\nDone.")).toEqual([
      { kind: "insert", text: "Use `x`." },
      { kind: "text", text: "Done." },
    ]);
  });

  it("leaves ordinary code blocks alone", () => {
    expect(chatParts(DIAGRAM)).toEqual([{ kind: "text", text: DIAGRAM }]);
  });

  it("puts the diagram in the document along with the text", () => {
    const editor = open("Before.\n");
    const [text] = inserts(`\`\`\`insert\n### T\n\nText.\n\n${DIAGRAM}\`\`\`\n`);
    editor.commands.insertContentAt(editor.state.doc.firstChild!.nodeSize, text.trim(), { contentType: "markdown" });
    const block = editor.state.doc.children.find((n) => n.type.name === "codeBlock");
    expect(block?.attrs.language).toBe("mermaid");
    expect(block?.textContent).toContain('subgraph "Two"');
    expect(editor.getMarkdown()).toContain(DIAGRAM.trim());
    editor.destroy();
  });
});

describe("figures in a reply", () => {
  it("finds diagrams, and not charts or code", () => {
    const md = `A\n\n${DIAGRAM}\n\`\`\`js\nx\n\`\`\`\n\n\`\`\`chart\ntype: bar\n\`\`\`\n\n\`\`\`{.mermaid caption="Two"}\ngraph LR\n\`\`\`\n`;
    expect(chatFigures(md).map(({ language, caption }) => ({ language, caption }))).toEqual([
      { language: "mermaid", caption: "" },
      { language: "mermaid", caption: "Two" },
    ]);
    expect(chatFigures("````markdown\n```mermaid\ngraph LR\n```\n````")).toEqual([]);
  });

  it("gives the prose without any diagrams", () => {
    expect(proseOf(`One.\n\n${DIAGRAM}\nTwo.\n\n${DIAGRAM}`)).toBe("One.\n\nTwo.");
  });

  it("puts a redrawn diagram back in its passage", () => {
    const reply = `Here:\n\`\`\`insert\nText.\n\n${DIAGRAM}\`\`\`\nDone.`;
    const [figure] = chatFigures(inserts(reply)[0]);
    const now = replaceFigure(reply, figure.raw, { language: "mermaid", source: 'graph LR\n  A["$& cost"] --> B\n', caption: "New" }, "60%")!;
    expect(inserts(now)).toEqual(['Text.\n\n```{.mermaid caption=New width=60%}\ngraph LR\n  A["$& cost"] --> B\n```\n']);
    expect(chatParts(now).at(-1)).toEqual({ kind: "text", text: "Done." });
    expect(replaceFigure("Something else", figure.raw, figure)).toBeNull();
  });
});
