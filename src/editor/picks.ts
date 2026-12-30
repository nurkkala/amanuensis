// Whole paragraphs, selected by clicking beside them. Neighbors become an ordinary selection; paragraphs with
// others between them can't be one, so they are kept here and shaded.
import { Extension, type Editor } from "@tiptap/core";
import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

interface PickState {
  /** Indices of blocks at the top of the document, in order. */
  picks: number[];
  /** The one clicked last, where a ⇧-click starts from. */
  anchor: number;
  /** They aren't covered by the ordinary selection. */
  apart: boolean;
  /** A section picked by its number, whole: it can end with a figure or a note, which text can't be selected into. */
  section: { from: number; to: number } | null;
}
const NONE: PickState = { picks: [], anchor: -1, apart: false, section: null };
const key = new PluginKey<PickState>("amanuensis-picks");

export interface Block {
  index: number;
  node: PMNode;
  from: number;
  to: number;
}

function blocksAt(doc: PMNode, indices: number[]): Block[] {
  const want = new Set(indices);
  const out: Block[] = [];
  doc.forEach((node, from, index) => want.has(index) && out.push({ index, node, from, to: from + node.nodeSize }));
  return out;
}

/** The section that was picked by its number, if one is. */
export const pickedSection = (state: EditorState) => key.getState(state)?.section ?? null;

/** What is picked, and which of it only this knows about because it isn't in one piece. */
export function picked(state: EditorState): { picks: number[]; apart: Block[]; anchor: number } {
  const s = key.getState(state) ?? NONE;
  return { picks: s.picks, anchor: s.anchor, apart: s.apart ? blocksAt(state.doc, s.picks) : [] };
}

/** An ordinary selection of exactly these blocks, if there can be one. */
function selectionOf(doc: PMNode, blocks: Block[]): Selection | null {
  const [first, last] = [blocks[0], blocks[blocks.length - 1]];
  if (!first || last.index - first.index !== blocks.length - 1) return null;
  if (blocks.length === 1 && first.node.isAtom) return NodeSelection.isSelectable(first.node) ? NodeSelection.create(doc, first.from) : null;
  const s = TextSelection.between(doc.resolve(first.from + 1), doc.resolve(last.to - 1));
  return !s.empty && s.$from.index(0) === first.index && s.$to.index(0) === last.index ? s : null;
}

export function setPicks(editor: Editor, indices: number[], anchor = -1) {
  const { state, view } = editor;
  const picks = [...new Set(indices)].filter((i) => i >= 0 && i < state.doc.childCount).sort((a, b) => a - b);
  const blocks = blocksAt(state.doc, picks);
  const whole = selectionOf(state.doc, blocks);
  const at = blocks.find((b) => b.index === anchor) ?? blocks[blocks.length - 1];
  const { tr } = state;
  tr.setSelection(whole ?? TextSelection.near(state.doc.resolve(at ? Math.min(at.from + 1, state.doc.content.size) : state.selection.to), -1));
  view.dispatch(tr.setMeta(key, { picks, anchor, apart: picks.length > 0 && !whole, section: null }));
  view.focus();
}

/** A click beside a block: on its own, with ⇧ for a run, or with ⌘ to add it or take it away. */
export function clickPick(editor: Editor, index: number, how: { shift: boolean; add: boolean }) {
  const { state } = editor;
  let { picks, anchor } = picked(state);
  if (!picks.length && !state.selection.empty) {
    // Go on from what was selected by dragging.
    const [a, b] = [state.selection.$from.index(0), state.selection.$to.index(0)];
    picks = Array.from({ length: b - a + 1 }, (_, i) => a + i);
    anchor = a;
  }
  if (how.shift && picks.length) {
    const from = anchor >= 0 ? anchor : picks[0];
    const run = Array.from({ length: Math.abs(index - from) + 1 }, (_, i) => Math.min(index, from) + i);
    return setPicks(editor, how.add ? [...picks, ...run] : run, from);
  }
  if (how.add) return setPicks(editor, picks.includes(index) ? picks.filter((i) => i !== index) : [...picks, index], index);
  // A second click on the only one lets it go.
  setPicks(editor, picks.length === 1 && picks[0] === index ? [] : [index], index);
}

/** The blocks of the section with its heading at `pos`, subsections included. */
export function sectionBlocks(doc: PMNode, pos: number): number[] {
  const first = doc.resolve(pos).index(0);
  const level = doc.child(first).attrs.level as number;
  let end = first + 1;
  while (end < doc.childCount && !(doc.child(end).type.name === "heading" && (doc.child(end).attrs.level as number) <= level)) end++;
  return Array.from({ length: end - first }, (_, i) => first + i);
}

