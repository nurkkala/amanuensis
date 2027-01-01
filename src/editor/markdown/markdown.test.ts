// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { find, open as openEditor, typeAfter } from "./testing";

const dir = path.join(import.meta.dirname, "fixtures");
const fixtures = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => [f, readFileSync(path.join(dir, f), "utf8")]));

const editors: ReturnType<typeof openEditor>[] = [];
const open = (md: string) => {
  const e = openEditor(md);
  editors.push(e);
  return e;
};
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const types = (e: ReturnType<typeof open>) => {
  const out: string[] = [];
  e.state.doc.forEach((n) => void out.push(n.type.name));
  return out;
};

/** The document written from scratch, with no memory of its source. */
const rewritten = (md: string) => {
  const e = open("");
  e.commands.setContent(open(md).getJSON());
  return e.getMarkdown();
};

let pandocWorks = true;
try {
  execFileSync("pandoc", ["--version"]);
} catch {
  pandocWorks = false;
}
/** What Pandoc makes of it, ignoring where lines are wrapped. */
const pandoc = (md: string) =>
  JSON.stringify(JSON.parse(execFileSync("pandoc", ["-f", "markdown", "-t", "json"], { input: md }).toString()).blocks, null, 1).replace(/"t": "SoftBreak"/g, '"t": "Space"');

