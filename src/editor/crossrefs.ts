// Finds everything that can be numbered or referred to, keeps the numbers live, and changes labels.
import { activityOf,assessmentOf, isLevel, levelName } from "../../shared/curriculum";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { figureLanguage } from "../../shared/figures";
import { getKv, readInfo, writeInfo } from "../lib/codeinfo";
import { autoId, emptyIndex, kindOf, lookup, makeLabel, targetName, type CrossRefIndex, type Kind, type Target } from "../lib/crossref";
import { formatAttrs, parseAttrs } from "../lib/pandoc";
import { isRawTable, pairCaptions } from "./markdown/manager";
import { atomSource } from "./markdown/serialize";

/** Only this exact form is an equation's label in an export. */
const EQ_ATTRS = /^\{#(eq:[^\s}]+)\}$/;
const EQ_IN_TEXT = /^\s*\{#(eq:[^\s}]+)\}/;

/** Text of a caption or heading as Pandoc would read it out: no footnotes, equations as TeX. */
const wordsOf = (node: PMNode) =>
  node.textBetween(0, node.content.size, " ", (leaf) => {
    if (leaf.type.name === "footnoteRef") return "";
    if (leaf.type.name === "inlineMath") return String(leaf.attrs.latex);
    return leaf.type.name === "hardBreak" ? " " : (atomSource(leaf.type.name, leaf.attrs) ?? "");
  });

const firstCells = (table: PMNode) => (table.type.name === "table" ? (table.firstChild?.children ?? []).map((c) => c.textContent.trim()).filter(Boolean).join(", ") : "");

interface Placed {
  node: PMNode;
  pos: number;
}

/** The captions among a node's children, by the table they belong to. `at` is the position before the node. */
function tableCaptions(parent: PMNode, at: number): Map<PMNode, Placed> {
  const blocks: Placed[] = [];
  let any = false;
  parent.forEach((node, offset) => {
    any ||= node.type.name === "tableCaption";
    if (node.type.name !== "paragraph" || node.content.size) blocks.push({ node, pos: at + 1 + offset });
  });
  if (!any) return new Map();
  const isTable = ({ node }: Placed) => node.type.name === "table" || (node.type.name === "rawBlock" && isRawTable(node.textContent));
  return new Map(pairCaptions(blocks, isTable, ({ node }) => node.type.name === "tableCaption").map(([c, t]) => [blocks[t].node, blocks[c]]));
}

/** Number everything the way server/export/assets/crossref.lua does. */
export function buildIndex(doc: PMNode, numberSections = false): CrossRefIndex {
  const index = emptyIndex();
  const count: Record<Kind, number> = { fig: 0, tbl: 0, eq: 0, lst: 0, sec: 0 };
  const notes = new Map<string, Placed>();
  const visited = new Set<PMNode>();
  const usedIds = new Set<string>();
  const counters: number[] = [];
  let top = 7;
  doc.descendants((node, pos) => {
    if (node.type.name === "footnoteDef" && !notes.has(node.attrs.label)) notes.set(node.attrs.label, { node, pos });
    if (node.type.name === "heading") top = Math.min(top, node.attrs.level);
    return !node.isTextblock;
  });

  const add = (kind: Kind, id: string, counts: boolean, title: string, pos: number, node: string, extra: Partial<Target> = {}) => {
    const usable = kindOf(id) === kind;
    const target: Target = { kind, id: usable ? id : null, number: counts ? String(++count[kind]) : null, title: title.trim(), pos, node, ...extra };
    if (usable && index.labels.has(id)) target.duplicate = true;
    else if (usable) index.labels.set(id, target);
    index.targets.push(target);
  };

  const heading = (n: PMNode, pos: number) => {
    const attrs = parseAttrs(n.attrs.pandocAttrs);
    const title = wordsOf(n).trim();
    const anchor = attrs.id || autoId(title, usedIds);
    usedIds.add(anchor);
    let number: string | null = null;
    if (numberSections && !attrs.classes.includes("unnumbered")) {
      const level = n.attrs.level - top + 1;
      for (let i = 0; i < level; i++) counters[i] ??= 0;
      counters[level - 1]++;
      counters.length = level;
      number = counters.join(".");
    }
    add("sec", attrs.id, false, title, pos, "heading", { anchor, number });
    if (!index.anchors.has(anchor)) index.anchors.set(anchor, index.targets.at(-1)!);
  };

  const visit = (n: PMNode, pos: number, parent: PMNode, inCell: boolean, inNote: boolean, captions: Map<PMNode, Placed>) => {
    const name = n.type.name;
    const text = name === "rawBlock" ? n.textContent : "";
    if (name === "heading") heading(n, pos);
    else if (name === "image" || (name === "inlineImage" && parent.childCount === 1 && !inCell)) {
      const { id } = parseAttrs(n.attrs.pandocAttrs);
      const alt = String(n.attrs.alt ?? "");
      add("fig", id, !!alt.trim() || kindOf(id) === "fig", alt, pos, name);
    } else if (name === "codeBlock") {
      const info = readInfo(n.attrs.info, n.attrs.language);
      if (info) {
        const kind: Kind = figureLanguage(info.classes) ? "fig" : "lst";
        const caption = getKv(info, "caption");
        add(kind, info.id, !!caption.trim() || kindOf(info.id) === kind, caption, pos, name);
      }
    } else if (name === "table" || (text && isRawTable(text))) {
      const caption = captions.get(n);
      const id = caption ? parseAttrs(caption.node.attrs.pandocAttrs).id : "";
      const words = caption ? wordsOf(caption.node).trim() : "";
      add("tbl", id, !!words || kindOf(id) === "tbl", words || firstCells(n), caption?.pos ?? pos, caption ? "tableCaption" : name);
    } else if (text) {
      const html = /^\s*<(table|figure)\b([^>]*)>/i.exec(text);
      if (html) {
        const kind: Kind = html[1].toLowerCase() === "table" ? "tbl" : "fig";
        const words = (/<(caption|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(text)?.[2] ?? "").replace(/<[^>]*>/g, "").trim();
        const id = /\bid\s*=\s*["']?([^\s"'>]+)/i.exec(html[2])?.[1] ?? "";
        if (words || kindOf(id) === kind) add(kind, id, true, words, pos, name);
      }
    } else if (name === "blockMath") {
      const id = EQ_ATTRS.exec(n.attrs.pandocAttrs ?? "")?.[1] ?? "";
      add("eq", id, !!id, n.attrs.latex, pos, name);
    } else if (name === "footnoteRef" && !inNote) {
      // A note's contents count where the note is referred to.
      const note = notes.get(n.attrs.label);
      if (note) {
        // Referred to twice, a note appears twice, so what's in it uses up numbers twice.
        const { length } = index.targets;
        inside(note.node, note.pos, true);
        if (visited.has(note.node)) index.targets.length = length;
        visited.add(note.node);
      }
    }
    if (name !== "footnoteDef" && !n.isLeaf) inside(n, pos, inNote);
  };

  const inside = (parent: PMNode, at: number, inNote: boolean, inCell = false) => {
    const captions = parent.isTextblock ? new Map<PMNode, Placed>() : tableCaptions(parent, at);
    const cell = inCell || /^table(Cell|Header)$/.test(parent.type.name);
    parent.forEach((n, offset, i) => {
      const pos = at + 1 + offset;
      if (n.isTextblock && cell) return inside(n, pos, inNote, true);
      visit(n, pos, parent, inCell, inNote, captions);
      // `$$…$$ {#eq:x}` in the middle of a paragraph.
      if (n.type.name === "inlineMath" && n.attrs.display) {
        const next = parent.maybeChild(i + 1);
        const id = next?.isText ? EQ_IN_TEXT.exec(next.text!)?.[1] : null;
        if (id) add("eq", id, true, n.attrs.latex, pos, "inlineMath");
      }
    });
  };
  inside(doc, -1, false);
  return index;
}

// ------------------------------------------------------------------ keeping the numbers live

interface State {
  index: CrossRefIndex;
  numberSections: boolean;
  decorations: DecorationSet;
}

const key = new PluginKey<State>("crossRefs");

/** What a node view is told about its number, through its decoration. */
export interface NumberSpec {
  /** “Figure 3”, or "" when it isn't numbered. */
  name: string;
  id: string | null;
  duplicate: boolean;
  /** The cursor is in it. */
  active: boolean;
  /** A table caption with no table beside it. */
  orphan: boolean;
}
const NO_NUMBER: NumberSpec = { name: "", id: null, duplicate: false, active: false, orphan: false };
export const numberSpec = (decorations: readonly Decoration[]): NumberSpec => (decorations.find((d) => d.spec.crossRef)?.spec.crossRef as NumberSpec) ?? NO_NUMBER;

/** Filled in by the app: ask for the label of the thing at a position. */
export const labelHandlers = {
  edit: (_editor: Editor, _pos: number) => {},
};

/** Do they only say what level a part is? The number beside the heading shows that in curriculum material. */
const onlyLevel = (source: string) => {
  const { id, classes, kv } = parseAttrs(source);
  return !id && !kv.length && (classes.length === 1 && isLevel(classes[0]) || !!activityOf(classes)&&!classes.includes("unnumbered"));
};

/** A heading's attributes as the editor shows them: "Unit" for {.unit}, or the source if they say more. */
export function attrsInWords(source: string): string {
  const { id, classes, kv } = parseAttrs(source);
  if (id || kv.length) return source;
  const purpose = assessmentOf(classes);
  if (purpose && classes.every((c) => c === "assessment" || c === purpose)) return purpose === "unspecified" ? "Assessment" : `${purpose[0].toUpperCase()}${purpose.slice(1)} assessment`;
  if(classes.length===1&&activityOf(classes))return activityOf(classes)!;
  return classes.length === 1 && isLevel(classes[0]) ? levelName(classes[0]) : source;
}

export const crossRefIndex = (state: EditorState): CrossRefIndex => key.getState(state)?.index ?? emptyIndex();

/** Exports can number the sections; references in the text then say “Section 2”. */
export function setNumberSections(editor: Editor, on: boolean) {
  if (key.getState(editor.state)?.numberSections !== on) editor.view.dispatch(editor.state.tr.setMeta(key, { numberSections: on }).setMeta("addToHistory", false));
}

/** A button in the text that isn't part of it. */
function widget(cls: string, text: string, title: string, run: (pos: number) => void) {
  return (_view: unknown, getPos: () => number | undefined) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    b.title = title;
    b.contentEditable = "false";
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      const at = getPos();
      if (at !== undefined) run(at);
    });
    return b;
  };
}

function decorate(editor: Editor, state: EditorState, index: CrossRefIndex): DecorationSet {
  const out: Decoration[] = [];
  const { from, to, $from } = state.selection;
  const captioned = new Set<number>();
  for (const t of index.targets) {
    const node = state.doc.nodeAt(t.pos);
    if (!node) continue;
    const end = t.pos + node.nodeSize;
    if (t.node === "heading") {
      const attrs = node.attrs.pandocAttrs as string | null;
      if (!attrs) continue;
      const {classes, kv} = parseAttrs(attrs);
      // Role pills already explain these attributes. Keep duplicate-ID warnings visible.
      if (!t.duplicate && classes.includes("unnumbered") && classes.every(c=>["unnumbered","instructor"].includes(c)) &&
          kv.every(([key])=>key==="section-role") && (kv.length || classes.includes("instructor"))) continue;
      const title = t.duplicate ? "Something else already has this label. Click to change it." : "Click to change this label";
      const make = widget(`label-chip heading-label${t.duplicate ? " label-duplicate" : ""}${onlyLevel(attrs) ? " level-label" : ""}`, attrsInWords(attrs), title, (at) => labelHandlers.edit(editor, editor.state.doc.resolve(at).before()));
      out.push(Decoration.widget(end - 1, make, { side: 1, key: `label:${attrs}:${!!t.duplicate}`, ignoreSelection: true }));
    } else if (t.node === "table") {
      if ($from.pos > t.pos && $from.pos < end) out.push(Decoration.widget(end, widget("add-caption", "Add a caption", "Number this table and say what it shows", (at) => addTableCaption(editor, at)), { side: -1, key: "add-caption" }));
    } else if (!["inlineMath", "inlineImage", "rawBlock"].includes(t.node)) {
      if (t.node === "tableCaption") captioned.add(t.pos);
      const crossRef: NumberSpec = { name: t.number === null ? "" : targetName(t), id: t.id, duplicate: !!t.duplicate, active: from <= end && to >= t.pos, orphan: false };
      const attrs: Record<string, string> = t.kind === "eq" && t.number !== null ? { "data-number": `(${t.number})`, class: t.duplicate ? "label-duplicate" : "" } : {};
      out.push(Decoration.node(t.pos, end, attrs, { crossRef }));
    }
  }
  state.doc.descendants((n, pos) => {
    if (n.type.name === "tableCaption" && !captioned.has(pos)) out.push(Decoration.node(pos, pos + n.nodeSize, {}, { crossRef: { ...NO_NUMBER, orphan: true } }));
    return !n.isTextblock;
  });
  return DecorationSet.create(state.doc, out);
}

export const CrossRefs = Extension.create({
  name: "crossRefs",
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<State>({
        key,
        state: {
          init: (_config, state) => {
            const index = buildIndex(state.doc);
            return { index, numberSections: false, decorations: decorate(editor, state, index) };
          },
          apply: (tr, prev, _old, state) => {
            const meta = tr.getMeta(key) as { numberSections: boolean } | undefined;
            if (!tr.docChanged && !tr.selectionSet && !meta) return prev;
            const numberSections = meta?.numberSections ?? prev.numberSections;
            const index = tr.docChanged || meta ? buildIndex(state.doc, numberSections) : prev.index;
            return { index, numberSections, decorations: decorate(editor, state, index) };
          },
        },
        props: { decorations: (state) => key.getState(state)?.decorations },
      }),
    ];
  },
});