/** A click on a section's number: the section on its own, with ⇧ everything up to it, or with ⌘ to add it or take it away. */
export function pickSection(editor: Editor, pos: number, how: { shift: boolean; add: boolean }) {
  const { state, view } = editor;
  const own = sectionBlocks(state.doc, pos);
  const { picks, anchor } = picked(state);
  if (how.add && picks.length) {
    const there = own.every((i) => picks.includes(i));
    return setPicks(editor, there ? picks.filter((i) => !own.includes(i)) : [...picks, ...own], own[0]);
  }
  if (how.shift && picks.length) {
    const from = anchor >= 0 ? anchor : picks[0];
    const [a, b] = [Math.min(from, own[0]), Math.max(from, own[own.length - 1])];
    return setPicks(editor, Array.from({ length: b - a + 1 }, (_, i) => a + i), from);
  }
  // A second click lets it go.
  if (pickedSection(state)?.from === pos) return setPicks(editor, [], own[0]);
  const last = blocksAt(state.doc, own).at(-1)!;
  const start = state.doc.resolve(pos + 1);
  const end = TextSelection.findFrom(state.doc.resolve(last.to), -1, true);
  const tr = state.tr.setSelection(end && end.to > start.pos ? TextSelection.create(state.doc, start.pos, end.to) : TextSelection.create(state.doc, start.pos));
  view.dispatch(tr.setMeta(key, { picks: own, anchor: own[0], apart: false, section: { from: pos, to: last.to } }));
  view.focus();
}

/** Pick these blocks from outside the text: they are shaded, and the author stays where they are. */
export function tickBlocks(editor: Editor, indices: number[]) {
  const { state, view } = editor;
  const picks = [...new Set(indices)].sort((a, b) => a - b);
  const first = blocksAt(state.doc, picks.slice(0, 1))[0];
  const { tr } = state;
  if (first) tr.setSelection(TextSelection.near(state.doc.resolve(first.from + (first.node.isAtom ? 0 : 1))));
  view.dispatch(tr.setMeta(key, { picks, anchor: picks[0] ?? -1, apart: picks.length > 0, section: null }));
}

/** What is picked, with neighbors joined into one range, when it has whole sections in it. */
export function pickedRuns(state: EditorState): { from: number; to: number }[] {
  const blocks = blocksAt(state.doc, picked(state).picks);
  if (!blocks.some((b) => b.node.type.name === "heading")) return [];
  const runs: { from: number; to: number }[] = [];
  for (const b of blocks) {
    const last = runs.at(-1);
    if (last?.to === b.from) last.to = b.to;
    else runs.push({ from: b.from, to: b.to });
  }
  return runs;
}

/** The picked blocks that need more than the ordinary selection to copy or delete. */
const wholeBlocks = (state: EditorState): Block[] => (pickedSection(state) ? blocksAt(state.doc, picked(state).picks) : picked(state).apart);

export function deletePicked(editor: Editor) {
  const { tr } = editor.state;
  for (const b of wholeBlocks(editor.state).reverse()) tr.delete(b.from, b.to);
  editor.view.dispatch(tr);
  editor.view.focus();
}

export const Picks = Extension.create({
  name: "picks",
  priority: 1000,
  addProseMirrorPlugins() {
    const { editor } = this;
    const copy = (e: ClipboardEvent, cut: boolean) => {
      const apart = wholeBlocks(editor.state);
      if (!apart.length || !e.clipboardData) return false;
      const { dom, text } = editor.view.serializeForClipboard(new Slice(Fragment.fromArray(apart.map((b) => b.node)), 0, 0));
      e.clipboardData.setData("text/html", dom.innerHTML);
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
      if (cut) deletePicked(editor);
      return true;
    };
    return [
      new Plugin<PickState>({
        key,
        state: {
          init: () => NONE,
          apply: (tr, prev) => (tr.getMeta(key) as PickState | undefined) ?? (prev.picks.length && (tr.docChanged || tr.selectionSet) ? NONE : prev),
        },
        props: {
          decorations: (state) => {
            const apart = wholeBlocks(state);
            return apart.length ? DecorationSet.create(state.doc, apart.map((b) => Decoration.node(b.from, b.to, { class: "picked" }))) : null;
          },
          handleKeyDown: (_view, e) => {
            if (!wholeBlocks(editor.state).length) return false;
            if (e.key === "Escape") setPicks(editor, []);
            else if (e.key === "Backspace" || e.key === "Delete") deletePicked(editor);
            else return false;
            return true;
          },
          handleDOMEvents: { copy: (_v, e) => copy(e, false), cut: (_v, e) => copy(e, true) },
        },
      }),
    ];
  },
});