describe("opening and saving", () => {
  for (const [name, md] of Object.entries(fixtures)) {
    it(`${name} is byte-identical`, () => {
      const e = open(md);
      expect(e.getMarkdown()).toBe(md);
      expect(e.getMarkdown()).toBe(md);
    });
    it(`${name}: editing any one block changes only that block`, () => {
      const count = types(open(md)).length;
      for (let i = 0; i < count; i++) {
        const e = open(md);
        let from = -1;
        e.state.doc.forEach((n, pos, k) => {
          if (k !== i) return;
          n.descendants((c, p) => void (from < 0 && c.isText && (from = pos + 1 + p + 1)));
          if (from < 0 && n.isText) from = pos + 1;
        });
        if (from < 0) continue;
        e.view.dispatch(e.state.tr.insertText("ZQ", from));
        const now = e.getMarkdown();
        expect(now.split("ZQ").length, now).toBe(2);
        const kind = types(e)[i];
        // Renaming a link target rightly changes the links that used it.
        if (kind === "rawBlock" && /^\[/.test(e.state.doc.child(i).textContent)) continue;
        if (kind === "codeBlock" || kind === "rawBlock") {
          expect(now.replace("ZQ", "")).toBe(md);
          continue;
        }
        const before = md.split("\n");
        const after = now.split("\n");
        const changed = after.filter((l) => !before.includes(l));
        expect(changed.length, changed.join("\n")).toBeLessThanOrEqual(1);
        // and undoing gives back the original, byte for byte
        e.commands.undo();
        expect(e.getMarkdown()).toBe(md);
      }
    });
    it.runIf(pandocWorks)(`${name}: written from scratch, Pandoc reads it the same`, () => {
      expect(pandoc(rewritten(md))).toBe(pandoc(md));
    });
  }
});

/** Written afresh, these come back exactly as they were, and stay one paragraph. */
const INLINE = String.raw`
A price of $5 and another of $10, or US$3.
snake_case_name and __init__.py and a_b
2 * 3 * 4 = 24, footnote* and * alone
An array [ ] and [0] and [see below] and x[i][j]
A [ ] box, [x] too
Escaped \* star, \_ under, \# hash, \$5, \[@notcite\], \\ backslash
Tildes ~ and ~5 and ~/bin, carets ^ and x^y
a < b && c > d, <3, AT&T, R&D; x &c
Mail me@example.com or @ noon
C++ and C++ and a == b == c and a==b==c
Ref[^1] and[^long-note] more
[@a]
[see @smith2020, p. 4]
[@a; @b, ch. 2; -@c]
@smith2020 says; -@jones [p. 3] adds.
[@{https://x.org/a_b}, p. 1]
[*see* @a_b, *passim*]
H~2~O, x^2^, e^-*x*^, a^b\ c^
Press <kbd>⌘K</kbd> or <span class="x">y *z*</span>
Text <!-- a quiet *note* --> more
Entities &nbsp; &copy; &#8212; &amp; &lt;tag&gt;
Hard\¶break and  ¶another<br>third
Wrapped line one¶line two¶line three
*em* _em_ **strong** __strong__ ***both*** **a *b* c** *a **b** c*
**bold ~code~ [link](http://x.y) [@cite]** end
~~gone~~ and ==marked== and <u>under</u>
[a span]{.smallcaps} and [text](url){target=_blank}
[link](http://a.b/c_d "x")
[a](<b c.md>) <http://x.y/z_a> https://x.y/b_c.
Math $x_1 * y_1$ and $$a^2$$ and $\text{cost: }\$5$
\LaTeX{} and \cite[p. 3]{foo_bar} and \alpha
An ![icon *x*](i.png "T"){width=1em} inline
Note^[with *text* and [@a]] done
(@good) example, see (@good)
"Quotes" -- dashes --- and ellipses... it's
!important [x]! ![
Price: 100% | 50% {not attrs} {curly}
C:\\Users\\me and 1\. x
[!NOTE] and [[wiki]] and [[wiki|x]]
Smileys :) :-) :smile: ::
**Note:** x and *(aside)*, "**q**"
ünïcödé *é*t 日本語 **強調** 🎉
email <me@x.org> ok
`.trim().split("\n").map((l) => l.replace(/¶/g, "\n").replace("~code~", "`code`"));
INLINE.push("`code` ``a ` b`` `x`{.py} `<b>`{=html}", "`a`~b~ *a*~b~");

describe("inline text", () => {
  for (const md of INLINE)
    it(JSON.stringify(md), () => {
      const e = open(md);
      expect(types(e)).toEqual(["paragraph"]);
      expect(rewritten(md)).toBe(`${md}\n`);
      expect(rewritten(rewritten(md))).toBe(`${md}\n`);
      if (pandocWorks) expect(pandoc(rewritten(md))).toBe(pandoc(md));
    });

  it("typing one character keeps everything else", () => {
    const md = "Water[^1] is H~2~O <!-- comment --> [see @smith2020, p. 4], press <kbd>K</kbd>.\n\n[^1]: Yes.\n";
    const e = open(md);
    typeAfter(e, "Water", "!");
    expect(e.getMarkdown()).toBe(md.replace("Water", "Water!"));
  });

  it("& < > stay plain in edited paragraphs, headings, list items and cells", () => {
    const md = "AT&T a < b > c && d &copy; &amp; e\n\n# R&D x < y > z\n\n- P&L < 3 > 2\n\n| Q&A | a < b |\n|-----|-------|\n| S&P | c > d |\n";
    for (const word of ["AT", "R", "P", "Q", "S"]) {
      const e = open(md);
      typeAfter(e, word, "ZQ");
      expect(e.getMarkdown().replace("ZQ", "")).toBe(md);
    }
    const e = open("x\n");
    typeAfter(e, "x", " Q&A: 1 < 2 > 0 && R&D;");
    expect(e.getMarkdown()).toBe("x Q&A: 1 < 2 > 0 && R&D;\n");
  });
});

/** Blocks: [Markdown, node types]. Each is regenerated exactly when edited. */
const BLOCKS: [string, string][] = [
  ["# Title {#id .c}\n\n## Two {-}", "heading heading"],
  ["## Literal \\{#x}\n\n# C\\#\n\n# Ends \\#", "heading heading heading"],
  ["- a\n- b\n  - c\n    - d\n- e", "bulletList"],
  ["* a\n\n* b\n\n  para\n\n  ```py\n  x\n  ```", "bulletList"],
  ["-   a\n    -   b\n-   c", "bulletList"],
  ["3) a\n4) b\n   - c", "orderedList"],
  ["1. a\n1. b\n1. c", "orderedList"],
  ["9. a\n10. b\n\n    c", "orderedList"],
  ["- [ ] a\n- [x] b\n  - [ ] c", "taskList"],
  ["- [ ] a\n- b", "bulletList"],
  ["1. [ ] a\n2. [x] b", "orderedList"],
  ["- ```sh\n  ls\n  ```\n- > q", "bulletList"],
  ["- ![](a.png)\n- b", "bulletList"],
  ["> a\n> b\n>\n> - c\n>\n> > d", "blockquote"],
  ["```\nplain\n```", "codeBlock"],
  ["``` {.python #lst:x .numberLines}\na = 1\n```", "codeBlock"],
  ["```{=latex}\n\\foo\n```", "codeBlock"],
  ["~~~\n```\n~~~", "codeBlock"],
  ["$$\nx\n$$ {#eq:x}", "blockMath"],
  ["![Cap $x$ [@a]](a b.png \"T\"){#fig:x width=50%}", "image"],
  ["[^1]: Note *text*\n\n    More.\n\n    - a", "footnoteDef"],
  ["[^1]: One\n[^2]: Two", "footnoteDef footnoteDef"],
  ["::: {.note}\nText *x*\n:::", "rawBlock paragraph rawBlock"],
  ["::: note\n\nText\n\n:::", "rawBlock paragraph rawBlock"],
  ["Term\n: Def *x*\n\nTerm 2\n\n:   Def\n\n    more", "rawBlock"],
  ["+---+\n| a |\n+---+", "rawBlock"],
  ["| line\n|   block\n| end", "rawBlock"],
  ["<!-- a\n\n- b\n-->", "rawBlock"],
  ["<!-- intent: why -->", "sectionNote"],
  ["<div class=\"x\">\n\npara\n\n</div>", "rawBlock paragraph rawBlock"],
  ["\\begin{align}\nx &= 1\n\n\\end{align}", "rawBlock"],
  ["-------- -----\nA        B\n\nC        D\n-------- -----", "rawBlock"],
  ["-----------\n A     B\n---- ------\n x    y\n\n z    w\n-----------", "rawBlock"],
  ["---\nauthor: X\n---", "rawBlock"],
  ["a\n\n---\n\nb", "paragraph horizontalRule paragraph"],
  ["| a | b |\n|---|--:|\n| `x \\| y` | z |", "table"],
];

describe("blocks", () => {
  for (const [md, expected] of BLOCKS)
    it(JSON.stringify(md), () => {
      const e = open(md);
      expect(types(e).filter((t, i, all) => t !== "paragraph" || i < all.length - 1 || expected.endsWith("paragraph")).join(" ")).toBe(expected);
      expect(e.getMarkdown()).toBe(md);
      const again = rewritten(md);
      // Blank lines around a fence line aren't meaningful; everything else is exact.
      if (!md.startsWith(":::") && !md.startsWith("[^1]: One")) expect(again).toBe(`${md}\n`);
      if (pandocWorks) expect(pandoc(again)).toBe(pandoc(md));
    });

  it("editing one list item or table row leaves the others alone", () => {
    const list = "*   one *a*\n    wrapped\n*   two __b__\n     odd indent\n\n    -  x\n*   three\n";
    let e = open(list);
    typeAfter(e, "three", "!");
    expect(e.getMarkdown()).toBe(list.replace("three", "three!"));
    const table = "|a|b|\n|-|:-:|\n|1|2|\n|3|4|\n";
    e = open(table);
    typeAfter(e, "3", "!");
    expect(e.getMarkdown()).toBe("|a|b|\n|-|:-:|\n|1|2|\n| 3! | 4 |\n");
  });
});

describe("pipes inside a table cell", () => {
  const table = (...rows: string[]) => `| k | v |\n|---|---|\n${rows.join("\n")}\n`;
  it.each(["$|x|$", "$\\|x\\|$", "$$|x|$$", "`a|b`", "`a\\|b`", "a \\| b", "\\text{a|b} x", '<span title="a|b">q</span>'])("%s survives an edit elsewhere in its row", (cell) => {
    const md = table(`| norm | ${cell} |`);
    const e = open(md);
    expect(types(e)[0]).toBe("table");
    typeAfter(e, "norm", "Z");
    expect(e.getMarkdown()).toBe(md.replace("norm", "normZ"));
  });
  it("in the header too", () => {
    const md = "| norm | $|x|$ |\n|------|-------|\n| a | b |\n";
    const e = open(md);
    expect(types(e)[0]).toBe("table");
    typeAfter(e, "norm", "Z");
    expect(e.getMarkdown()).toBe(md.replace("norm", "normZ"));
  });
  it("a row with more cells than the table has columns stays as source", () => {
    const md = table("| a | b | and more |");
    const e = open(md);
    expect(types(e)[0]).toBe("rawBlock");
    typeAfter(e, "| a", "Z");
    expect(e.getMarkdown()).toBe(md.replace("| a", "| aZ"));
  });
  it("text typed in two cells never joins them into one formula or code", () => {
    for (const sign of ["$", "`"]) {
      const e = open(table("| one | two |"));
      typeAfter(e, "one", ` ${sign}5`);
      typeAfter(e, "two", ` 10${sign}`);
      const again = open(e.getMarkdown());
      const cells: string[] = [];
      again.state.doc.child(0).child(1).forEach((c) => void cells.push(c.textContent));
      expect(cells).toEqual([`one ${sign}5`, `two 10${sign}`]);
    }
  });
  it("a stray backtick in one cell doesn't pair up with code in the next", () => {
    const e = open(table("| one | `a|b` |"));
    typeAfter(e, "one", "`");
    expect(e.getMarkdown()).toBe(table("| one\\` | `a|b` |"));
  });
});

describe("the closing line of a fenced block", () => {
  it.each([
    ["a list", "- one\n- last"],
    ["a numbered list", "1. one\n\n   more\n2. last"],
    ["a list in a list", "- one\n  - last"],
    ["a quotation", "> one\n> last"],
    ["a list in a quotation", "> - one\n> - last"],
    ["a table", "| a | b |\n|---|---|\n| 1 | last |"],
  ])("isn't taken into %s before it", (_, inner) => {
    const md = `::: note\n${inner}\n:::\n\nAfter.\n`;
    const e = open(md);
    typeAfter(e, "last", "Z");
    expect(e.getMarkdown()).toBe(md.replace("last", "lastZ"));
    expect(e.state.doc.child(2).textContent).toBe(":::");
  });
  it("still belongs to the list when the block is inside an item", () => {
    const md = "- ::: note\n  - one\n  - last\n  :::\n- two\n";
    const e = open(md);
    typeAfter(e, "last", "Z");
    expect(e.getMarkdown()).toBe(md.replace("last", "lastZ"));
  });
});

describe("mixed line endings", () => {
  const md = "# One\r\n\r\nFirst\r\nwrapped.\n\n- a\r\n- b\n\n\r\n```\r\ncode\r\n```\r\rOld Mac.\n\nLast.\r\n";
  it("come back as they were", () => {
    const e = open(md);
    expect(types(e)).toEqual(["heading", "paragraph", "bulletList", "codeBlock", "paragraph", "paragraph"]);
    expect(e.getMarkdown()).toBe(md);
  });
  it.each(["One", "wrapped", "code", "Old", "Last"])("an edit at “%s” leaves the other blocks as they were", (word) => {
    const e = open(md);
    typeAfter(e, word, "Z");
    const blocks = ["# One", "First\r\nwrapped.", "- a\r\n- b", "```\r\ncode\r\n```", "Old Mac.", "Last."];
    const changed = blocks.find((b) => b.includes(word))!;
    // The edited block itself is written with plain line endings.
    expect(e.getMarkdown()).toBe(md.replace(changed, changed.replace(/\r\n/g, "\n").replace(word, `${word}Z`)));
  });
});

describe("editing never brings back stale source", () => {
  const md = "# H\nfirst __para__ here\n\n\n\nsecond para\n\n* item\n* item\n\nthird";

  it("split, merge, undo and redo", () => {
    const e = open(md);
    e.commands.setTextSelection(find(e, "first").to);
    e.commands.splitBlock();
    expect(e.getMarkdown()).toBe(md.replace("first __para__", "first\n\n__para__"));
    e.commands.joinBackward();
    expect(e.getMarkdown()).toBe(md);
    e.commands.undo();
    e.commands.undo();
    expect(e.getMarkdown()).toBe(md);
    typeAfter(e, "second", " new");
    e.commands.undo();
    e.commands.redo();
    expect(e.getMarkdown()).toBe(md.replace("second", "second new"));
  });

  it("delete, move and duplicate blocks", () => {
    const e = open(md);
    const doc = e.state.doc;
    const at = (i: number) => {
      let pos = 0;
      for (let k = 0; k < i; k++) pos += doc.child(k).nodeSize;
      return pos;
    };
    e.view.dispatch(e.state.tr.delete(at(2), at(3)));
    expect(e.getMarkdown()).toBe("# H\nfirst __para__ here\n\n* item\n* item\n\nthird");
    e.view.dispatch(e.state.tr.insert(0, doc.child(1)));
    expect(e.getMarkdown()).toBe("first __para__ here\n\n# H\nfirst __para__ here\n\n* item\n* item\n\nthird");
    e.commands.undo();
    e.commands.undo();
    expect(e.getMarkdown()).toBe(md);
  });

  it("copy and paste through HTML keeps meaning", () => {
    const src = "A[^1] B~2~ `c` [see @x, p. 1] <kbd>k</kbd> &nbsp;x $y$ ![i](j.png)\n\n::: note\n\nx\n\n:::\n";
    const e = open(src);
    e.commands.selectAll();
    const { dom, text } = e.view.serializeForClipboard(e.state.doc.slice(0, e.state.doc.content.size));
    expect(text).toContain("[see @x, p. 1]");
    const other = open("");
    other.view.pasteHTML(dom.innerHTML, new Event("paste") as ClipboardEvent);
    expect(other.getMarkdown().trim()).toBe(src.trim());
  });

  it("a link whose definition is deleted keeps its address", () => {
    const e = open("see [the docs][d] now\n\n[d]: http://x.y\n");
    const last = e.state.doc.child(0).nodeSize;
    e.view.dispatch(e.state.tr.delete(last, last + e.state.doc.child(1).nodeSize));
    expect(e.getMarkdown()).toBe("see [the docs](http://x.y) now\n");
  });

  it("undo can't reach back into the previous document", () => {
    const e = open("old document\n");
    typeAfter(e, "old", "er");
    e.commands.setContent("new document\n", { contentType: "markdown" });
    e.commands.undo();
    expect(e.getMarkdown()).toBe("new document\n");
    typeAfter(e, "new", "er");
    e.commands.undo();
    e.commands.undo();
    expect(e.getMarkdown()).toBe("new document\n");
  });
});

describe("new content", () => {
  it("Markdown put inside a paragraph flows into it", () => {
    const e = open("The cost is high today.\n");
    e.commands.insertContentAt(find(e, "high"), "about $x$ [@a]", { contentType: "markdown" });
    expect(e.getMarkdown()).toBe("The cost is about $x$ [@a] today.\n");
    e.commands.insertContentAt(e.state.doc.child(0).nodeSize - 1, " More.", { contentType: "markdown" });
    expect(e.getMarkdown()).toBe("The cost is about $x$ [@a] today. More.\n");
  });
  it("footnotes", () => {
    const e = open("Text here[^1].\n\n[^1]: a\n");
    e.commands.setTextSelection(find(e, "Text").to);
    e.commands.insertFootnote();
    e.commands.insertContent("Note!");
    expect(e.getMarkdown()).toBe("Text[^2] here[^1].\n\n[^1]: a\n\n[^2]: Note!\n");
  });
  it("two lists in a row stay two", () => {
    const e = open("");
    const list = (t: string) => ({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] }] });
    e.commands.setContent({ type: "doc", content: [list("a"), list("b")] });
    expect(e.getMarkdown()).toBe("- a\n\n<!-- -->\n\n- b\n");
  });
  it("marks that Markdown can't hold as they are", () => {
    const e = open("one Note:two three\n");
    e.chain().setTextSelection(find(e, "Note:")).toggleBold().run();
    e.chain().setTextSelection(find(e, " three")).toggleItalic().run();
    expect(e.getMarkdown()).toBe("one **Note**:two *three*\n");
    const b = open("**a** b\n");
    b.chain().setTextSelection(find(b, " b")).toggleBold().run();
    expect(b.getMarkdown()).toBe("**a b**\n");
  });
});

