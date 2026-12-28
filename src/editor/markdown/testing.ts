// Helpers for tests: a real editor, without the app around it.
import { Editor } from "@tiptap/core";
import { buildExtensions } from "../extensions";

export function open(markdown: string): Editor {
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({ element, extensions: buildExtensions() });
  editor.commands.setContent(markdown, { contentType: "markdown", emitUpdate: false });
  return editor;
}

/** Positions of `text` in the document. */
export function find(editor: Editor, text: string): { from: number; to: number } {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText) {
      const i = node.text!.indexOf(text);
      if (i >= 0) at = pos + i;
    }
    return at < 0;
  });
  if (at < 0) throw new Error(`“${text}” isn't in the document`);
  return { from: at, to: at + text.length };
}

/** Type at the end of `after`. */
export function typeAfter(editor: Editor, after: string, text: string) {
  const { to } = find(editor, after);
  editor.view.dispatch(editor.state.tr.insertText(text, to));
}
