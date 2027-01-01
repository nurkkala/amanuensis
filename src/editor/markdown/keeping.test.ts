// @vitest-environment jsdom
// Edits every block of a document in turn and checks that nothing else in the file changes.
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { find, open as openEditor } from "./testing";

/** One of every kind of block, each as it is written and with what follows it. */
const BLOCKS: [source: string, after: string][] = [
  ["# Title with $|a|$ and [@key] {#sec:one .c}", "\n"],
  ["A __paragraph__ with *emphasis*, `a|b`, $\\|x\\|$, [see @key, p. 4; @other], a [link](http://a.b/c_d \"T\"),\na [span *x*]{.smallcaps}, H~2~O, x^2^, a note[^1], <kbd>K</kbd>, &nbsp;, $5 and snake_case  \nafter a break.", "\n\n\n"],
  ["Setext heading\n==============", "\n\n"],
  ["<!-- intent: show everything -->", "\n\n"],
  ["*   one $x_1$\n    wrapped\n*   two [@key]\n     odd indent\n\n    -  deep `code`\n*   three", "\n\n"],
  ["3) first\n4) second\n\n   ```py\n   x = \"|\"\n   ```\n\n   more\n5) third", "\n\n"],
  ["- [ ] task @key\n- [x] done [link][ref]", "\n\n"],
  ["> quoted $y$\n> wrapped\n>\n> - item\n>\n> > deeper", "\n\n"],
  ["::: {.note #n}", "\n"],
  ["- in a div\n- last in a div", "\n"],
  [":::", "\n\n"],
  ["::: outer", "\n"],
  ["::: inner", "\n"],
  ["> quoted in a div", "\n"],
  [":::", "\n"],
  ["Between.", "\n"],
  [":::", "\n\n"],
  ["::: tip", "\n"],
  ["| a | b |\n|---|---|\n| 1 | $|z|$ |", "\n"],
  [":::", "\n\n"],
  ["|norm|value|\n|:--|--:|\n|size|$|x|$|\n|code|`a|b`|\n|bar|p \\| q|\n|cite|[@key, p. 2]|\n|link|[t](http://a.b)|", "\n\n"],
  [": A caption with $|c|$ {#tbl:t}", "\n\n"],
  ["``` {.python #lst:x}\na = 1  # | [@no] $no$\n\n```", "\n\n"],
  ["~~~\nplain\n~~~", "\n\n"],
  ["    indented code\n    more", "\n\n"],
  ["$$\n|x| = \\sqrt{x^2}\n$$ {#eq:x}", "\n\n"],
  ["![A figure [@key]](a.png){#fig:a width=50%}", "\n\n"],
  ["Term\n: Definition *x*", "\n\n"],
  ["| line\n|   block", "\n\n"],
  ["+---+\n| g |\n+---+", "\n\n"],
  ["\\begin{align}\nx &= 1\n\\end{align}", "\n\n"],
  ["<div class=\"x\">", "\n\n"],
  ["In HTML.", "\n\n"],
  ["</div>", "\n\n"],
  ["* * *", "\n\n"],
  ["[^1]: A note with $|n|$\n\n    and more.", "\n\n"],
  ["[ref]: http://r.ef/x", "\n\n"],
  ["The end.", "\n"],
];
const MD = BLOCKS.map(([source, after]) => source + after).join("");

const editors: ReturnType<typeof openEditor>[] = [];
const open = (md = MD) => {
  const e = openEditor(md);
  editors.push(e);
  return e;
};
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

let pandocWorks = true;
try {
  execFileSync("pandoc", ["--version"]);
} catch {
  pandocWorks = false;
}
const pandoc = (md: string) =>
  JSON.stringify(JSON.parse(execFileSync("pandoc", ["-f", "markdown", "-t", "json"], { input: md, stdio: ["pipe", "pipe", "ignore"] }).toString()).blocks).replace(/"t":"SoftBreak"/g, '"t":"Space"');

interface Edit {
  block: number;
  label: string;
  at: number;
  /** An attribute to lengthen, rather than typing in the text. */
  attr?: string;
}

/** What is typed: a digit would end a formula, and either would lengthen a citation's key. */
const TYPED = "7Q";
/** As it may be written: a digit straight after a formula is an entity. */
const WRITTEN = /(?:7|&#55;)Q/;

/** The formulas, citations, links, notes, pictures, code and raw source of a document, in order. */
function kept(e: ReturnType<typeof openEditor>): string[] {
  const out: string[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === "rawBlock" || n.type.name === "codeBlock") out.push(`${n.type.name} ${n.textContent}`);
    // `@{key}` is `@key`, kept apart from a word after it.
    else if (n.isAtom && !n.isText) out.push(`${n.type.name} ${JSON.stringify(n.attrs).replace(/@\{([^{}]+)\}/, "@$1")}`);
    for (const m of n.marks) if (m.type.name === "link") out.push(`link ${m.attrs.href}`);
    if (n.marks.some((m) => m.type.name === "code")) out.push(`code ${n.text}`);
  });
  // One link can be several pieces of text.
  return out.filter((x, i) => !x.startsWith("link ") || x !== out[i - 1]);
}

