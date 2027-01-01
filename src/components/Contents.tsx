import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { pillHeadings } from "../editor/pills";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { raw } from "../lib/saving";
import { jumpToSection, moveSection, sections } from "../lib/outline";
import { useEditorTick } from "./Assistant";
import type { ContentsState } from "./useContents";
import { Sidebar } from "./Sidebar";
import { Icon } from "./common";
import "../styles/desk.css";

export default function Contents({ state }: { state: ContentsState }) {
  const editor = useEditorTick();
  const docId = useStore(app, (s) => s.docId);
  const [library, show] = useState(false);
  const source = useStore(raw, (s) => s.text !== null);
  const panel = useRef<HTMLElement>(null);
  const documents = library || source || !docId;
  function navigate() {
    if (state.drawer) state.close();
    else show(false);
  }
  useEffect(() => {
    if (!state.drawer || !panel.current) return;
    const search = state.canPin && panel.current.querySelector<HTMLInputElement>(".desk-find input");
    (search || panel.current.querySelector<HTMLElement>(".close-contents"))?.focus({ preventScroll: true });
  }, [state.drawer, state.canPin]);
  return (
    <aside
      id="desk-contents"
      aria-label={documents ? "Documents" : "Contents"}
      className={"sidebar contents" + (state.drawer ? " contents-drawer" : "")}
      ref={panel}
      onKeyDown={(e) => {
        if (!state.drawer || e.key !== "Tab") return;
        const items = e.currentTarget.querySelectorAll<HTMLElement>("button:enabled,input:enabled,a[href]");
        const first = items[0],
          last = items[items.length - 1];
        if (e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
    >
      <div className="contents-header">
        {docId && !source ? (
          <button className="book-switch" onClick={() => show(!library)}>
            <Icon name={library ? "outline" : "book"} size={16} />
            {library ? "Contents" : "Documents"} <span>›</span>
          </button>
        ) : (
          <strong>Documents</strong>
        )}
        {state.canPin && (
          <button
            className="icon-btn contents-pin"
            title={state.pinned ? "Unpin contents" : "Pin contents"}
            aria-label={state.pinned ? "Unpin contents" : "Pin contents"}
            aria-pressed={state.pinned}
            onClick={state.togglePin}
          >
            <Icon name="pin" size={17} />
          </button>
        )}
        <button
          className="icon-btn close-contents"
          title={documents ? "Close documents" : "Close contents"}
          onClick={state.close}
        >
          <Icon name="x" />
        </button>
      </div>
      {documents ? <Sidebar onCurrent={navigate} /> : editor && <Tree editor={editor} navigate={navigate} />}
    </aside>
  );
}

function Tree({ editor, navigate }: { editor: Editor; navigate: () => void }) {
  const { doc, selection } = editor.state;
  const meta = useStore(app, (s) => s.meta);
  const labels = pillHeadings(editor.state);
  const heads = useMemo(() => sections(doc), [doc]);
  const current = heads.findLast((h) => h.pos <= selection.from && h.end > selection.from);
  const [query, search] = useState("");
  const q = query.trim().toLowerCase();
  const [expanded, set] = useState<Record<number, boolean>>({});
  const here = useRef<HTMLButtonElement>(null);
  const preview = useStore(app, (s) => s.preview);
  useEffect(() => {
    here.current?.scrollIntoView({ block: "nearest" });
  }, [current?.title]);
  const drag = useRef<{ index: number; source: typeof doc } | null>(null);
  const [target, mark] = useState("");
  const top = Math.min(...heads.map((h) => h.level));
  const rows = [];
  let skipUntil = -1;
  for (const [i, h] of heads.entries()) {
    if (!q && h.pos < skipUntil) continue;
    const pill = labels[i];
    if (q && ![pill?.write, doc.textBetween(h.pos, h.bodyEnd, " ")].join(" ").toLowerCase().includes(q)) continue;
    const branch = heads[i + 1]?.level > h.level;
    const active = h === current;
    const open = expanded[i] ?? (h.pos <= selection.from && h.end > selection.from);
    if (branch && !open) skipUntil = h.end;
    rows.push(
      <div
        key={i}
        className={`leaf ${active ? "current" : ""} ${target === i + "b" ? "drag-before" : target === i + "a" ? "drag-after" : ""}`}
        draggable={!q && !preview}
        onDragStart={(e) => {
          drag.current = { index: i, source: doc };
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("application/x-amanuensis-heading", String(i));
        }}
        onDragEnd={() => {
          drag.current = null;
          mark("");
        }}
        onDragOver={(e) => {
          const start = drag.current;
          if (!start || start.source !== doc || start.index === i || heads[start.index].level !== h.level) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          mark(i + (e.clientY < rect.top + rect.height / 2 ? "b" : "a"));
        }}
        onDrop={(e) => {
          const start = drag.current;
          if (!start || start.source !== doc || heads[start.index].level !== h.level) return;
          e.preventDefault();
          drag.current = null;
          mark("");
          const item = heads[start.index];
          const rect = e.currentTarget.getBoundingClientRect();
          const destination = e.clientY < rect.top + rect.height / 2 ? h.pos : h.end;
          if (destination >= item.pos && destination <= item.end) return;
          moveSection(item.pos, destination);
          set({});
          jumpToSection(destination > item.pos ? destination - (item.end - item.pos) : destination);
          editor.view.focus();
        }}
        style={{ paddingLeft: q ? 0 : `calc(${h.level - top} * var(--outline-indent, 12px))` }}
      >
        {branch && !q ? (
          <button
            className="fold"
            aria-label={(open ? "Collapse " : "Expand ") + h.title}
            aria-expanded={open}
            onClick={() => set({ ...expanded, [i]: !open })}
          >
            ›
          </button>
        ) : (
          <span />
        )}
        <button
          ref={active ? here : null}
          aria-current={active ? "location" : undefined}
          onClick={() => {
            const fromPreview = app.get().preview;
            app.set({ preview: false });
            if (q) {
              search("");
              set({});
            }
            navigate();
            requestAnimationFrame(() => jumpToSection(h.pos, !fromPreview));
          }}
        >
          {pill && (
            <span className="location-pill" data-section-tone={pill.tone} title={pill.hint}>
              {pill.write}
            </span>
          )}
          {h.title || "Untitled"}
        </button>
      </div>,
    );
  }
  return (
    <>
      <h2>Contents</h2>
      <label className="desk-find">
        <Icon name="search" size={15} />
        <input
          type="search"
          placeholder="Find a passage"
          aria-label="Find a passage"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <nav aria-label="Manuscript contents">
        {rows.length ? rows : <p>{q ? "No matching sections." : "Headings will appear here."}</p>}
      </nav>
      {!preview && meta.mode === "curriculum" && (
        <button
          className="course-index"
          onClick={() => {
            navigate();
            window.dispatchEvent(new Event("am-ask"));
            requestAnimationFrame(() => window.dispatchEvent(new Event("am-overview")));
          }}
        >
          Learning outcomes <span>↗</span>
        </button>
      )}
    </>
  );
}
