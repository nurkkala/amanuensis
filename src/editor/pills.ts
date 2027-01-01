// The numbered pill to the left of each heading. Clicking it selects the whole section.
import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { describePart, type Level } from "../../shared/curriculum";
import { headingLabels } from "../lib/numbering";
import { sectionHint, sectionTone } from "../../shared/sectionRoles";
import { parseAttrs } from "../lib/pandoc";
import { pickSection } from "./picks";

type HeadingPill = { pos: number; write: string; tone: ReturnType<typeof sectionTone>; hint: string };
const key = new PluginKey<ReturnType<typeof decorate>>("amanuensis-pills");

/** Reuse Write's numbering when following the cursor in Contents and the status bar. */
export function pillHeadings(state: EditorState) {
  return key.getState(state)?.headings ?? [];
}
let parts: Level[] | null = null;

/** Number the headings again, when the kind of writing or the levels change. `levels`: see partLevels. */
export function refreshPills(editor: Editor, levels: Level[] | null) {
  parts = levels;
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta("addToHistory", false));
}

function pill(editor: Editor, { write: label, tone, hint }: HeadingPill) {
  return (_view: unknown, getPos: () => number | undefined) => {
    const b = document.createElement("button");
    b.type = "button";
    b.tabIndex = -1;
    b.className = "section-pill";
    b.appendChild(document.createElement("span")).textContent = label;
    b.dataset.sectionTone = tone;
    b.title =
      hint +
      "\nRight-click to change the heading role\nClick to select this whole section\n⇧-click to select up to here\n⌘-click to add or remove it";
    b.setAttribute("aria-label", `Select section ${describePart(label)}`);
    b.contentEditable = "false";
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      const at = getPos();
      if (at !== undefined)
        pickSection(editor, editor.state.doc.resolve(at).before(1), {
          shift: e.shiftKey,
          add: e.metaKey || e.ctrlKey,
        });
    });
    return b;
  };
}

function decorate(editor: Editor, doc: PMNode) {
  const pills: Decoration[] = [];
  const headings: HeadingPill[] = [];
  for (const { pos, write, print } of headingLabels(doc, parts)) {
    const node = doc.nodeAt(pos)!;
    const raw = node.attrs.pandocAttrs;
    const attrs = parseAttrs(raw);
    const heading: HeadingPill = {
      pos,
      write,
      tone: sectionTone(attrs),
      hint: sectionHint(describePart(write), attrs),
    };
    headings.push(heading);
    pills.push(
      Decoration.widget(pos + 1, pill(editor, heading), {
        side: -1,
        key: JSON.stringify([write, raw]),
        ignoreSelection: true,
      }),
    );
    if (print) pills.push(Decoration.node(pos, pos + node.nodeSize, { "data-print-prefix": print }));
  }
  return { headings, decorations: DecorationSet.create(doc, pills) };
}

export const Pills = Extension.create({
  name: "pills",
  addKeyboardShortcuts() {
    return {
      "Shift-F10": () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== "heading") return false;
        const pos = $from.before();
        void import("../components/SectionRole").then((m) => m.editSectionRole(this.editor, pos));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin<ReturnType<typeof decorate>>({
        key,
        state: {
          init: (_config, state) => decorate(editor, state.doc),
          apply: (tr, prev, _old, state) =>
            tr.docChanged || tr.getMeta(key) ? decorate(editor, state.doc) : prev,
        },
        props: {
          decorations: (state) => key.getState(state)?.decorations,
          handleDOMEvents: {
            contextmenu(view, event) {
              const heading = event.target instanceof Element && event.target.closest("h1,h2,h3,h4,h5,h6");
              if (!heading || !view.editable) return false;
              const pos = view.posAtDOM(heading, 0) - 1;
              if (view.state.doc.nodeAt(pos)?.type.name !== "heading") return false;
              event.preventDefault();
              void import("../components/SectionRole").then((m) => m.editSectionRole(editor, pos));
              return true;
            },
          },
        },
      }),
    ];
  },
});
