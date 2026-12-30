// The editor for the document's file: CodeMirror, set up for Markdown as Pandoc and Amanuensis write it.
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import { foldGutter, foldKeymap, indentUnit, syntaxTree } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, EditorSelection, EditorState, RangeSetBuilder, type Extension, type StateCommand } from "@codemirror/state";
import { Decoration, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, MatchDecorator, rectangularSelection, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { ALL_LANGUAGES, colors, COMMON, difference, fenced, labelOf, languageNamed, languageOfFile } from "./codeEditor";

/** The language after ```, written as `python`, `{.python #lst:mean}` or `{#fig:x .mermaid}`. Each is loaded when it's first needed. */
const codeLanguage = (info: string) => languageNamed(/^\{/.test(info) ? /\.([\w+#-]+)/.exec(info)?.[1] : /^[\w+#-]+/.exec(info)?.[0]);

/** Code in the document stands on a ground of its own. */
const inCode = Decoration.line({ class: "md-block" });
function codeLines(view: EditorView): DecorationSet {
  const lines = new RangeSetBuilder<Decoration>();
  let done = -1;
  for (const { from, to } of view.visibleRanges)
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (n) => {
        if (n.name !== "FencedCode") return;
        for (let at = Math.max(n.from, done + 1); at <= n.to; ) {
          const line = view.state.doc.lineAt(at);
          lines.add(line.from, line.from, inCode);
          done = line.to;
          at = line.to + 1;
        }
        return false;
      },
    });
  return lines.finish();
}
const codeBlocks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = codeLines(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = codeLines(u.view);
    }
  },
  { decorations: (p) => p.decorations },
);

/** The languages, after ``` at the start of a line. Choosing one closes the block, too, unless it's there already. */
function fenceNames(context: CompletionContext): CompletionResult | null {
  const { state, pos } = context;
  const line = state.doc.lineAt(pos);
  const typed = /^(\s*)(`{3,})([\w+#-]*)$/.exec(state.sliceDoc(line.from, pos));
  if (!typed || pos !== line.to) return null;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + typed[1].length, 1);
  while (node && node.name !== "FencedCode") node = node.parent;
  if (node && node.from < line.from) return null; // the end of a block
  const apply = (view: EditorView, option: Completion, from: number, to: number) => {
    // An open fence takes in everything after it.
    const open = !node || node.getChildren("CodeMark").length < 2;
    const name = option.label;
    view.dispatch({ changes: { from, to, insert: open ? `${name}\n${typed[1]}\n${typed[1]}${typed[2]}` : name }, selection: { anchor: from + name.length + (open ? 1 + typed[1].length : 0) }, userEvent: "input.complete" });
  };
  const options = [...COMMON.map((name, i) => ({ name, label: labelOf(name), boost: 90 - i })), { name: "mermaid", label: "Diagram", boost: 1 }, ...ALL_LANGUAGES.filter((l) => !COMMON.includes(l.name)).map((l) => ({ ...l, boost: 0 }))].map(({ name, label, boost }) => ({ label: name, detail: label, boost, apply }));
  return { from: pos - typed[3].length, options, validFor: /^[\w+#-]*$/ };
}

/** What Markdown itself has no names for: {.lesson}, [@smith], [^1] and $x$. Not in code, comments or front matter. */
const PANDOC = /(?<attrs>\{[#.][^{}\n]*\})|(?<cite>\[[^[\]\n]*@[\w][^[\]\n]*\]|\[\^[^\]\s]+\])|(?<math>\$\$[^$]+\$\$|(?<![\\$\w])\$(?=\S)[^$\n]*?[^\s\\$]\$(?![\d$]))/g;
const marks = { attrs: Decoration.mark({ class: "md-attrs" }), cite: Decoration.mark({ class: "md-cite" }), math: Decoration.mark({ class: "md-math" }) };
const outside = /Code|Comment|Frontmatter|HTML|URL/;
const pandoc = new MatchDecorator({
  regexp: PANDOC,
  decorate(add, from, to, match, view) {
    // `{…}` after ``` belongs to the figure or listing, and is where its caption is.
    for (let n: SyntaxNode | null = syntaxTree(view.state).resolveInner(from, 1); n; n = n.parent) {
      if (n.name === "CodeInfo") break;
      if (outside.test(n.name)) return;
    }
    const g = match.groups!;
    add(from, to, g.attrs ? marks.attrs : g.cite ? marks.cite : marks.math);
  },
});
const pandocMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = pandoc.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = syntaxTree(u.startState) !== syntaxTree(u.state) ? pandoc.createDeco(u.view) : pandoc.updateDeco(u, this.decorations);
    }
  },
  { decorations: (p) => p.decorations },
);

