// How figures look and behave in the editor: pictures, drawn code blocks, and captions edited in place.
import { InputRule, mergeAttributes, Node, type Editor } from "@tiptap/core";
import CodeBlock from "@tiptap/extension-code-block";
import Image from "@tiptap/extension-image";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import type { Decoration, NodeView } from "@tiptap/pm/view";
import { figureLanguage } from "../../shared/figures";
import { captionHtml } from "../lib/caption";
import { getKv, readInfo, withKv, writeInfo } from "../lib/codeinfo";
import { kindOf, makeLabel, renderRefs } from "../lib/crossref";
import { drawFigure, FigureError, figureTheme, svgUrl } from "../lib/figures";
import { imageUrl } from "../lib/images";
import { formatAttrs, parseAttrs, parseCitation } from "../lib/pandoc";
import { crossRefIndex, labelHandlers, labelTaken, numberSpec, type NumberSpec } from "./crossrefs";
import { CodeEditor, labelOf } from "./codeEditor";
import { pickLanguage } from "./languagePicker";
import { imageAtStart } from "./markdown/lexer";
import { imageSource } from "./markdown/nodes";

/** What the buttons on a figure do. The app fills these in; `pos` is the figure's position. */
export const figureHandlers = {
  /** Edit a figure drawn from source. Replace it to open another editor; this one goes to the source. */
  edit: (editor: Editor, pos: number) => {
    const node = editor.state.doc.nodeAt(pos);
    if (node) editor.chain().setTextSelection(pos + 1 + node.content.size).focus().run();
  },
  alt: (_editor: Editor, _pos: number) => {},
  suggestCaption: (_editor: Editor, _pos: number) => {},
};

type GetPos = () => number | undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(text: string, title: string, run: () => void, cls = "") {
  const b = el("button", cls, text);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", run);
  return b;
}

/** The label at the end of a caption: `#fig:setup`, or “Add a label”. */
function labelChip(editor: Editor, getPos: GetPos) {
  const chip = button("", "", () => {
    const pos = getPos();
    if (pos !== undefined) labelHandlers.edit(editor, pos);
  }, "label-chip");
  const show = (id: string, spec: NumberSpec) => {
    chip.textContent = id ? `#${id}` : "Add a label";
    chip.classList.toggle("label-none", !id);
    chip.classList.toggle("label-duplicate", spec.duplicate);
    chip.title = spec.duplicate ? "Something else already has this label. Click to change it." : id ? "Click to change this label" : "A label lets the text refer to this";
  };
  return { chip, show };
}

const suggest = (editor: Editor, getPos: GetPos) =>
  button("Suggest", "Suggest a caption from the surrounding text", () => {
    const pos = getPos();
    if (pos !== undefined) figureHandlers.suggestCaption(editor, pos);
  }, "cap-suggest");

// ------------------------------------------------------------------ captions kept in an attribute

/** A caption shown as it will read, and edited as Markdown when clicked. */
class CaptionField {
  dom = el("figcaption", "cap");
  private number = el("span", "cap-number");
  private view = el("span", "cap-text");
  private label: ReturnType<typeof labelChip>;
  private input: HTMLTextAreaElement | null = null;
  private source = "";
  private spec: NumberSpec | null = null;

  constructor(
    private editor: Editor,
    getPos: GetPos,
    private markdown: boolean,
    private commit: (caption: string) => void,
    private leave: () => void,
  ) {
    this.label = labelChip(editor, getPos);
    this.dom.contentEditable = "false";
    this.view.tabIndex = 0;
    this.view.setAttribute("role", "button");
    this.view.addEventListener("click", () => this.edit());
    this.view.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      this.edit();
    });
    const tools = el("span", "cap-tools");
    tools.append(this.label.chip, suggest(editor, getPos));
    this.dom.append(this.number, this.view, tools);
  }

  show(source: string, id: string, spec: NumberSpec) {
    this.source = source;
    this.spec = spec;
    this.number.textContent = spec.name + (spec.name && source ? ":" : "");
    this.dom.classList.toggle("cap-empty", !source);
    this.label.show(id, spec);
    if (!source) this.view.textContent = "Add a caption";
    else if (this.markdown) this.view.innerHTML = captionHtml(source, (c) => this.refs(c));
    else this.view.textContent = source;
  }

  private refs(citation: string): string | null {
    const items = parseCitation(citation)?.items ?? [];
    return items.length && items.every((i) => kindOf(i.key)) ? renderRefs(items, crossRefIndex(this.editor.state)).text : null;
  }

  edit() {
    if (this.input || !this.editor.isEditable) return;
    const input = (this.input = el("textarea", "cap-input"));
    input.rows = 1;
    input.value = this.source;
    input.placeholder = "What the figure shows";
    input.setAttribute("aria-label", "Caption");
    const fit = () => {
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      this.input = null;
      input.replaceWith(this.view);
      const text = input.value.replace(/\s*\n\s*/g, " ").trim();
      if (save && text !== this.source.replace(/\s*\n\s*/g, " ").trim()) this.commit(text);
      else if (this.spec) this.dom.classList.toggle("cap-empty", !this.source);
    };
    input.addEventListener("input", fit);
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(e.key === "Enter");
      this.leave();
    });
    this.view.replaceWith(input);
    fit();
    input.focus();
    input.select();
  }

  /** Save what's being typed, before the figure goes away. */
  destroy() {
    this.input?.blur();
  }
}