// ------------------------------------------------------------------ changing labels

export function idOf(node: PMNode): string {
  return node.type.name === "codeBlock" ? (readInfo(node.attrs.info, node.attrs.language)?.id ?? "") : parseAttrs(node.attrs.pandocAttrs).id;
}

function writeId(tr: Transaction, pos: number, node: PMNode, id: string) {
  if (node.type.name === "codeBlock") {
    const info = readInfo(node.attrs.info, node.attrs.language);
    if (info) tr.setNodeAttribute(pos, "info", writeInfo({ ...info, id }));
  } else if (node.type.name === "blockMath") tr.setNodeAttribute(pos, "pandocAttrs", id ? `{#${id}}` : null);
  else tr.setNodeAttribute(pos, "pandocAttrs", formatAttrs({ ...parseAttrs(node.attrs.pandocAttrs), id }));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Point every reference at a label's new name: citations, `#` links, captions and raw Markdown. */
function renameReferences(tr: Transaction, from: string, to: string) {
  const re = new RegExp(`(@\\{?)${escapeRe(from)}(?![\\p{L}\\p{N}_]|[:.#$%&+?<>~/-][\\p{L}\\p{N}_])`, "gu");
  const change = (s: string) => s.replace(re, (_, at: string) => at + to);
  const { link } = tr.doc.type.schema.marks;
  const edits: (() => void)[] = [];
  tr.doc.descendants((n, pos, parent) => {
    if (n.type.name === "citation") {
      const { key: was, source } = n.attrs as { key: string; source: string | null };
      const next = { key: was === from ? to : was, source: source && change(source) };
      if (next.key !== was || next.source !== source) edits.push(() => tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...next }));
    } else if (n.type.name === "image" || n.type.name === "inlineImage") {
      const alt = String(n.attrs.alt ?? "");
      if (change(alt) !== alt) edits.push(() => tr.setNodeAttribute(pos, "alt", change(alt)));
    } else if (n.isText) {
      const mark = link?.isInSet(n.marks);
      if (mark?.attrs.href === `#${from}`) edits.push(() => tr.addMark(pos, pos + n.nodeSize, link.create({ ...mark.attrs, href: `#${to}` })));
      if (parent?.type.name === "rawBlock" && change(n.text!) !== n.text) edits.push(() => tr.insertText(change(n.text!), pos, pos + n.nodeSize));
    }
  });
  // From the end, so that positions before each change stay right.
  for (const edit of edits.reverse()) edit();
}

