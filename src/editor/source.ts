// The editor for the document's file: CodeMirror, set up for Markdown as Pandoc and Amanuensis write it.
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import { languages } from "@codemirror/language-data";
import { foldGutter, foldKeymap, HighlightStyle, indentUnit, LanguageDescription, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, EditorSelection, EditorState, type Extension, type StateCommand } from "@codemirror/state";
import { Decoration, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, MatchDecorator, rectangularSelection, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const colors = HighlightStyle.define([
  { tag: t.heading1, class: "md-h md-h1" },
  { tag: t.heading2, class: "md-h md-h2" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], class: "md-h" },
  { tag: t.strong, class: "md-strong" },
  { tag: t.emphasis, class: "md-em" },
  { tag: t.strikethrough, class: "md-strike" },
  { tag: [t.link, t.url], class: "md-link" },
  { tag: t.monospace, class: "md-code" },
  { tag: t.quote, class: "md-quote" },
  { tag: [t.comment, t.meta, t.processingInstruction, t.contentSeparator, t.labelName], class: "md-faint" },
  { tag: [t.propertyName, t.definition(t.propertyName), t.tagName], class: "md-key" },
  { tag: [t.string, t.attributeValue, t.regexp], class: "md-string" },
  { tag: [t.keyword, t.operatorKeyword, t.modifier], class: "md-keyword" },
  { tag: [t.number, t.bool, t.null, t.atom], class: "md-number" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName)), t.className, t.typeName], class: "md-name" },
]);

/** The language after ```, written as `python`, `{.python #lst:mean}` or `{#fig:x .mermaid}`. Each is loaded when it's first needed. */
function codeLanguage(info: string) {
  const name = /^\{/.test(info) ? /\.([\w+#-]+)/.exec(info)?.[1] : /^[\w+#-]+/.exec(info)?.[0];
  return name ? LanguageDescription.matchLanguageName(languages, name, false) : null;
}

/** What Markdown itself has no names for: {.lesson}, [@smith], [^1] and $x$. Not in code, comments or front matter. */
const PANDOC = /(?<attrs>\{[#.][^{}\n]*\})|(?<cite>\[[^[\]\n]*@[\w][^[\]\n]*\]|\[\^[^\]\s]+\])|(?<math>\$\$[^$]+\$\$|(?<![\\$\w])\$(?=\S)[^$\n]*?[^\s\\$]\$(?![\d$]))/g;
const marks = { attrs: Decoration.mark({ class: "md-attrs" }), cite: Decoration.mark({ class: "md-cite" }), math: Decoration.mark({ class: "md-math" }) };
const outside = /Code|Comment|Frontmatter|HTML|URL/;
const pandoc = new MatchDecorator({
  regexp: PANDOC,
  decorate(add, from, to, match, view) {
    // `{…}` after ``` belongs to the figure or listing, and is where its caption is.
    for (let n: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(view.state).resolveInner(from, 1); n; n = n.parent) {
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

export function sourceExtensions(typed: (text: string) => void, leave: () => void): Extension[] {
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
    syntaxHighlighting(colors),
    pandocMarks,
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
  const was = view.state.sliceDoc();
  if (was === text) return;
  let from = 0;
  while (from < was.length && from < text.length && was[from] === text[from]) from++;
  let end = 0;
  while (end < was.length - from && end < text.length - from && was[was.length - 1 - end] === text[text.length - 1 - end]) end++;
  view.dispatch({ changes: { from, to: was.length - end, insert: text.slice(from, text.length - end) }, annotations: fromOutside.of(true) });
}