/** Put the cursor in the text after a figure, adding a paragraph if there's none. */
function leaveFigure(editor: Editor, getPos: GetPos) {
  const pos = getPos();
  const node = pos === undefined ? null : editor.state.doc.nodeAt(pos);
  if (pos === undefined || !node) return;
  const after = pos + node.nodeSize;
  const { tr, schema } = editor.state;
  if (!tr.doc.nodeAt(after)?.isTextblock) tr.insert(after, schema.nodes.paragraph.create());
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
  editor.view.focus();
}

// ------------------------------------------------------------------ size

const CSS_SIZE = /^\d+(?:\.\d+)?(?:%|px|in|cm|mm|em|pt)$/;
/** Pandoc's `width=`: a bare number is pixels. */
export const cssWidth = (width: string) => (/^\d+(\.\d+)?$/.test(width) ? `${width}px` : CSS_SIZE.test(width) ? width : "");

/** The box takes the width, so that what sits on the picture stays on it. */
function setWidth(box: HTMLElement, width: string) {
  box.style.width = width;
  box.classList.toggle("fig-sized", !!width);
}

/** A handle that changes the width, in steps of 5% of the text's width. */
function resizeHandle(box: HTMLElement, commit: (width: string) => void) {
  const handle = el("span", "fig-handle");
  handle.title = "Drag to resize";
  handle.addEventListener("pointerdown", (down) => {
    down.preventDefault();
    down.stopPropagation();
    const full = box.parentElement!.clientWidth;
    const start = box.getBoundingClientRect().width;
    const before = box.style.width;
    let percent = 0;
    handle.setPointerCapture(down.pointerId);
    const move = (e: PointerEvent) => {
      // The picture is centred, so it grows on both sides.
      percent = Math.min(100, Math.max(10, Math.round(((start + 2 * (e.clientX - down.clientX)) / full) * 20) * 5));
      setWidth(box, `${percent}%`);
      handle.dataset.size = `${percent}%`;
    };
    const stop = (e: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      delete handle.dataset.size;
      if (e.type === "pointerup" && percent) commit(`${percent}%`);
      else setWidth(box, before);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  });
  return handle;
}

function sizeButtons(commit: (width: string) => void) {
  return [
    button("Small", "A third of the text's width", () => commit("33%")),
    button("Medium", "Two thirds of the text's width", () => commit("66%")),
    button("Full", "The full width of the text", () => commit("100%")),
    button("Natural", "Its own size, up to the width of the text", () => commit("")),
  ];
}

// ------------------------------------------------------------------ pictures

/** Alt text that would end the caption early gets its brackets escaped. */
function safeAlt(attrs: Record<string, unknown>, alt: string): string {
  const source = imageSource({ ...attrs, alt });
  return imageAtStart(source)?.raw === source ? alt : alt.replace(/\\?([[\]])/g, "\\$1").replace(/\\+$/, "");
}

/** The change that gives a picture a caption, with a label for its first one. */
export function captionImage(editor: Editor, node: PMNode, caption: string): Record<string, unknown> {
  const attrs = parseAttrs(node.attrs.pandocAttrs);
  if (caption && !node.attrs.alt && !attrs.id) attrs.id = makeLabel("fig", caption, labelTaken(crossRefIndex(editor.state)));
  return { ...node.attrs, alt: caption ? safeAlt(node.attrs, caption) : null, pandocAttrs: formatAttrs(attrs) };
}

class ImageView implements NodeView {
  dom = el("figure", "fig");
  private box = el("div", "fig-box");
  private img = el("img", "");
  private problem = el("div", "fig-problem");
  private caption: CaptionField;

  constructor(
    private node: PMNode,
    private editor: Editor,
    private getPos: GetPos,
    decorations: readonly Decoration[],
  ) {
    const width = (w: string) => this.set((n) => ({ ...n.attrs, pandocAttrs: formatAttrs(withKv(parseAttrs(n.attrs.pandocAttrs), "width", w)) }));
    const bar = el("div", "fig-bar");
    const at = (run: (pos: number) => void) => () => {
      const pos = this.getPos();
      if (pos !== undefined) run(pos);
    };
    bar.append(
      ...sizeButtons(width),
      button("Alt text", "Describe the picture for people who can't see it", at((pos) => figureHandlers.alt(editor, pos))),
      button("Delete", "Remove the picture", at((pos) => editor.chain().deleteRange({ from: pos, to: pos + 1 }).focus().run())),
    );
    this.box.contentEditable = "false";
    this.img.draggable = false;
    this.img.addEventListener("error", () => this.broken("This picture can't be shown. Its file may have been moved or deleted."));
    this.img.addEventListener("load", () => this.broken(""));
    this.box.append(this.img, resizeHandle(this.box, width), this.problem, bar);
    this.caption = new CaptionField(editor, getPos, true, (c) => this.set((n) => captionImage(editor, n, c)), () => leaveFigure(editor, getPos));
    this.dom.append(this.box, this.caption.dom);
    this.show(decorations);
  }

  private set(change: (node: PMNode) => Record<string, unknown>) {
    const pos = this.getPos();
    const node = pos === undefined ? null : this.editor.state.doc.nodeAt(pos);
    if (pos === undefined || node?.type.name !== "image") return;
    const { tr } = this.editor.state;
    tr.setNodeMarkup(pos, undefined, change(node));
    this.editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
  }

  private broken(why: string) {
    this.problem.textContent = why && `${why} (${this.node.attrs.src})`;
    this.box.classList.toggle("fig-broken", !!why);
  }

  private show(decorations: readonly Decoration[]) {
    const { src, alt, title, pandocAttrs } = this.node.attrs;
    const attrs = parseAttrs(pandocAttrs);
    const url = imageUrl(src);
    if (!url) this.broken("Pictures have to be on the web or in this document's own folder. Drop the file here to add it.");
    else if (this.img.getAttribute("src") !== url) this.img.src = url;
    this.img.alt = getKv(attrs, "alt") || (alt ?? "");
    this.img.title = title ?? "";
    setWidth(this.box, cssWidth(getKv(attrs, "width")));
    this.caption.show(alt ?? "", attrs.id, numberSpec(decorations));
  }

  update(node: PMNode, decorations: readonly Decoration[]) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.show(decorations);
    return true;
  }

  selectNode() {
    this.dom.classList.add("ProseMirror-selectednode");
  }
  deselectNode() {
    this.dom.classList.remove("ProseMirror-selectednode");
  }
  stopEvent(e: Event) {
    const t = e.target as HTMLElement;
    return this.caption.dom.contains(t) || !!t.closest?.(".fig-bar, .fig-handle");
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    this.caption.destroy();
  }
}

