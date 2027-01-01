import type { Step } from "../lib/course";
import { app, editorRef, toast } from "../lib/app";
import { readyToLeave, sync } from "../lib/saving";
import { jumpToSection, jumpWhenOpened, sections } from "../lib/outline";
import { parseAttrs } from "../lib/pandoc";
import { hideMarkdown } from "./MarkdownView";
export async function visitStep(step: Step, close?: () => void) {
  const id = step.chapter.id;
  const changing = id !== sync.id || id !== app.get().docId;
  if (changing && !(await readyToLeave())) return;
  function reveal() {
    if (sync.id !== id || !editorRef.current) return;
    const editor = editorRef.current;
    if (step.heading < 0) {
      editor.chain().focus().setTextSelection(1).scrollIntoView().run();
      return;
    }
    const doc = editor.state.doc,
      list = sections(doc);
    const found = step.sectionId
      ? list.find((h) => parseAttrs(doc.nodeAt(h.pos)?.attrs.pandocAttrs).id === step.sectionId)
      : list[step.heading];
    if (!found || (!step.sectionId && found.title !== step.title))
      return toast("This section changed. Reopen the graph to refresh it.");
    jumpToSection(found.pos);
  }
  close?.();
  hideMarkdown();
  app.set({ preview: false });
  if (!changing) {
    requestAnimationFrame(reveal);
    return;
  }
  jumpWhenOpened(id, reveal);
  localStorage.setItem("am-doc", id);
  app.set({ docId: id });
}
