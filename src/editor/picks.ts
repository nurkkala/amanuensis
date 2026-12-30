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
}
const NONE: PickState = { picks: [], anchor: -1, apart: false };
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
  view.dispatch(tr.setMeta(key, { picks, anchor, apart: picks.length > 0 && !whole }));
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

export function deletePicked(editor: Editor) {
  const { tr } = editor.state;
  for (const b of picked(editor.state).apart.reverse()) tr.delete(b.from, b.to);
  editor.view.dispatch(tr);
  editor.view.focus();
}

export const Picks = Extension.create({
  name: "picks",
  priority: 1000,
  addProseMirrorPlugins() {
    const { editor } = this;
    const copy = (e: ClipboardEvent, cut: boolean) => {
      const { apart } = picked(editor.state);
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
            const { apart } = picked(state);
            return apart.length ? DecorationSet.create(state.doc, apart.map((b) => Decoration.node(b.from, b.to, { class: "picked" }))) : null;
          },
          handleKeyDown: (_view, e) => {
            if (!picked(editor.state).apart.length) return false;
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