export const FigureImage = Image.extend({
  addNodeView() {
    return ({ node, editor, getPos, decorations }) => new ImageView(node, editor, getPos, decorations as Decoration[]);
  },
});

/** Where a picture in the middle of a line is shown from. */
export function inlineImageView(node: PMNode) {
  const dom = el("img", "inline-image");
  dom.src = imageUrl(node.attrs.src) ?? "";
  const attrs = parseAttrs(node.attrs.pandocAttrs);
  dom.alt = getKv(attrs, "alt") || node.attrs.alt || "Picture";
  dom.title = node.attrs.title ?? "";
  const width = cssWidth(getKv(attrs, "width"));
  if (width) Object.assign(dom.style, { width, maxHeight: "none" });
  return { dom };
}

// ------------------------------------------------------------------ code blocks, drawn or listed

/** The change that gives a code block a caption, with a label for its first one. */
export function captionCode(editor: Editor, node: PMNode, caption: string): Record<string, unknown> | null {
  const info = readInfo(node.attrs.info, node.attrs.language);
  if (!info) return null;
  const kind = figureLanguage(info.classes) ? "fig" : "lst";
  const id = info.id || (caption && !getKv(info, "caption") ? makeLabel(kind, caption, labelTaken(crossRefIndex(editor.state))) : "");
  return { ...node.attrs, info: writeInfo(withKv({ ...info, id }, "caption", caption)) };
}

