import { leavingPassage } from "../lib/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Compartment, StateEffect } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { partLevels } from "../../shared/curriculum";
import { findMatches, findKey, findClass, type Match } from "../editor/writeFind";
import { app, editorRef } from "../lib/app";
import { numberHeadings } from "../lib/numbering";
import { sections } from "../lib/outline";
import { useStore } from "../lib/store";
import { Icon } from "./common";
import "../styles/writeFind.css";

// Embedded code has its own editing surface. Use its decoration layer so
// the same search spans formatted text, tables, and runnable examples.
const highlights = new Compartment();
function codeView(editor: Editor, pos: number) {
  const block = editor.view.nodeDOM(pos);
  const dom = block instanceof Element && block.querySelector<HTMLElement>(".cm-editor");
  return dom ? EditorView.findFromDOM(dom) : null;
}

function paint(editor: Editor, matches: Match[], at: number) {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { matches, at }).setMeta("addToHistory", false));
  const code = new Map<number, ReturnType<Decoration["range"]>[]>();
  matches.forEach(({ from, to, code: pos }, i) => {
    if (pos === undefined) return;
    const ranges = code.get(pos) ?? [];
    ranges.push(Decoration.mark({ class: findClass(i === at) }).range(from - pos - 1, to - pos - 1));
    code.set(pos, ranges);
  });
  const marked: EditorView[] = [];
  for (const [pos, ranges] of code) {
    const cm = codeView(editor, pos);
    if (!cm) continue;
    const marks = EditorView.decorations.of(Decoration.set(ranges));
    cm.dispatch({
      effects: highlights.get(cm.state)
        ? highlights.reconfigure(marks)
        : StateEffect.appendConfig.of(highlights.of(marks)),
    });
    marked.push(cm);
  }
  return () => {
    for (const cm of marked) if (cm.dom.isConnected) cm.dispatch({ effects: highlights.reconfigure([]) });
  };
}

export function WriteFind() {
  const [editor, open] = useState<Editor>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function find() {
      if (!editorRef.current || editorRef.current.isDestroyed) return;
      open(editorRef.current);
      input.current?.select();
    }
    window.addEventListener("am-write-find", find);
    return () => window.removeEventListener("am-write-find", find);
  }, []);
  return editor ? <Search editor={editor} input={input} close={() => open(undefined)} /> : null;
}

function Search({
  editor,
  input,
  close,
}: {
  editor: Editor;
  input: React.RefObject<HTMLInputElement | null>;
  close: () => void;
}) {
  const [origin] = useState(() => editor.view.dom.closest(".page-scroll")?.scrollTop);
  const [doc, update] = useState(editor.state.doc);
  const [options, set] = useState(() => {
    const { from, to } = editor.state.selection;
    const selected = to - from <= 200 ? doc.textBetween(from, to, "\n") : "";
    return { query: selected.includes("\n") ? "" : selected, sensitive: false, whole: false, headings: false };
  });
  const meta = useStore(app, (s) => s.meta);
  const heads = useMemo(() => sections(doc), [doc]);
  const numbers = useMemo(() => numberHeadings(doc, partLevels(meta)), [doc, meta]);
  const matches = useMemo(() => findMatches(doc, options), [doc, options]);
  const [position, go] = useState(editor.state.selection.from);
  const at = Math.max(
    0,
    matches.findIndex((m) => m.from >= position),
  );
  const current = matches[at];
  const heading = current && heads.findLast((h) => h.pos <= current.from && current.from < h.end);
  function move(delta: number) {
    if (matches.length) go(matches[(at + delta + matches.length) % matches.length].from);
  }
  function finish(select = false) {
    close();
    if (select && current) {
      leavingPassage(origin);
      editor.commands.setTextSelection({ from: current.from, to: current.to });
    }
    editor.view.focus();
  }
  useEffect(() => {
    input.current?.select();
    const onChange = ({ transaction: t }: { transaction: import("@tiptap/pm/state").Transaction }) => {
      if (t.docChanged) {
        update(t.doc);
        go((pos) => t.mapping.map(pos));
      }
    };
    editor.on("transaction", onChange);
    return () => {
      editor.off("transaction", onChange);
      if (!editor.isDestroyed)
        editor.view.dispatch(
          editor.state.tr.setMeta(findKey, { matches: [], at: 0 }).setMeta("addToHistory", false),
        );
    };
  }, [editor, input]);
  useEffect(() => {
    if (doc !== editor.state.doc) return;
    const clear = paint(editor, matches, at);
    const frame = requestAnimationFrame(() => {
      if (!current || editor.isDestroyed || doc !== editor.state.doc) return;
      const hit = editor.view.dom.querySelector(".write-current");
      if (hit) hit.scrollIntoView({ block: "center", inline: "nearest" });
      else if (current.code !== undefined) {
        // Long code samples mount just a viewport of lines.
        const cm = codeView(editor, current.code);
        cm?.dispatch({ effects: EditorView.scrollIntoView(current.from - current.code - 1, { y: "center" }) });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      clear?.();
    };
  }, [editor, doc, matches, at, current]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector("dialog[open],[role=dialog]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        move(e.shiftKey ? -1 : 1);
      }
      if (
        e.key === "Escape" &&
        (input.current?.closest(".write-find")?.contains(e.target as Node) ||
          editor.view.dom.contains(e.target as Node))
      ) {
        e.preventDefault();
        finish();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function change(patch: Partial<typeof options>) {
    set({ ...options, ...patch });
    go(editor.state.selection.from);
  }
  return (
    <div className="write-find" role="search" aria-label="Find in manuscript">
      <div className="write-find-controls">
        <input
          ref={input}
          className="input"
          type="text"
          placeholder="Find in manuscript"
          aria-label="Find in manuscript"
          value={options.query}
          onChange={(e) => change({ query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              move(e.shiftKey ? -1 : 1);
            }
          }}
        />
        <span role="status">
          {matches.length ? at + 1 + " of " + matches.length : options.query ? "No matches" : ""}
        </span>
        <button className="icon-btn" title="Previous match (⇧Enter)" disabled={!current} onClick={() => move(-1)}>
          ↑
        </button>
        <button className="icon-btn" title="Next match (Enter)" disabled={!current} onClick={() => move(1)}>
          ↓
        </button>
        <button className="icon-btn" title="Close search (Esc)" onClick={() => finish()}>
          <Icon name="x" />
        </button>
      </div>
      <div className="write-find-controls">
        <button aria-pressed={options.sensitive} onClick={() => change({ sensitive: !options.sensitive })}>
          Match case
        </button>
        <button aria-pressed={options.whole} onClick={() => change({ whole: !options.whole })}>
          Whole words
        </button>
        <button aria-pressed={options.headings} onClick={() => change({ headings: !options.headings })}>
          Headings only
        </button>
        {current && (
          <button className="select-hit" onClick={() => finish(true)}>
            Select match
          </button>
        )}
      </div>
      {heading && (
        <div className="find-location" title={heading.title}>
          <span>{numbers.get(heading.pos)}</span> {heading.title}
        </div>
      )}
    </div>
  );
}
