// Code inside a document: its languages and colors, and the CodeMirror that a code block has in the formatted document.
import { indentLess, indentMore, standardKeymap, toggleComment } from "@codemirror/commands";
import { HighlightStyle, indentUnit, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers, type Command, type ViewUpdate } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { Editor } from "@tiptap/core";
import { redo, undo } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Selection, TextSelection } from "@tiptap/pm/state";

export const colors = syntaxHighlighting(
  HighlightStyle.define([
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
  ]),
);

/** What goes after ``` for a language: one word, as Pandoc needs. Some are known better by another name. */
const USUAL: Record<string, string> = { Shell: "bash", "C++": "cpp", "C#": "csharp", "F#": "fsharp", "Objective-C": "objc", "Properties files": "ini", ProtoBuf: "protobuf" };
const LABELS: Record<string, string> = { Shell: "Shell (Bash)", LESS: "Less", diff: "Diff", "Properties files": "INI / properties", "Angular Template": "Angular template" };
const word = (d: LanguageDescription) => USUAL[d.name] ?? d.name.toLowerCase().normalize("NFD").replace(/[^\w+#]+/g, "-").replace(/^-|-$/g, "");
const byWord = new Map(languages.map((d) => [word(d), d]));

/** Every language, by the name that goes after ```; `words` are what it can be found by. */
export const ALL_LANGUAGES = languages
  .map((d) => ({ name: word(d), label: LABELS[d.name] ?? d.name, words: [d.name.toLowerCase(), word(d), ...d.alias, ...d.extensions] }))
  .sort((a, b) => a.label.localeCompare(b.label));
/** The ones for the web, offered first. */
export const COMMON = ["html", "css", "javascript", "typescript", "jsx", "tsx", "json", "yaml", "xml", "sql", "python", "php", "bash", "scss", "vue", "markdown", "http", "nginx", "dockerfile", "toml", "diff"];

// Figures drawn from source are written in these.
const WRITTEN_IN: Record<string, string> = { chart: "yaml", illustration: "xml" };
export const languageNamed = (name: string | null | undefined): LanguageDescription | null => {
  const n = name && (WRITTEN_IN[name] ?? name).toLowerCase();
  return n ? (byWord.get(n) ?? LanguageDescription.matchLanguageName(languages, n, false)) : null;
};
/** For the author: "Python" for python, and for py. */
export function labelOf(name: string | null | undefined): string {
  const found = languageNamed(name);
  return found ? (LABELS[found.name] ?? found.name) : name || "Plain text";
}

/** The name to put after ``` for a file. */
export function languageOfFile(file: string): string {
  const found = LanguageDescription.matchFilename(languages, file);
  return found ? word(found) : "";
}

/** A code block, with a fence that the code can't close. */
export function fenced(language: string, code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/^\s*(`{3,})/gm)].map((m) => m[1].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${code.replace(/\r\n?/g, "\n").replace(/\n+$/, "")}\n${fence}`;
}

/** Where two texts differ: what to replace in the first one to get the second. */
export function difference(was: string, now: string): { from: number; to: number; insert: string } | null {
  if (was === now) return null;
  let from = 0;
  while (from < was.length && from < now.length && was[from] === now[from]) from++;
  let end = 0;
  while (end < was.length - from && end < now.length - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return { from, to: was.length - end, insert: now.slice(from, now.length - end) };
}

/** The code of a block. The document stays ProseMirror's: every change and every undo goes through it. */
export class CodeEditor {
  readonly view: EditorView;
  private updating = false;
  private language = new Compartment();
  private name: string | null = null;

  constructor(
    private node: PMNode,
    private editor: Editor,
    private getPos: () => number | undefined,
    parent: HTMLElement,
  ) {
    this.view = new EditorView({ parent, state: EditorState.create({ doc: node.textContent, extensions: this.extensions() }) });
    this.load();
  }

  private extensions(): Extension[] {
    const out = (dir: 1 | -1, by: "line" | "char"): Command => () => this.leave(dir, by);
    const back = (run: typeof undo): Command => () => {
      const { view } = this.editor;
      run(view.state, view.dispatch);
      view.focus(); // the change may have been outside the code
      return true;
    };
    return [
      EditorState.lineSeparator.of("\n"),
      EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, "\n")),
      lineNumbers(),
      drawSelection(),
      EditorState.tabSize.of(4),
      EditorView.contentAttributes.of({ "aria-label": "Code", spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
      this.language.of([]),
      colors,
      keymap.of([
        { key: "ArrowUp", run: out(-1, "line") },
        { key: "ArrowLeft", run: out(-1, "char") },
        { key: "ArrowDown", run: out(1, "line") },
        { key: "ArrowRight", run: out(1, "char") },
        { key: "Mod-Enter", run: () => this.after() },
        { key: "Backspace", run: () => this.dissolve() },
        { key: "Tab", run: indentMore, shift: indentLess },
        { key: "Mod-Alt-/", run: toggleComment },
        { key: "Mod-z", run: back(undo), shift: back(redo) },
        { key: "Mod-y", run: back(redo) },
        ...standardKeymap,
      ]),
      EditorView.updateListener.of((u) => this.forward(u)),
    ];
  }

  private load() {
    const name = this.node.attrs.language as string | null;
    if (name === this.name) return;
    this.name = name;
    const found = languageNamed(name);
    const set = (support: Extension) => this.view.dispatch({ effects: this.language.reconfigure([indentUnit.of(found?.name === "Python" ? "    " : "  "), support]) });
    set([]);
    void found?.load().then((support) => this.name === name && this.view.dom.isConnected && set(support), () => {});
  }

  /** What was typed or selected here, to the document. */
  private forward(u: ViewUpdate) {
    const pos = this.getPos();
    if (this.updating || pos === undefined || !(u.docChanged || (u.view.hasFocus && (u.selectionSet || u.focusChanged)))) return;
    const { state } = this.editor;
    const { tr } = state;
    let offset = pos + 1;
    u.changes.iterChanges((fromA, toA, fromB, toB, text) => {
      if (text.length) tr.replaceWith(offset + fromA, offset + toA, state.schema.text(text.toString()));
      else tr.delete(offset + fromA, offset + toA);
      offset += toB - fromB - (toA - fromA);
    });
    const { anchor, head } = u.state.selection.main;
    const selection = TextSelection.create(tr.doc, pos + 1 + anchor, pos + 1 + head);
    if (!u.docChanged && state.selection.eq(selection)) return;
    this.editor.view.dispatch(tr.setSelection(selection));
  }

  /** What changed in the document, to here. */
  update(node: PMNode) {
    this.node = node;
    this.load();
    const changes = difference(this.view.state.sliceDoc(), node.textContent);
    if (!changes) return;
    this.updating = true;
    this.view.dispatch({ changes });
    this.updating = false;
  }

  select(anchor: number, head: number) {
    this.view.focus();
    this.updating = true;
    const end = this.view.state.doc.length;
    this.view.dispatch({ selection: { anchor: Math.min(anchor, end), head: Math.min(head, end) }, scrollIntoView: true });
    this.updating = false;
  }

  /** Arrow keys go on into the text around the code. */
  private leave(dir: 1 | -1, by: "line" | "char"): boolean {
    const { state } = this.view;
    const { main } = state.selection;
    if (!main.empty) return false;
    const edge = by === "line" ? state.doc.lineAt(main.head) : main;
    if (dir < 0 ? edge.from > 0 : edge.to < state.doc.length) return false;
    const pos = this.getPos();
    if (pos === undefined) return false;
    const target = pos + (dir < 0 ? 0 : this.node.nodeSize);
    const { view } = this.editor;
    const near = Selection.findFrom(view.state.doc.resolve(target), dir);
    if (!near) return dir > 0 && this.after();
    view.dispatch(view.state.tr.setSelection(near).scrollIntoView());
    view.focus();
    return true;
  }

  /** On to a new paragraph under the code. */
  private after(): boolean {
    const pos = this.getPos();
    if (pos === undefined) return false;
    const { view } = this.editor;
    const at = pos + this.node.nodeSize;
    const { tr } = view.state;
    tr.insert(at, view.state.schema.nodes.paragraph.create());
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
    view.focus();
    return true;
  }

  /** Backspace in empty code makes it a paragraph again. */
  private dissolve(): boolean {
    const pos = this.getPos();
    if (pos === undefined || this.view.state.doc.length) return false;
    const { view } = this.editor;
    const { tr } = view.state;
    tr.setNodeMarkup(pos, view.state.schema.nodes.paragraph, {});
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
    view.focus();
    return true;
  }

  destroy() {
    this.view.destroy();
  }
}