class CodeView implements NodeView {
  dom: HTMLElement;
  private code: CodeEditor;
  private tools: { dom: HTMLElement; show: (node: PMNode) => void } | null = null;
  private caption: CaptionField;
  private figure: FigureArea | null = null;

  constructor(
    private node: PMNode,
    private editor: Editor,
    private getPos: GetPos,
    decorations: readonly Decoration[],
  ) {
    const { language } = node.attrs;
    this.dom = el("figure", "code-fig");
    const pre = el("div", "code-body");
    this.code = new CodeEditor(node, editor, getPos, pre);
    if (figureLanguage([language])) {
      this.dom.classList.add("drawn-fig");
      this.figure = new FigureArea(language, editor, getPos, (width) =>
        this.set((n) => {
          const info = readInfo(n.attrs.info, n.attrs.language);
          return info && { ...n.attrs, info: writeInfo(withKv(info, "width", width)) };
        }),
      );
      this.dom.append(this.figure.dom);
    }
    this.caption = new CaptionField(editor, getPos, false, (c) => this.set((n) => captionCode(editor, n, c)), () => leaveFigure(editor, getPos));
    if (!this.figure) {
      this.tools = codeTools(editor, getPos, (change) => this.set(change));
      pre.append(this.tools.dom);
    }
    this.dom.append(...(this.figure ? [pre, this.caption.dom] : [this.caption.dom, pre]));
    this.show(decorations);
  }

  private set(change: (node: PMNode) => Record<string, unknown> | null) {
    const pos = this.getPos();
    const node = pos === undefined ? null : this.editor.state.doc.nodeAt(pos);
    const attrs = node?.type.name === "codeBlock" ? change(node) : null;
    if (pos !== undefined && attrs) this.editor.view.dispatch(this.editor.state.tr.setNodeMarkup(pos, undefined, attrs));
  }

  private show(decorations: readonly Decoration[]) {
    const info = readInfo(this.node.attrs.info, this.node.attrs.language);
    const spec = numberSpec(decorations);
    const caption = info ? getKv(info, "caption") : "";
    this.dom.classList.toggle("fig-active", spec.active);
    // An opening line in a form of its own is left alone.
    this.caption.dom.hidden = !info || (!caption && !info.id && !spec.active);
    this.caption.show(caption, info?.id ?? "", spec);
    this.tools?.show(this.node);
    this.figure?.show(this.node.textContent, info ? getKv(info, "width") : "", caption);
  }

  update(node: PMNode, decorations: readonly Decoration[]) {
    const { language } = node.attrs;
    // A figure is drawn differently for each language; code only changes its colors.
    if (node.type !== this.node.type || (language !== this.node.attrs.language && (this.figure || figureLanguage([language])))) return false;
    this.node = node;
    this.code.update(node);
    this.show(decorations);
    return true;
  }
  setSelection(anchor: number, head: number) {
    this.code.select(anchor, head);
  }
  selectNode() {
    this.dom.classList.add("ProseMirror-selectednode");
  }
  deselectNode() {
    this.dom.classList.remove("ProseMirror-selectednode");
  }
  stopEvent() {
    return true;
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    this.caption.destroy();
    this.figure?.destroy();
    this.code.destroy();
  }
}

/** Remove the whole block at a position. */
function removeBlock(editor: Editor, getPos: GetPos) {
  const pos = getPos();
  const node = pos === undefined ? null : editor.state.doc.nodeAt(pos);
  if (pos !== undefined && node) editor.chain().deleteRange({ from: pos, to: pos + node.nodeSize }).focus(undefined, { scrollIntoView: false }).run();
}