/** Give the thing at a position a new label (or none), and follow it through the document. */
export function setLabel(tr: Transaction, index: CrossRefIndex, pos: number, id: string) {
  const node = tr.doc.nodeAt(pos);
  const target = index.targets.find((t) => t.pos === pos);
  if (!node || !target) return;
  if (target.kind === "tbl" && node.type.name !== "tableCaption") {
    if (id) tr.insert(pos + node.nodeSize, tr.doc.type.schema.nodes.tableCaption.create({ pandocAttrs: `{#${id}}` }));
    return;
  }
  const old = idOf(node);
  if (old === id) return;
  writeId(tr, pos, node, id);
  // References to a label used twice belong to the first thing that has it.
  if (!id || target.duplicate) return;
  if (old) renameReferences(tr, old, id);
  // `sec:methods` may have been finding the heading by the id Pandoc gives it.
  if (target.kind === "sec" && target.anchor && `sec:${target.anchor}` !== id) renameReferences(tr, `sec:${target.anchor}`, id);
}

export const labelTaken = (index: CrossRefIndex) => (id: string) => index.labels.has(id);

/** What a new label for this would be. An equation is named after its section. */
export function suggestLabel(index: CrossRefIndex, t: Target): string {
  const words = t.kind === "eq" ? ([...index.targets].reverse().find((s) => s.kind === "sec" && s.pos < t.pos)?.title ?? "") : t.title;
  return makeLabel(t.kind, words, labelTaken(index));
}