/** Put * or ** around the selected words, or take them away. */
const surround =
  (mark: "*" | "**"): StateCommand =>
  ({ state, dispatch }) => {
    const n = mark.length;
    const change = state.changeByRange((r) => {
      const before = /\**$/.exec(state.sliceDoc(Math.max(0, r.from - 3), r.from))![0].length;
      const after = /^\**/.exec(state.sliceDoc(r.to, r.to + 3))![0].length;
      const stars = Math.min(before, after); // 1 is italic, 2 is bold, and 3 is both
      if (n === 2 ? stars >= 2 : stars % 2 === 1) return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
      return { changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }], range: EditorSelection.range(r.from + n, r.to + n) };
    });
    dispatch(state.update(change, { userEvent: "input", scrollIntoView: true }));
    return true;
  };

/** Text that came from elsewhere, which the view was shown and didn't write itself. */
const fromOutside = Annotation.define<boolean>();

/** Files dropped into the source go in as code blocks. Pictures are stored with the document, which the formatted view does. */
function dropFiles(e: DragEvent, view: EditorView, refused: (why: string) => void): boolean {
  const files = [...(e.dataTransfer?.files ?? [])];
  if (!files.length) return false;
  e.preventDefault();
  const at = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
  void codeFrom(files, refused).then((blocks) => {
    if (!blocks || !view.dom.isConnected) return;
    const line = view.state.doc.lineAt(Math.min(at, view.state.doc.length));
    const insert = line.length ? `\n\n${blocks}\n` : `${blocks}\n`;
    view.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true, userEvent: "input.drop" });
  });
  return true;
}

const LARGEST = 200_000;
/** Text files as code blocks. */
export async function codeFrom(files: File[], refused: (why: string) => void): Promise<string> {
  const out: string[] = [];
  for (const f of files) {
    const text = f.size <= LARGEST && !f.type.startsWith("image/") ? await f.text() : "";
    if (f.type.startsWith("image/")) refused("Drop pictures in the Write view.");
    else if (f.size > LARGEST) refused(`${f.name} is too long to put in a document.`);
    else if (/[\0\ufffd]/.test(text)) refused(`${f.name} isn't a text file.`);
    else out.push(fenced(languageOfFile(f.name), text));
  }
  return out.join("\n\n");
}

export function sourceExtensions(typed: (text: string) => void, leave: () => void, refused: (why: string) => void = () => {}): Extension[] {
  return [
    // A stray carriage return is part of the file, too.
    EditorState.lineSeparator.of("\n"),
    EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, "\n")),
    EditorState.allowMultipleSelections.of(true),
    history(),
    lineNumbers(),
    foldGutter(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    highlightSelectionMatches({ minSelectionLength: 3 }),
    search({ top: true }),
    indentUnit.of("  "),
    EditorState.tabSize.of(4),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": "The document as Markdown", spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
    yamlFrontmatter({ content: markdown({ base: markdownLanguage, completeHTMLTags: false, codeLanguages: codeLanguage }) }),
    colors,
    pandocMarks,
    codeBlocks,
    autocompletion({ override: [fenceNames], icons: false }),
    EditorView.domEventHandlers({ drop: (e, view) => dropFiles(e, view, refused) }),
    keymap.of([
      ...searchKeymap,
      { key: "Mod-b", run: surround("**") },
      { key: "Mod-i", run: surround("*"), preventDefault: true },
      { key: "Tab", run: indentMore, shift: indentLess },
      ...historyKeymap,
      ...foldKeymap,
      // ⌘/ goes back to the formatted document.
      ...defaultKeymap.filter((k) => k.key !== "Mod-/" && k.key !== "Mod-i"),
      { key: "Escape", run: () => (leave(), true) },
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !u.transactions.some((tr) => tr.annotation(fromOutside))) typed(u.state.sliceDoc());
    }),
  ];
}

/** Show other text, changing only what differs, so that the cursor stays where it was in the words. */
export function showText(view: EditorView, text: string) {
  const changes = difference(view.state.sliceDoc(), text);
  if (changes) view.dispatch({ changes, annotations: fromOutside.of(true) });
}
