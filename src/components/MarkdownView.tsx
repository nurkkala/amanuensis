// The document's file as it is, front matter included, to read and to edit.
import { TextSelection } from "@tiptap/pm/state";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { PandocManager } from "../editor/markdown/manager";
import { showText, sourceExtensions } from "../editor/source";
import { app, editorRef, toast } from "../lib/app";
import { closeRaw, currentMarkdown, openRaw, raw, settleRaw, shownRaw, typeRaw } from "../lib/saving";
import { useStore } from "../lib/store";
import { SafetyBars } from "./SafetyBars";

const box: { current: EditorView | null } = { current: null };
/** Where the view opened. Closed again without moving, the editor stays where it was. */
let opened: { caret: number; top: number } | null = null;
let startAt = 0;

/** Where each block of the document starts in its file, for the ones asked about. */
function blockStarts() {
  const editor = editorRef.current!;
  const { doc } = editor.state;
  const file = shownRaw(currentMarkdown());
  const body = shownRaw(editor.getMarkdown());
  const front = file.endsWith(body) ? file.length - body.length : 0;
  const manager = editor.markdown as PandocManager;
  const starts: number[] = [];
  doc.forEach((_, pos) => starts.push(pos));
  return {
    count: starts.length,
    pos: (i: number) => starts[i],
    offset(i: number) {
      if (i <= 0) return front;
      const before = shownRaw(manager.save(doc.cut(0, starts[i]))).trimEnd();
      let at = front + before.length;
      while (/\s/.test(file[at] ?? "")) at++;
      return at;
    },
  };
}

const scroller = () => editorRef.current?.view.dom.closest<HTMLElement>(".page-scroll") ?? null;

/** The block the author is at: the cursor's if it's in view, or the first one that is. */
function blockInView(): number {
  const { view, state } = editorRef.current!;
  const frame = scroller()!.getBoundingClientRect();
  const boxes = [...view.dom.children].filter((el) => !el.classList.contains("ProseMirror-widget")).map((el) => el.getBoundingClientRect());
  const cursor = state.selection.$from.index(0);
  const at = boxes[cursor];
  if (at && at.bottom > frame.top + 20 && at.top < frame.bottom - 20) return cursor;
  return Math.max(0, boxes.findIndex((b) => b.bottom > frame.top + 40));
}

export function showMarkdown() {
  const editor = editorRef.current;
  if (!editor || raw.get().text !== null) return;
  const block = scroller()!.scrollTop < 40 && editor.state.selection.$from.index(0) === 0 ? -1 : blockInView();
  startAt = block < 0 ? 0 : blockStarts().offset(block);
  app.set({ preview: false });
  openRaw();
}

/** Back to the editor, at the same place. */
export function hideMarkdown() {
  const source = box.current;
  const editor = editorRef.current;
  if (raw.get().text === null) return;
  const caret = source?.state.selection.main.head ?? 0;
  const moved = source && opened && (caret !== opened.caret || topLine(source) !== opened.top);
  let at = caret;
  if (source && moved) {
    const frame = source.scrollDOM.getBoundingClientRect();
    const y = source.documentTop + source.lineBlockAt(at).top - frame.top;
    if (y < 0 || y > frame.height) at = topLine(source, 40);
  }
  closeRaw();
  if (!moved || !editor) return;
  const blocks = blockStarts();
  let low = 0;
  let high = blocks.count - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (blocks.offset(mid) <= at) low = mid;
    else high = mid - 1;
  }
  const pos = blocks.pos(low);
  if (pos === undefined) return;
  const { state, view } = editor;
  view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.min(pos + 1, state.doc.content.size)))).setMeta("addToHistory", false));
  requestAnimationFrame(() => {
    const frame = scroller();
    const el = view.nodeDOM(pos);
    if (frame && el instanceof HTMLElement) frame.scrollTop += el.getBoundingClientRect().top - frame.getBoundingClientRect().top - 120;
    view.dom.focus({ preventScroll: true });
  });
}

/** Where the first line in view starts, or the one `below` it by some pixels. */
const topLine = (view: EditorView, below = 0) => view.lineBlockAtHeight(view.scrollDOM.getBoundingClientRect().top + below - view.documentTop).from;

export function MarkdownView() {
  const text = shownRaw(useStore(raw, (s) => s.text) ?? "");
  const holder = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const at = Math.min(startAt, text.length);
    const view = new EditorView({
      parent: holder.current!,
      state: EditorState.create({ doc: text, selection: { anchor: at }, extensions: sourceExtensions(typeRaw, () => document.querySelector<HTMLElement>(".view-tabs .on")?.focus(), toast) }),
      scrollTo: at ? EditorView.scrollIntoView(at, { y: "start", yMargin: 80 }) : undefined,
    });
    box.current = view;
    opened = null;
    view.focus();
    // Once it has scrolled there.
    const frame = requestAnimationFrame(() => view.requestMeasure({ read: () => void (opened = { caret: at, top: topLine(view) }) }));
    return () => {
      cancelAnimationFrame(frame);
      box.current = null;
      view.destroy();
    };
    // The view is made once; later text comes in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Printing prints the editor.
  useEffect(() => {
    window.addEventListener("beforeprint", settleRaw);
    return () => window.removeEventListener("beforeprint", settleRaw);
  }, []);

  // New text from elsewhere. What was typed here is already there.
  useLayoutEffect(() => {
    if (box.current) showText(box.current, text);
  }, [text]);

  return (
    <div className="markdown-view" role="tabpanel" aria-label="Markdown">
      <SafetyBars />
      <div className="markdown-source" ref={holder} />
    </div>
  );
}
