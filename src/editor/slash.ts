import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { createStore } from "../lib/store";

export interface SlashItem {
  id: string;
  title: string;
  hint: string;
  group: "Write" | "Insert" | "Amanuensis";
  keywords: string;
  run: (editor: Editor, range: Range) => void;
}

export const slashState = createStore<{
  open: boolean;
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  pick: ((item: SlashItem) => void) | null;
}>({ open: false, items: [], index: 0, rect: null, pick: null });

/** Hooks the app fills in, so the menu can open dialogs and call the Amanuensis. */
export const slashActions = {
  equation: (_editor: Editor) => {},
  citation: (_editor: Editor) => {},
  image: (_editor: Editor) => {},
  ask: (_editor: Editor) => {},
  continueWriting: (_editor: Editor) => {},
  research: (_editor: Editor) => {},
};

const ITEMS: SlashItem[] = [
  { id: "h1", group: "Write", title: "Heading 1", hint: "Section title", keywords: "title h1", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 1 }).run() },
  { id: "h2", group: "Write", title: "Heading 2", hint: "Subsection", keywords: "h2 subtitle", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 2 }).run() },
  { id: "h3", group: "Write", title: "Heading 3", hint: "Sub-subsection", keywords: "h3", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 3 }).run() },
  { id: "ul", group: "Write", title: "Bulleted list", hint: "Unordered points", keywords: "bullet list ul", run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { id: "ol", group: "Write", title: "Numbered list", hint: "Steps, procedures", keywords: "ordered numbered steps ol", run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { id: "task", group: "Write", title: "Checklist", hint: "Tasks with checkboxes", keywords: "todo task check", run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { id: "quote", group: "Write", title: "Quotation", hint: "Block quote", keywords: "blockquote quote", run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { id: "code", group: "Insert", title: "Code block", hint: "Syntax-highlighted", keywords: "code snippet program", run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { id: "eq", group: "Insert", title: "Equation", hint: "Display math (LaTeX)", keywords: "math latex equation formula katex", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.equation(e); } },
  { id: "imath", group: "Insert", title: "Inline math", hint: "Type $x^2$ in text", keywords: "math inline latex", run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: "inlineMath", attrs: { latex: "x" } }).run() },
  { id: "table", group: "Insert", title: "Table", hint: "3 × 3 with header", keywords: "table grid", run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "cite", group: "Insert", title: "Citation", hint: "Cite a reference", keywords: "cite reference bibliography source", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.citation(e); } },
  { id: "img", group: "Insert", title: "Image", hint: "From a URL", keywords: "image figure picture", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.image(e); } },
  { id: "hr", group: "Insert", title: "Divider", hint: "Horizontal rule", keywords: "hr divider line rule", run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { id: "continue", group: "Amanuensis", title: "Continue writing", hint: "Draft what comes next", keywords: "ai continue write draft next", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.continueWriting(e); } },
  { id: "ask", group: "Amanuensis", title: "Ask the Amanuensis…", hint: "Write, draft or explain anything", keywords: "ai ask prompt draft generate", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.ask(e); } },
  { id: "research", group: "Amanuensis", title: "Research this paragraph", hint: "Find evidence on the web", keywords: "ai research sources evidence web", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.research(e); } },
];

function filter(query: string) {
  const q = query.toLowerCase().trim();
  if (!q) return ITEMS;
  return ITEMS.filter((i) => i.title.toLowerCase().includes(q) || i.keywords.includes(q));
}

export const SlashCommands = Extension.create({
  name: "slashCommands",
  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem, SlashItem>({
        pluginKey: new PluginKey("slash"),
        editor: this.editor,
        char: "/",
        startOfLine: false,
        allowedPrefixes: [" ", "\u00a0"],
        items: ({ query }) => filter(query),
        command: ({ editor, range, props }) => props.run(editor, range),
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          return $from.parent.type.name !== "codeBlock";
        },
        render: () => ({
          onStart: (props) =>
            slashState.set({ open: props.items.length > 0, items: props.items, index: 0, rect: props.clientRect?.() ?? null, pick: (i) => props.command(i) }),
          onUpdate: (props) =>
            slashState.set({ open: props.items.length > 0, items: props.items, index: 0, rect: props.clientRect?.() ?? null, pick: (i) => props.command(i) }),
          onExit: () => slashState.set({ open: false, items: [], pick: null }),
          onKeyDown: ({ event }) => {
            const s = slashState.get();
            if (!s.open) return false;
            if (event.key === "ArrowDown") {
              slashState.set({ index: (s.index + 1) % s.items.length });
              return true;
            }
            if (event.key === "ArrowUp") {
              slashState.set({ index: (s.index - 1 + s.items.length) % s.items.length });
              return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              const item = s.items[s.index];
              if (item) s.pick?.(item);
              return true;
            }
            if (event.key === "Escape") {
              slashState.set({ open: false });
              return true;
            }
            return false;
          },
        }),
      }),
    ];
  },
});