describe("citations", () => {
  it.each([
    ["[@key]", "key", null],
    ["[@key, p. 12]", "key", "[@key, p. 12]"],
    ["[see @a, p. 4; also -@b]", "a", "[see @a, p. 4; also -@b]"],
    ["@a [p. 3]", "a", "@a [p. 3]"],
    ["[-@a]", "a", "[-@a]"],
  ])("%s is one citation node", (md, key, source) => {
    const e = open("Before after\n");
    const para = e.markdown!.parse(md).content![0];
    expect(para.content).toEqual([{ type: "citation", attrs: { key, source } }]);
    const { to } = find(e, "Before");
    e.commands.insertContentAt(to, md, { contentType: "markdown" });
    expect(types(e)).toEqual(["paragraph"]);
    expect(e.getMarkdown()).toBe(`Before${md[0] === "@" ? "\\" : ""}${md} after\n`.replace("\\", ""));
  });
});

/** Text typed by the author that looks like syntax stays text after reopening. */
const LITERAL = String.raw`
*not emphasis*
_x_
**a
~tick~ and ~
[a](b)
[a]: b
[^1]
[@a]
@key
$x$ and $y$
$$x$$
<b>hi</b>
<!-- no -->
&amp; &copy;
# not a heading
#
- not a list
+ x
* x
1. not a list
12) x
> x
~~~
::: x
:::
| a
---
***
===
a~b~c
a^b^
~~x~~
==x==
\
a\
\alpha
C:\temp\new
\*
{#id}
![a](b)
[x]{.y}
^[note]
$$
a | b
: def
\begin{x}
<div>
+--+--+
*a _b* c_
[[a](b)](c)
`.trim().split("\n").map((l) => (l.startsWith("~tick") ? l.replace(/~/g, "`") : l));
LITERAL.push("```", "`x`{.c}", "    indented");

describe("text that looks like syntax", () => {
  for (const text of LITERAL)
    it(JSON.stringify(text), () => {
      const e = open("");
      const p = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
      e.commands.setContent({ type: "doc", content: [p(text), { ...p(`T ${text}`), type: "heading", attrs: { level: 2 } }, p("end")] });
      const md = e.getMarkdown();
      const again = open(md);
      expect(types(again), md).toEqual(["paragraph", "heading", "paragraph"]);
      expect(again.state.doc.child(0).textContent, md).toBe(text.trimStart());
      expect(again.state.doc.child(1).textContent, md).toBe(`T ${text}`);
      expect(rewritten(md)).toBe(md);
      let marks = 0;
      again.state.doc.descendants((n) => void (marks += n.marks.filter((m) => m.type.name !== "written").length));
      expect(marks, md).toBe(0);
    });
});