/** The language of a code block, and what else can be done with it. */
function codeTools(editor: Editor, getPos: GetPos, set: (change: (node: PMNode) => Record<string, unknown> | null) => void) {
  const dom = el("div", "code-tools");
  const setLanguage = (name: string) =>
    set((n) => {
      const info = readInfo(n.attrs.info, n.attrs.language);
      return info && { ...n.attrs, language: name || null, info: writeInfo({ ...info, classes: [...(name ? [name] : []), ...info.classes.slice(1)] }) };
    });
  const language = button("", "Choose the language", () => pickLanguage(language, shown ?? "", setLanguage, intoCode), "code-language");
  const intoCode = () => {
    const pos = getPos();
    if (pos !== undefined) editor.chain().setTextSelection(pos + 1).focus(undefined, { scrollIntoView: false }).run();
  };
  const copy = button("Copy", "Copy the code", () => {
    const pos = getPos();
    const node = pos === undefined ? null : editor.state.doc.nodeAt(pos);
    if (!node) return;
    void navigator.clipboard.writeText(node.textContent).then(() => {
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1200);
    });
  });
  dom.append(language, copy, button("Delete", "Remove the code. ⌘Z brings it back.", () => removeBlock(editor, getPos)));
  let shown: string | null = null;
  const show = (node: PMNode) => {
    const now = (node.attrs.language as string | null) ?? "";
    // An opening line in a form of its own is left alone.
    language.disabled = !readInfo(node.attrs.info, node.attrs.language);
    if (now === shown) return;
    shown = now;
    language.textContent = `${labelOf(now)} ▾`;
  };
  return { dom, show };
}

/** The drawing above a figure's source. While the source has a mistake, the last good drawing stays. */
class FigureArea {
  dom = el("div", "fig-area");
  private box = el("div", "fig-box");
  private img = el("img", "");
  private problem = el("div", "fig-problem");
  private source: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private turn = 0;
  private theme = figureTheme.get().theme;
  private unsubscribe: () => void;
  private remove: () => void;
  private width = "";
  private natural = 0;

  constructor(
    private language: string,
    editor: Editor,
    getPos: GetPos,
    resize: (width: string) => void,
  ) {
    const edit = () => {
      const pos = getPos();
      if (pos !== undefined) figureHandlers.edit(editor, pos);
    };
    this.remove = () => removeBlock(editor, getPos);
    const bar = el("div", "fig-bar");
    bar.append(button("Edit", "Change this figure", edit), ...sizeButtons(resize), button("Delete", "Remove the figure. ⌘Z brings it back.", this.remove));
    this.dom.contentEditable = "false";
    this.img.draggable = false;
    this.img.addEventListener("click", edit);
    this.problem.setAttribute("role", "status");
    this.box.append(this.img, resizeHandle(this.box, resize), bar);
    this.dom.append(this.box, this.problem);
    this.box.hidden = true;
    this.unsubscribe = figureTheme.subscribe(() => {
      if (figureTheme.get().theme === this.theme) return;
      this.theme = figureTheme.get().theme;
      void this.draw();
    });
  }

  show(source: string, width: string, caption: string) {
    this.img.alt = caption || "Diagram";
    this.width = cssWidth(width);
    this.size();
    if (source === this.source) return;
    const first = this.source === null;
    this.source = source;
    clearTimeout(this.timer);
    if (first) void this.draw();
    else this.timer = setTimeout(() => void this.draw(), 250);
  }

  private size() {
    setWidth(this.box, this.width || (this.natural ? `${this.natural}px` : ""));
  }

  private async draw() {
    const turn = ++this.turn;
    try {
      const { svg, width } = await drawFigure(this.language, this.source ?? "", this.theme);
      if (turn !== this.turn) return;
      this.natural = width;
      this.img.src = svgUrl(svg);
      this.box.hidden = false;
      this.problem.textContent = "";
      this.dom.classList.remove("fig-stale");
      this.size();
    } catch (err) {
      if (turn !== this.turn) return;
      const at = err instanceof FigureError && err.line ? `Line ${err.line}: ` : "";
      this.problem.textContent = `${at}${(err as Error).message}`;
      // With nothing drawn there is no toolbar to delete it from.
      if (this.box.hidden) this.problem.append(" ", button("Delete figure", "Remove the figure. ⌘Z brings it back.", this.remove));
      this.dom.classList.add("fig-stale");
    }
  }

  destroy() {
    this.turn++;
    clearTimeout(this.timer);
    this.unsubscribe();
  }
}

