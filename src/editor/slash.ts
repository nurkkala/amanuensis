import { levelName } from "../../shared/curriculum";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { createStore } from "../lib/store";
import { ALL_LANGUAGES, COMMON } from "./codeEditor";

export interface SlashItem {
  id: string;
  title: string;
  hint: string;
  group: "Write" | "Insert" | "Amanuensis" | "Curriculum";
  keywords: string;
  /** Only offered for these kinds of writing. */
  modes?: string[];
  run: (editor: Editor, range: Range) => void;
}

export const slashState = createStore<{
  open: boolean;
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  pick: ((item: SlashItem) => void) | null;
}>({ open: false, items: [], index: 0, rect: null, pick: null });

/** Hooks the app fills in, so the menu can open dialogs and call Amanuensis. */
export const slashActions = {
  equation: (_editor: Editor) => {},
  citation: (_editor: Editor) => {},
  image: (_editor: Editor) => {},
  diagram: (_editor: Editor) => {},
  figure: (_editor: Editor, _language?: "mermaid" | "chart" | "illustration") => {},
  suggestFigures: (_editor: Editor) => {},
  crossRef: (_editor: Editor) => {},
  ask: (_editor: Editor) => {},
  continueWriting: (_editor: Editor) => {},
  research: (_editor: Editor) => {},
  preset: (_editor: Editor, _id: string) => {},
  alignment: (_editor: Editor) => {},
  outline: (_editor: Editor) => {},
  checkDocument: (_editor: Editor) => {},
  sectionNote: (_editor: Editor) => {},
  /** The current document's kind of writing. */
  mode: (): string => "general",
  parts: (): string[] => [],
};

/** A code block in place of the slash command. With no language, the list of them opens. */
function insertCode(editor: Editor, range: Range, language: string) {
  editor.chain().focus().deleteRange(range).setNode("codeBlock", { language: language || null, info: language || null }).run();
  if (language) return;
  requestAnimationFrame(() => {
    const { $from } = editor.state.selection;
    const block = $from.parent.type.name === "codeBlock" ? editor.view.nodeDOM($from.before()) : null;
    if (block instanceof HTMLElement) block.querySelector<HTMLElement>(".code-language")?.click();
  });
}

/** `/python` and `/json` put in a block of that language. */
const codeItems = (q: string): SlashItem[] =>
  q.length < 2
    ? []
    : ALL_LANGUAGES.filter((l) => l.words.some((w) => w === q || (w.startsWith(q) && (q.length > 2 || COMMON.includes(l.name)))))
        .sort((a, b) => Number(b.words.includes(q)) - Number(a.words.includes(q)) || Number(COMMON.includes(b.name)) - Number(COMMON.includes(a.name)))
        .slice(0, 4)
        .map((l) => ({ id: `code-${l.name}`, group: "Insert", title: `${l.label} code`, hint: "Code block", keywords: "", run: (e, r) => insertCode(e, r, l.name) }));

