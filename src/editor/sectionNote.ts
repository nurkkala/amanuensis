import { Node, mergeAttributes } from "@tiptap/core";

/** Callback the app fills in to edit a note (opens a small dialog). */
export const sectionNoteHandlers = {
  edit: (_pos: number, _text: string) => {},
};

/**
 * What a section is for, written by the author or Amanuensis. Stored in Markdown as
 * a hidden HTML comment under the heading, `<!-- intent: … -->`, so it never shows when
 * the document is rendered or converted with Pandoc. In the editor it is a faint line.
 */
export const SectionNote = Node.create({
  name: "sectionNote",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      text: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-intent") ?? "",
        renderHTML: (attrs) => ({ "data-intent": attrs.text }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-section-note]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-section-note": "", class: "section-note" })];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      const dom = document.createElement("div");
      dom.className = "section-note";
      dom.contentEditable = "false";
      dom.title = "What this section is for (a hidden note: it isn't part of the text). Click to edit.";
      const render = (text: string) => {
        dom.textContent = text || "Add a note on what this section is for…";
        dom.classList.toggle("empty", !text);
      };
      render(node.attrs.text);
      dom.addEventListener("click", () => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (pos !== undefined) sectionNoteHandlers.edit(pos, node.attrs.text);
      });
      return {
        dom,
        update: (n) => {
          if (n.type.name !== "sectionNote") return false;
          render(n.attrs.text);
          return true;
        },
      };
    };
  },

  // Parsing is in markdown/lexer.ts.
  renderMarkdown: (node) => `<!-- intent: ${String(node.attrs?.text ?? "").replace(/-->/g, "—>").replace(/\s*\n\s*/g, " ")} -->`,
});
