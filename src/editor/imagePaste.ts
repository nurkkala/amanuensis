// Pictures pasted or dropped into the text.
import { Extension, type Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { imagesIn } from "../lib/images";
import { codeFrom } from "./source";

/** Filled in by the app, which knows the document to store them with. */
export const imageHandlers = {
  /** Store these files and put them in at a position. */
  add: (_editor: Editor, _files: File[], _pos: number) => {},
  /** Something was pasted that may bring another document's pictures with it. */
  pasted: (_editor: Editor) => {},
  /** A file couldn't be put in. */
  refused: (_why: string) => {},
};

export const ImagePaste = Extension.create({
  name: "imagePaste",
  priority: 200,
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          handlePaste: (view, event) => {
            const files = imagesIn(event.clipboardData);
            if (!files.length) {
              queueMicrotask(() => imageHandlers.pasted(editor));
              return false;
            }
            imageHandlers.add(editor, files, view.state.selection.to);
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            if (moved) return false;
            const files = imagesIn(event.dataTransfer);
            const others = [...(event.dataTransfer?.files ?? [])];
            if (!files.length && others.length) {
              event.preventDefault();
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.doc.content.size;
              void codeFrom(others, imageHandlers.refused).then((blocks) => {
                if (!blocks || editor.isDestroyed) return;
                const $at = editor.state.doc.resolve(Math.min(at, editor.state.doc.content.size));
                editor.chain().insertContentAt($at.depth ? $at.after(1) : $at.pos, blocks, { contentType: "markdown" }).run();
              });
              return true;
            }
            if (!files.length) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            imageHandlers.add(editor, files, at?.pos ?? view.state.doc.content.size);
            return true;
          },
        },
      }),
    ];
  },
});
