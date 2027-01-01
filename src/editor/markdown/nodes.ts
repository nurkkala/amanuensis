// Editor nodes and marks for Pandoc constructs that Tiptap doesn't have, and the extra
// attributes that let an edited block be written back in the style its author used.
import { Extension, InputRule, Mark, Node, mergeAttributes } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { citationNode } from "../citation";
import { isPipeTable } from "./lexer";

const dataAttr = (name: string, extra: object = {}) => ({
  default: null as string | null,
  parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[camel(name)] == null ? {} : { [`data-${name}`]: String(attrs[camel(name)]) }),
  ...extra,
});
const camel = (s: string) => s.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/**
 * Attributes added to existing nodes and marks. `pandocAttrs` is the `{#id .class key=val}`
 * block exactly as written (see parseAttrs/formatAttrs in lib/pandoc.ts); the others only
 * record style: which bullet, which fence, `_` or `*`, how a link was written.
 */
export const PandocAttributes = Extension.create({
  name: "pandocAttributes",
  addGlobalAttributes() {
    const flag = (name: string) =>
      dataAttr(name, { parseHTML: (el: HTMLElement) => (el.hasAttribute(`data-${name}`) ? el.getAttribute(`data-${name}`) === "true" : null) });
    return [
      { types: ["heading"], attributes: { pandocAttrs: dataAttr("pandoc-attrs", { keepOnSplit: false }) } },
      { types: ["image", "blockMath"], attributes: { pandocAttrs: dataAttr("pandoc-attrs") } },
      { types: ["inlineMath"], attributes: { display: flag("display") } },
      { types: ["codeBlock"], attributes: { info: dataAttr("info"), fence: dataAttr("fence") } },
      { types: ["bulletList", "taskList"], attributes: { marker: dataAttr("marker"), loose: flag("loose"), gaps: dataAttr("gaps"), indent: dataAttr("indent") } },
      { types: ["orderedList"], attributes: { marker: dataAttr("marker"), loose: flag("loose"), gaps: dataAttr("gaps"), indent: dataAttr("indent"), sameNumber: flag("same-number") } },
      { types: ["table"], attributes: { delimiters: dataAttr("delimiters") } },
      { types: ["hardBreak"], attributes: { marker: dataAttr("marker") } },
      { types: ["bold", "italic"], attributes: { marker: dataAttr("marker") } },
      { types: ["link"], attributes: { form: dataAttr("form"), title: { default: null } } },
    ];
  },
});

/**
 * Text that is written differently in the file than it is shown: a line break in a
 * wrapped paragraph (a space here), an entity such as &nbsp;, an escape such as \#.
 * Written back as `source` as long as the text is still `shown`.
 */
export const Written = Mark.create({
  name: "written",
  inclusive: false,
  addAttributes: () => ({ source: dataAttr("source"), shown: dataAttr("shown") }),
  parseHTML: () => [{ tag: "span[data-written]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-written": "" }), 0],
});

/**
 * Inline source Amanuensis doesn't interpret (HTML tags, comments, LaTeX commands, the
 * brackets of a `[span]{.class}`): ordinary editable text, saved without escaping.
 */
export const RawInline = Mark.create({
  name: "rawInline",
  inclusive: false,
  parseHTML: () => [{ tag: "span[data-raw-inline]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-raw-inline": "", class: "raw-inline", spellcheck: "false" }), 0],
});

/** What a piece of raw Markdown is, for its label. */
export function rawKind(source: string): string {
  const s = source.trimStart();
  if (s.startsWith("<!--")) return "Comment";
  if (s.startsWith("<")) return "HTML";
  if (s.startsWith(":::")) return /^:{3,}\s*$/.test(s) ? "End of block" : "Block";
  if (s.startsWith("\\")) return "LaTeX";
  if (s.startsWith("+") || /^[^\n]*\n?[ \t]*-+[ \t]+-/.test(s) || /^-{3,}[^\n]*\n[\s\S]*-{3,}\s*$/.test(s)) return s.startsWith("---\n") ? "Metadata" : "Table";
  if (isPipeTable(s)) return "Table";
  if (s.startsWith("|")) return "Line block";
  if (/^\[[^\]]+\]:/.test(s)) return "Link target";
  if (/\n\s*[:~]\s/.test(s)) return "Definitions";
  return "Markdown";
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pandoc: {
      /** Add a footnote reference here, with its (empty) note at the end of the document. */
      insertFootnote: () => ReturnType;
    };
  }
}

/** Block source Amanuensis doesn't interpret, shown and edited as source, saved verbatim. */
export const RawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  parseHTML: () => [{ tag: "pre[data-raw-block]", priority: 100, preserveWhitespace: "full" }],
  renderHTML({ node, HTMLAttributes }) {
    const kind = rawKind(node.textContent);
    return ["pre", mergeAttributes(HTMLAttributes, { "data-raw-block": "", "data-kind": kind, class: "raw-block", spellcheck: "false" }), ["code", 0]];
  },
  addKeyboardShortcuts() {
    const inside = () => this.editor.isActive(this.name);
    return {
      Enter: () => inside() && this.editor.commands.insertContent({ type: "text", text: "\n" }),
      "Mod-Enter": () => inside() && this.editor.commands.exitCode(),
      ArrowDown: () => {
        const { $from, empty } = this.editor.state.selection;
        if (!inside() || !empty || $from.pos !== $from.end() || $from.after() !== this.editor.state.doc.content.size) return false;
        return this.editor.commands.exitCode();
      },
      Backspace: () => {
        const { $from, empty } = this.editor.state.selection;
        return inside() && empty && !$from.parent.content.size ? this.editor.commands.setNode("paragraph") : false;
      },
    };
  },
});

