import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    citation: {
      insertCitation: (key: string, pos?: number) => ReturnType;
    };
  }
}

/**
 * An inline citation, written as Pandoc-style `[@key]` in Markdown. It renders as a
 * numbered chip; numbers follow the order of first appearance (see numberCitations).
 */
export const Citation = Node.create({
  name: "citation",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      key: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-key"),
        renderHTML: (attrs) => ({ "data-key": attrs.key }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-cite]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-cite": "", class: "cite" }), `[@${node.attrs.key}]`];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("span");
      dom.className = "cite";
      dom.dataset.cite = "";
      dom.dataset.key = node.attrs.key;
      dom.contentEditable = "false";
      dom.textContent = "[?]";
      return { dom };
    };
  },

  addCommands() {
    return {
      insertCitation:
        (key, pos) =>
        ({ commands, tr }) =>
          commands.insertContentAt(pos ?? tr.selection.to, { type: this.name, attrs: { key } }),
    };
  },

  parseMarkdown: (token) => ({ type: "citation", attrs: { key: token.key } }),
  renderMarkdown: (node) => `[@${node.attrs?.key ?? ""}]`,
  markdownTokenizer: {
    name: "citation",
    level: "inline",
    start: (src: string) => src.indexOf("[@"),
    tokenize: (src: string) => {
      const m = src.match(/^\[@([\w:./-]+)\]/);
      if (!m) return;
      return { type: "citation", raw: m[0], key: m[1] };
    },
  },
});

/** Give every citation chip its number and tooltip. Call after each document change. */
export function numberCitations(root: HTMLElement, references: { id: string; title: string; URL: string }[]) {
  const order = new Map<string, number>();
  root.querySelectorAll<HTMLElement>("span.cite[data-key]").forEach((el) => {
    const key = el.dataset.key ?? "";
    if (!order.has(key)) order.set(key, order.size + 1);
    const ref = references.find((r) => r.id === key);
    el.textContent = `[${order.get(key)}]`;
    el.title = ref ? `${ref.title}${ref.URL ? `\n${ref.URL}` : ""}` : `Unknown reference “${key}”`;
    el.classList.toggle("cite-missing", !ref);
  });
  return order;
}