const ITEMS: SlashItem[] = [
  { id: "h1", group: "Write", title: "Heading 1", hint: "Section title", keywords: "title h1", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 1 }).run() },
  { id: "h2", group: "Write", title: "Heading 2", hint: "Subsection", keywords: "h2 subtitle", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 2 }).run() },
  { id: "h3", group: "Write", title: "Heading 3", hint: "Sub-subsection", keywords: "h3", run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 3 }).run() },
  { id: "ul", group: "Write", title: "Bulleted list", hint: "Unordered points", keywords: "bullet list ul", run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { id: "ol", group: "Write", title: "Numbered list", hint: "Steps, procedures", keywords: "ordered numbered steps ol", run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { id: "task", group: "Write", title: "Checklist", hint: "Tasks with checkboxes", keywords: "todo task check", run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { id: "note", group: "Write", title: "Section note", hint: "Hidden note on what this section is for", keywords: "intent note purpose comment plan", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.sectionNote(e); } },
  { id: "quote", group: "Write", title: "Quotation", hint: "Block quote", keywords: "blockquote quote", run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { id: "code", group: "Insert", title: "Code block", hint: `Choose from ${ALL_LANGUAGES.length} languages`, keywords: "code snippet program language embed", run: (e, r) => insertCode(e, r, "") },
  { id: "eq", group: "Insert", title: "Equation", hint: "Display math (LaTeX)", keywords: "math latex equation formula katex", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.equation(e); } },
  { id: "imath", group: "Insert", title: "Inline math", hint: "Type $x^2$ in text", keywords: "math inline latex", run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: "inlineMath", attrs: { latex: "x" } }).run() },
  { id: "table", group: "Insert", title: "Table", hint: "3 × 3 with header", keywords: "table grid", run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "ref", group: "Insert", title: "Cross-reference", hint: "Refer to a figure, table, equation or section", keywords: "ref reference cross-reference figure table equation section label", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.crossRef(e); } },
  { id: "cite", group: "Insert", title: "Citation", hint: "Cite a reference", keywords: "cite reference bibliography source", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.citation(e); } },
  { id: "footnote", group: "Insert", title: "Footnote", hint: "A note at the end of the document", keywords: "footnote note reference", run: (e, r) => e.chain().focus().deleteRange(r).insertFootnote().run() },
  { id: "raw", group: "Insert", title: "Raw Markdown", hint: "HTML, LaTeX or any Pandoc syntax, saved as you type it", keywords: "raw html latex pandoc source markdown div comment", run: (e, r) => e.chain().focus().deleteRange(r).setNode("rawBlock").run() },
  { id: "img", group: "Insert", title: "Image", hint: "From a file or the web; or just paste one", keywords: "image figure picture photo screenshot upload", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.image(e); } },
  { id: "chart", group: "Insert", title: "Chart", hint: "From a table or data you paste", keywords: "chart graph plot bar line scatter histogram data figure", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.figure(e, "chart"); } },
  { id: "diagram", group: "Insert", title: "Diagram", hint: "Flowchart, sequence, timeline… in Mermaid", keywords: "diagram mermaid flowchart sequence state gantt figure chart", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.diagram(e); } },
  { id: "hr", group: "Insert", title: "Divider", hint: "Horizontal rule", keywords: "hr divider line rule", run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { id: "outline", group: "Amanuensis", title: "Outline", hint: "Plan this section's subsections, or the whole document", keywords: "outline plan structure sections toc", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.outline(e); } },
  { id: "continue", group: "Amanuensis", title: "Continue writing", hint: "Draft what comes next", keywords: "ai continue write draft next", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.continueWriting(e); } },
  { id: "ask", group: "Amanuensis", title: "Ask Amanuensis…", hint: "Write, draft or explain anything", keywords: "ai ask prompt draft generate", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.ask(e); } },
  { id: "draw", group: "Amanuensis", title: "Draw a figure…", hint: "A diagram, chart or illustration", keywords: "ai draw diagram figure mermaid flowchart illustrate illustration picture schematic svg", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.figure(e); } },
  { id: "suggestfigs", group: "Amanuensis", title: "Suggest figures", hint: "Where a figure would help, and why", keywords: "ai suggest figures diagram chart ideas illustrate", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.suggestFigures(e); } },
  { id: "research", group: "Amanuensis", title: "Research this paragraph", hint: "Find evidence on the web", keywords: "ai research sources evidence web", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.research(e); } },
  { id: "checkdoc", group: "Amanuensis", title: "Check document", hint: "Contradictions and slips", keywords: "check consistency proofread review document style contradictions", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.checkDocument(e); } },
  { id: "outcomes", group: "Curriculum", modes: ["curriculum"], title: "Learning outcomes", hint: "Draft measurable outcomes for this part", keywords: "outcomes objectives goals learning bloom", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.preset(e, "outcomes"); } },
  { id: "assessment", group: "Curriculum", modes: ["curriculum"], title: "Assessment…", hint: "Formative or summative: quiz, practical, project…", keywords: "assessment formative summative quiz questions exam test practical project assignment rubric knowledge check mcq", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.preset(e, "assessment"); } },
  { id: "lab", group: "Curriculum", modes: ["curriculum"], title: "Make it a lab", hint: "Turn this section into a hands-on exercise", keywords: "lab exercise hands-on practice activity", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.preset(e, "lab"); } },
  { id: "alignment", group: "Curriculum", modes: ["curriculum"], title: "Check alignment", hint: "Outcomes vs. teaching, practice, assessment", keywords: "alignment outcomes objectives assessment coverage map gaps", run: (e, r) => { e.chain().focus().deleteRange(r).run(); slashActions.alignment(e); } },
];

function filter(query: string) {
  const q = query.toLowerCase().trim();
  const mode = slashActions.mode();
  const items = ITEMS.filter((i) => !i.modes || i.modes.includes(mode));
  if (mode === "curriculum") {
    const headings = slashActions.parts().slice(0, 6).map((kind, index): SlashItem => ({
      id: "part-" + kind, title: levelName(kind) + " heading", group: "Curriculum",
      keywords: kind, hint: "Numbered heading · level " + (index + 1),
      run: (editor, range) => {
        editor.chain().focus().deleteRange(range)
          .setNode("heading", { level: index + 1, pandocAttrs: "{." + kind + "}" }).run();
      },
    }));
    items.splice(items.findIndex(i => i.group === "Curriculum"), 0, ...headings);
  }
  if (!q) return items;
  const found = items.filter((i) => i.title.toLowerCase().includes(q) || i.keywords.includes(q));
  const last = found.findLastIndex((i) => i.group === "Insert");
  // Beside the other things to insert, or first if there are none.
  return [...found.slice(0, last + 1), ...codeItems(q), ...found.slice(last + 1)];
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
          return !$from.parent.type.spec.code;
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
