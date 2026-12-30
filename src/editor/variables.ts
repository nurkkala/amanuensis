import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { figureTheme } from "../lib/figures";
import { placeholder } from "../../shared/quantities";

const key = new PluginKey<DecorationSet>("computedValues");
function decorate(doc: PMNode) {
  const expand = figureTheme.get().expand;
  if (!expand) return DecorationSet.empty;
  const marks: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.spec.code || node.marks.some((m) => m.type.name === "code")) return false;
    if (node.text?.includes("{{"))
      for (const match of node.text.matchAll(placeholder)) {
        const start = pos + match.index;
        let title = "",
          value = "",
          cls = "computed-value";
        try {
          value = expand(match[0]);
          title = "Computed value · " + value;
        } catch (e) {
          title = String(e);
          value = "?";
          cls += " invalid";
        }
        marks.push(Decoration.inline(start, start + match[0].length, { class: cls, title, "data-value": value }));
      }
    return true;
  });
  return DecorationSet.create(doc, marks);
}
// Display the result with CSS so copy, selection and serialization see only
// the author's expression. Refresh metadata-only edits outside the transaction.
export const Variables = Extension.create({
  name: "computedValues",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: { init: (_, s) => decorate(s.doc), apply: (tr, previous) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc) : previous) },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          const destroy = figureTheme.subscribe(() =>
            queueMicrotask(() => {
              if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true).setMeta("addToHistory", false));
            }),
          );
          return { destroy };
        },
      }),
    ];
  },
});
