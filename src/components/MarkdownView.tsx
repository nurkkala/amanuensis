// The document's file as it is, front matter included, to read and to edit.
import { TextSelection } from "@tiptap/pm/state";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import type { PandocManager } from "../editor/markdown/manager";
import { app, editorRef } from "../lib/app";
import { closeRaw, currentMarkdown, openRaw, raw, settleRaw, shownRaw, typeRaw } from "../lib/saving";
import { useStore } from "../lib/store";
import { SafetyBars } from "./SafetyBars";

const box: { current: HTMLTextAreaElement | null } = { current: null };
/** Where the view opened. Closed again without moving, the editor stays where it was. */
let opened: { caret: number; scroll: number } | null = null;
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
  const area = box.current;
  const editor = editorRef.current;
  if (raw.get().text === null) return;
  const moved = area && opened && (area.selectionStart !== opened.caret || Math.abs(area.scrollTop - opened.scroll) > 4);
  let at = area?.selectionStart ?? 0;
  if (area && moved) {
    const y = heightBefore(area, at) - area.scrollTop;
    if (y < 0 || y > area.clientHeight) at = offsetAt(area, area.scrollTop + 40);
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

/** How far down the text the line with this offset is. A text box can't say, so a copy of it is measured. */
function measure(area: HTMLTextAreaElement, work: (top: (offset: number) => number) => number): number {
  const copy = document.createElement("div");
  const style = getComputedStyle(area);
  for (const k of ["font", "letterSpacing", "lineHeight", "padding", "tabSize", "overflowWrap", "boxSizing"] as const) copy.style[k] = style[k];
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", width: `${area.clientWidth}px`, top: "0", left: "0" });
  const text = document.createTextNode(`${area.value}\u200b`);
  copy.append(text);
  area.parentElement!.append(copy);
  const top = copy.getBoundingClientRect().top;
  const range = document.createRange();
  try {
    return work((offset) => {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      const rects = range.getClientRects();
      return (rects[rects.length - 1] ?? range.getBoundingClientRect()).top - top;
    });
  } finally {
    copy.remove();
  }
}
const heightBefore = (area: HTMLTextAreaElement, offset: number) => measure(area, (top) => top(offset));
const offsetAt = (area: HTMLTextAreaElement, y: number) =>
  measure(area, (top) => {
    let low = 0;
    let high = area.value.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (top(mid) < y) low = mid + 1;
      else high = mid;
    }
    return low;
  });

export function MarkdownView() {
  const text = shownRaw(useStore(raw, (s) => s.text) ?? "");
  const area = useRef<HTMLTextAreaElement>(null);
  const last = useRef(text);

  useLayoutEffect(() => {
    const el = area.current!;
    box.current = el;
    el.focus({ preventScroll: true });
    el.setSelectionRange(startAt, startAt);
    el.scrollTop = startAt ? Math.max(0, heightBefore(el, startAt) - 80) : 0;
    opened = { caret: startAt, scroll: el.scrollTop };
    return () => {
      box.current = null;
    };
  }, []);

  // Printing prints the editor.
  useEffect(() => {
    window.addEventListener("beforeprint", settleRaw);
    return () => window.removeEventListener("beforeprint", settleRaw);
  }, []);

  // New text from elsewhere: keep the cursor where it was in the words.
  useLayoutEffect(() => {
    const el = area.current!;
    const was = last.current;
    last.current = text;
    if (el.value === text) return;
    const { selectionStart, scrollTop } = el;
    el.value = text;
    let same = 0;
    while (same < selectionStart && was[same] === text[same]) same++;
    const caret = same < selectionStart ? Math.max(same, selectionStart + text.length - was.length) : selectionStart;
    el.setSelectionRange(caret, caret);
    el.scrollTop = scrollTop;
  }, [text]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") return void document.querySelector<HTMLElement>(".view-tabs .on")?.focus();
    if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const el = e.currentTarget;
    const { selectionStart: from, selectionEnd: to, value } = el;
    // execCommand is what keeps the text box's own undo working.
    if (from === to && !e.shiftKey) return void document.execCommand("insertText", false, "  ");
    const start = value.lastIndexOf("\n", from - 1) + 1;
    const end = to > from && value[to - 1] === "\n" ? to - 1 : to;
    const lines = value.slice(start, end);
    const next = e.shiftKey ? lines.replace(/^( {1,2}|\t)/gm, "") : lines.replace(/^(?=.)/gm, "  ");
    if (next === lines) return;
    el.setSelectionRange(start, end);
    document.execCommand(next ? "insertText" : "delete", false, next);
    if (from === to) {
      const at = Math.max(start, from + next.length - lines.length);
      el.setSelectionRange(at, at);
    } else el.setSelectionRange(start, start + next.length);
  };

  return (
    <div className="markdown-view" role="tabpanel" aria-label="Markdown">
      <SafetyBars />
      <textarea ref={area} defaultValue={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="The document as Markdown" onChange={(e) => ((last.current = e.target.value), typeRaw(e.target.value))} onKeyDown={onKeyDown} />
    </div>
  );
}