/** A footnote reference, `[^label]`. */
export const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ label: dataAttr("label", { default: "" }) }),
  parseHTML: () => [{ tag: "sup[data-footnote-ref]", priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ["sup", mergeAttributes(HTMLAttributes, { "data-footnote-ref": "", class: "footnote-ref" }), String(node.attrs.label)],
  renderText: ({ node }) => `[^${node.attrs.label}]`,
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement("sup");
      dom.className = "footnote-ref";
      dom.dataset.footnoteRef = "";
      dom.dataset.label = node.attrs.label;
      dom.contentEditable = "false";
      dom.textContent = node.attrs.label;
      const target = () => {
        let at: { pos: number; text: string } | null = null;
        editor.state.doc.forEach((n, pos) => {
          if (n.type.name === "footnoteDef" && n.attrs.label === node.attrs.label) at ??= { pos, text: n.textContent };
        });
        return at as { pos: number; text: string } | null;
      };
      dom.addEventListener("mouseenter", () => (dom.title = target()?.text || `Footnote ${node.attrs.label}`));
      dom.addEventListener("click", () => {
        const t = target();
        if (!t) return;
        editor.chain().focus().setTextSelection(t.pos + 2).run();
        (editor.view.nodeDOM(t.pos) as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return { dom };
    };
  },
  addCommands() {
    return {
      insertFootnote:
        () =>
        ({ state, tr, dispatch }) => {
          const used = new Set<string>();
          state.doc.descendants((n) => {
            if (n.type.name === "footnoteRef" || n.type.name === "footnoteDef") used.add(n.attrs.label);
          });
          let n = 1;
          while (used.has(String(n))) n++;
          const { footnoteDef, footnoteRef, paragraph } = state.schema.nodes;
          const at = tr.selection.from;
          if (!tr.doc.resolve(at).parent.type.contentMatch.matchType(footnoteRef)) return false;
          if (dispatch) {
            tr.replaceSelectionWith(footnoteRef.create({ label: String(n) }), false);
            // After the last block with anything in it.
            let end = 0;
            tr.doc.forEach((node, pos) => {
              if (node.type !== paragraph || node.content.size) end = pos + node.nodeSize;
            });
            tr.insert(end, footnoteDef.create({ label: String(n) }, paragraph.create()));
            tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView();
          }
          return true;
        },
    };
  },
});

/** A footnote's text, `[^label]: …`. */
export const FootnoteDef = Node.create({
  name: "footnoteDef",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ label: dataAttr("label", { default: "" }) }),
  parseHTML: () => [{ tag: "div[data-footnote-def]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-footnote-def": "", class: "footnote-def" }), 0],
});

/** An image in the middle of text. (An image alone in a paragraph is the `image` block.) */
export const InlineImage = Node.create({
  name: "inlineImage",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ src: { default: "" }, alt: { default: "" }, title: { default: null }, pandocAttrs: dataAttr("pandoc-attrs") }),
  parseHTML: () => [{ tag: "img[data-inline-image]", priority: 100 }],
  renderHTML: ({ HTMLAttributes }) => ["img", mergeAttributes(HTMLAttributes, { "data-inline-image": "", class: "inline-image" })],
  renderText: ({ node }) => imageSource(node.attrs),
});

export function imageSource(a: Record<string, unknown>): string {
  const src = String(a.src ?? "");
  const href = /^[^\s()<>]*$/.test(src) || (/^[^()<>\n]*$/.test(src) && !/ ["']/.test(src)) ? src : `<${src}>`;
  const title = a.title ? ` "${String(a.title).replace(/["\\]/g, "\\$&")}"` : "";
  return `![${a.alt ?? ""}](${href}${title})${a.pandocAttrs ?? ""}`;
}

/** Typing or pasting `[@key]`, `[^1]` or `$x$` as source gives the real thing. */
export const PandocInput = Extension.create({
  name: "pandocInput",
  addInputRules() {
    const rule = (find: RegExp, make: (m: RegExpMatchArray) => { type: string; attrs: object } | null) =>
      new InputRule({
        find,
        handler: ({ state, range, match }) => {
          const node = make(match);
          if (!node) return null;
          // The rule may match a character before the construct; leave that alone.
          const from = range.from + (match[0].length - match[1].length);
          state.tr.replaceWith(from, range.to, state.schema.nodes[node.type].create(node.attrs));
          return undefined;
        },
      });
    return [
      rule(/(?:^|[^\\\]])(\[[^\[\]]*@[^\[\]]+\])$/, (m) => citationNode(m[1])),
      rule(/(?:^|[^\\])(\[\^[^\]\s^[]+\])$/, (m) => ({ type: "footnoteRef", attrs: { label: m[1].slice(2, -1) } })),
      rule(/(?:^|[^\\$\p{L}\p{N}])(\$(?![\s$]|\d[\d,.]*\s)[^$]*(?<![\s\\])\$)$/u, (m) => ({ type: "inlineMath", attrs: { latex: m[1].slice(1, -1) } })),
    ];
  },
});
