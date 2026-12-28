// Marks figures whose text or table has changed since they were drawn, and offers a chart for a table of numbers.
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { isChartable } from "../../shared/chart/table";
import { readTable } from "../lib/studio/basis";

export interface FigureFlag {
  /** Position of the figure. */
  pos: number;
  /** What it was drawn from: “text” or “table”. */
  from: string;
  gone: boolean;
}

/** What the buttons do. The app fills these in. */
export const flagHandlers = {
  update: (_editor: Editor, _pos: number) => {},
  keep: (_editor: Editor, _pos: number) => {},
  chart: (_editor: Editor, _tablePos: number) => {},
};

const key = new PluginKey<DecorationSet>("figureFlags");

const nameOf = (f: FigureFlag) => `flag:${f.from}:${f.gone}`;

export function setFlags(editor: Editor, flags: FigureFlag[]) {
  // They move with the text by themselves, but go when their figure is replaced: look at what's there.
  const { doc } = editor.state;
  const wanted = flags.map((f) => `${f.pos + doc.nodeAt(f.pos)!.nodeSize} ${nameOf(f)}`);
  const shown = (key.getState(editor.state) ?? DecorationSet.empty).find().map((d) => `${d.from} ${d.spec.key}`);
  if (wanted.sort().join() === shown.sort().join()) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, flags).setMeta("addToHistory", false));
}

function press(text: string, title: string, run: () => void, cls = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = text;
  b.title = title;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", run);
  return b;
}

function flagWidget(editor: Editor, flag: FigureFlag) {
  return (_view: unknown, getPos: () => number | undefined) => {
    const dom = document.createElement("div");
    dom.className = "figure-flag";
    dom.contentEditable = "false";
    dom.setAttribute("role", "status");
    const at = (run: (editor: Editor, pos: number) => void) => () => {
      const end = getPos();
      const node = end === undefined ? null : editor.state.doc.resolve(end).nodeBefore;
      if (end !== undefined && node) run(editor, end - node.nodeSize);
    };
    const words = document.createElement("span");
    words.textContent = flag.gone ? `The ${flag.from} this figure was drawn from is gone.` : `The ${flag.from} this figure was drawn from has changed.`;
    dom.append(words);
    if (!flag.gone) dom.append(press("Update…", "See the figure brought up to date before you decide", at((e, p) => flagHandlers.update(e, p)), "flag-main"));
    dom.append(press("Keep as it is", "The figure is still right", at((e, p) => flagHandlers.keep(e, p))));
    return dom;
  };
}

function chartButton(editor: Editor, state: EditorState): Decoration[] {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const table = $from.node(d);
    if (table.type.name !== "table") continue;
    if (!isChartable(readTable(table))) return [];
    const pos = $from.before(d);
    const make = (_view: unknown, getPos: () => number | undefined) => {
      const b = press("Draw a chart", "Design a chart from this table's numbers", () => {
        const end = getPos();
        const node = end === undefined ? null : editor.state.doc.resolve(end).nodeBefore;
        if (end !== undefined && node?.type.name === "table") flagHandlers.chart(editor, end - node.nodeSize);
      }, "add-caption chart-table");
      b.contentEditable = "false";
      return b;
    };
    return [Decoration.widget(pos + table.nodeSize, make, { side: -1, key: "chart-table", ignoreSelection: true })];
  }
  return [];
}

export const FigureFlags = Extension.create({
  name: "figureFlags",
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const flags = tr.getMeta(key) as FigureFlag[] | undefined;
            if (!flags) return tr.docChanged ? set.map(tr.mapping, tr.doc) : set;
            return DecorationSet.create(
              tr.doc,
              flags.flatMap((f) => {
                const node = tr.doc.nodeAt(f.pos);
                return node ? [Decoration.widget(f.pos + node.nodeSize, flagWidget(editor, f), { side: -1, key: nameOf(f), ignoreSelection: true })] : [];
              }),
            );
          },
        },
        props: {
          decorations: (state) => (key.getState(state) ?? DecorationSet.empty).add(state.doc, chartButton(editor, state)),
        },
      }),
    ];
  },
});