/** Refer to something at a position, giving it a label first if it needs one. False if a reference can't go there. */
export function insertReference(editor: Editor, target: Target, at = editor.state.selection.to): boolean {
  const { state } = editor;
  const index = crossRefIndex(state);
  const { citation } = state.schema.nodes;
  const $at = state.doc.resolve(at);
  if (!$at.parent.inlineContent || $at.parent.type.spec.code || !$at.parent.canReplaceWith($at.index(), $at.index(), citation)) return false;
  const { tr } = state;
  let id = target.duplicate ? null : target.id;
  // A heading's own id will do: sec:intro finds {#intro}.
  if (!id && target.kind === "sec" && idOf(state.doc.nodeAt(target.pos)!) && index.anchors.get(target.anchor!) === target) id = `sec:${target.anchor}`;
  if (!id) setLabel(tr, index, target.pos, (id = suggestLabel(index, target)));
  const pos = tr.mapping.map(at);
  const before = tr.doc.resolve(pos).nodeBefore;
  const space = before && before.type.name !== "hardBreak" && (!before.isText || /[^\s([{“‘"'—–-]$/.test(before.text!));
  tr.insert(pos, [...(space ? [state.schema.text(" ")] : []), citation.create({ key: id })]);
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** An empty caption after a table, ready to type in. `after` is the position just after the table. */
export function addTableCaption(editor: Editor, after: number) {
  editor
    .chain()
    .insertContentAt(after, { type: "tableCaption" })
    .setTextSelection(after + 1)
    .focus()
    .run();
}

/** Go to what a reference points at. False if nothing has the label. */
export function jumpToLabel(editor: Editor, id: string): boolean {
  const target = lookup(crossRefIndex(editor.state), id);
  const dom = target && (editor.view.nodeDOM(target.pos) as HTMLElement | null);
  if (!dom) return false;
  dom.scrollIntoView?.({ block: "center", behavior: "smooth" });
  dom.animate?.([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "transparent" }], { duration: 1600, easing: "ease-in" });
  return true;
}

/** Is this key one of our labels, as an export would decide it? A reference in the bibliography may be called fig:x too. */
export const isLabel = (id: string, index: CrossRefIndex, bibliography: { id: string }[]) => !!kindOf(id) && (!!lookup(index, id) || !bibliography.some((r) => r.id === id));