/** Every place worth typing at: each text's start, middle and end, after each atom in it, and the source of each atom. */
function edits(): Edit[] {
  const out: Edit[] = [];
  const e = openEditor(MD);
  e.state.doc.forEach((top, offset, block) => {
    const add = (pos: number, what: string, attr?: string) => {
      out.push({ block, at: pos, attr, label: `${block} ${top.type.name}, ${what}` });
    };
    const visit = (node: typeof top, pos: number) => {
      for (const attr of ["latex", "text", "alt"]) if (typeof node.attrs[attr] === "string") add(pos, `${node.type.name} at ${pos}`, attr);
      if (node.isInline && node.isAtom && !node.isText) add(pos + 1, `after ${node.type.name} ${JSON.stringify(Object.values(node.attrs))}`);
      if (node.isText) add(pos + Math.ceil(node.nodeSize / 2), `in “${node.text!.slice(0, 20)}”`);
      if (node.isTextblock) {
        add(pos + 1, `start of “${node.textContent.slice(0, 20)}”`);
        add(pos + node.nodeSize - 1, `end of “${node.textContent.slice(-20)}”`);
      }
    };
    visit(top, offset);
    top.descendants((n, p) => void visit(n, offset + 1 + p));
  });
  e.destroy();
  // A new link target rightly changes the links that used the old one.
  return out.filter((x) => !BLOCKS[x.block][0].startsWith("[ref]:"));
}

describe("editing any block", () => {
  it("starts from a document read as intended, and saved unchanged", () => {
    const e = open();
    expect(e.state.doc.childCount).toBe(BLOCKS.length);
    expect(e.getMarkdown()).toBe(MD);
  });

  /** Make the edit; gives the editor, the new file, and the edited block's part of it, having checked the rest. */
  const make = ({ block, at, attr }: Edit) => {
    const e = open();
    const { tr } = e.state;
    if (attr) tr.setNodeAttribute(at, attr, `${e.state.doc.nodeAt(at)!.attrs[attr]}${TYPED}`);
    else tr.insertText(TYPED, at);
    e.view.dispatch(tr);
    const now = e.getMarkdown();
    const before = BLOCKS.slice(0, block).flat().join("");
    const after = BLOCKS[block][1] + BLOCKS.slice(block + 1).flat().join("");
    expect(now.slice(0, before.length)).toBe(before);
    expect(now.slice(-after.length)).toBe(after);
    const edited = now.slice(before.length, -after.length);
    expect(edited.split(WRITTEN)).toHaveLength(2);
    return { e, now, edited, without: before + edited.replace(WRITTEN, "") + after };
  };

  const readAgain = ({ now, e, edited }: ReturnType<typeof make>) => expect(kept(open(now)), edited).toEqual(kept(e));

  for (const edit of edits())
    it(`keeps the rest: ${edit.label}`, () => {
      const made = make(edit);
      // The block may be laid out a little differently, but must say the same.
      if (made.without !== MD && pandocWorks) expect(pandoc(made.without), made.edited).toBe(pandoc(MD));
      // Source typed into a raw block may well turn it into something else.
      if (edit.attr || !/^\d+ rawBlock/.test(edit.label)) readAgain(made);
    });

  it.each([
    ["$x$", "7 and 8", "$x$&#55; and 8"],
    ["$x$", "a7", "$x$a7"],
    ["@key", "7", "@{key}7"],
    ["@key", "s", "@{key}s"],
    ["-@key", "-based", "-@{key}-based"],
    ["@fig:one", ".b", "@{fig:one}.b"],
    ["@key", ". Then", "@key. Then"],
    ["[@key]", "7", "[@key]7"],
  ])("keeps %s apart from “%s” typed after it, and no more than needed", (source, typed, saved) => {
    const e = open(`See ${source}\n`);
    e.view.dispatch(e.state.tr.insertText(typed, e.state.doc.content.size - 1));
    const now = e.getMarkdown();
    expect(now).toBe(`See ${saved}\n`);
    const again = open(now);
    expect(again.state.doc.textContent).toBe(e.state.doc.textContent);
    expect(kept(again)).toEqual(kept(e));
    // Another edit doesn't pile up more of the same.
    again.view.dispatch(again.state.tr.insertText("!", again.state.doc.content.size - 1));
    expect(again.getMarkdown()).toBe(`See ${saved}!\n`);
  });

  describe("a table without outer pipes", () => {
    const TABLE = "name | size | note\n---- | ---- | ----\nred | 2 | x\nblue | 3 | y\n";
    /** Empty the cell holding `text`, and give each row's cells as the file is read again. */
    const empty = (text: string) => {
      const e = open(TABLE);
      const at = find(e, text);
      e.view.dispatch(e.state.tr.delete(at.from, at.to));
      const now = e.getMarkdown();
      const rows: string[][] = [];
      open(now).state.doc.firstChild!.forEach((r) => void rows.push(Array.from({ length: r.childCount }, (_, i) => r.child(i).textContent)));
      return { now, rows };
    };
    it.each([
      ["red", 1, ["", "2", "x"]],
      ["name", 0, ["", "size", "note"]],
      ["2", 1, ["red", "", "x"]],
      ["x", 1, ["red", "2", ""]],
    ])("keeps the other cells in place when “%s” is emptied", (text, row, cells) => {
      const { now, rows } = empty(text);
      expect(rows[row]).toEqual(cells);
      expect(rows.filter((_, i) => i !== row)).toEqual([["name", "size", "note"], ["red", "2", "x"], ["blue", "3", "y"]].filter((_, i) => i !== row));
      // The other rows are as they were.
      expect(now.split("\n").filter((_, i) => i !== (row ? row + 1 : 0))).toEqual(TABLE.split("\n").filter((_, i) => i !== (row ? row + 1 : 0)));
      if (pandocWorks) expect(pandoc(now)).toBe(pandoc(`| ${TABLE.trim().replace(text, " ").split("\n").join(" |\n| ")} |\n`));
    });
  });
});