export const FigureCode = CodeBlock.extend({
  // The arrow keys go into the code from the text around it.
  addProseMirrorPlugins() {
    const enter = (key: string): [dir: 1 | -1, at: "up" | "down" | "left" | "right"] | null =>
      key === "ArrowUp" ? [-1, "up"] : key === "ArrowDown" ? [1, "down"] : key === "ArrowLeft" ? [-1, "left"] : key === "ArrowRight" ? [1, "right"] : null;
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        props: {
          handleKeyDown: (view, e) => {
            const way = e.shiftKey || e.metaKey || e.altKey || e.ctrlKey ? null : enter(e.key);
            const { $head, empty } = view.state.selection;
            if (!way || !empty || !$head.depth || !view.endOfTextblock(way[1])) return false;
            const next = Selection.findFrom(view.state.doc.resolve(way[0] < 0 ? $head.before() : $head.after()), way[0]);
            if (next?.$head.parent.type.name !== "codeBlock") return false;
            view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
  addNodeView() {
    return ({ node, editor, getPos, decorations }) => new CodeView(node, editor, getPos, decorations as Decoration[]);
  },
});

// ------------------------------------------------------------------ table captions

/** `: Caption {#tbl:x}` beside a table. Its words are ordinary text; the prefix and label are attributes. */
export const TableCaption = Node.create({
  name: "tableCaption",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({
    pandocAttrs: { default: null, parseHTML: (e) => e.getAttribute("data-pandoc-attrs"), renderHTML: (a) => (a.pandocAttrs ? { "data-pandoc-attrs": a.pandocAttrs } : {}) },
    prefix: { default: null, parseHTML: (e) => e.getAttribute("data-prefix"), renderHTML: (a) => (a.prefix ? { "data-prefix": a.prefix } : {}) },
  }),
  parseHTML: () => [{ tag: "div[data-table-caption]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-table-caption": "" }), 0],
  addNodeView() {
    return ({ node, editor, getPos, decorations }) => {
      const dom = el("div", "cap tbl-cap");
      const number = el("span", "cap-number");
      const contentDOM = el("span", "cap-text");
      const tools = el("span", "cap-tools");
      const label = labelChip(editor, getPos);
      tools.append(label.chip, suggest(editor, getPos));
      number.contentEditable = tools.contentEditable = "false";
      dom.append(number, contentDOM, tools);
      const show = (n: PMNode, decos: readonly Decoration[]) => {
        const spec = numberSpec(decos);
        const empty = !n.content.size;
        number.textContent = spec.orphan ? "No table beside this caption:" : spec.name + (spec.name && !empty ? ":" : "");
        dom.classList.toggle("cap-orphan", spec.orphan);
        dom.classList.toggle("cap-empty", empty);
        label.show(parseAttrs(n.attrs.pandocAttrs).id, spec);
      };
      show(node, decorations as Decoration[]);
      return {
        dom,
        contentDOM,
        update: (n, decos) => {
          if (n.type !== node.type) return false;
          show(n, decos as Decoration[]);
          return true;
        },
        stopEvent: (e) => tools.contains(e.target as HTMLElement),
        ignoreMutation: (m) => m.type !== "selection" && !contentDOM.contains(m.target),
      };
    };
  },
  addInputRules() {
    // Typing `: ` beside a table without a caption starts one.
    return [
      new InputRule({
        find: /^(?::|[Tt]able:) $/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.name !== "paragraph") return null;
          const beside = [state.doc.resolve($from.before()).nodeBefore, state.doc.resolve($from.after()).nodeAfter];
          const free = crossRefIndex(state).targets.some((t) => t.node === "table" && beside.includes(state.doc.nodeAt(t.pos)));
          if (!free) return null;
          state.tr.delete(range.from, range.to).setNodeMarkup($from.before(), this.type);
          return undefined;
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    const here = () => {
      const { $from, empty } = this.editor.state.selection;
      return $from.parent.type.name === this.name ? { $from, empty } : null;
    };
    return {
      // One line: Enter goes on to the text after it.
      Enter: () => {
        const at = here();
        if (!at) return false;
        leaveFigure(this.editor, () => at.$from.before());
        return true;
      },
      Backspace: () => {
        const at = here();
        if (!at || !at.empty || at.$from.parentOffset) return false;
        if (at.$from.parent.content.size) return true;
        const { tr } = this.editor.state;
        tr.delete(at.$from.before(), at.$from.after());
        this.editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at.$from.before(), tr.doc.content.size)), -1)));
        return true;
      },
    };
  },
});
