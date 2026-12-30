import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { partLevels } from "../../shared/curriculum";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { raw } from "../lib/saving";
import { numberHeadings } from "../lib/numbering";
import { jumpToSection, moveSection, sections } from "../lib/outline";
import { useEditorTick } from "./Assistant";
import { Sidebar } from "./Sidebar";
import { Icon } from "./common";
import "../styles/desk.css";

export default function Contents() {
  const editor = useEditorTick();
  const [library, show] = useState(false);
  const source = useStore(raw, (s) => s.text !== null);
  return (
    <aside className="sidebar contents">
      <button className="book-switch" onClick={() => show(!library)}>
        <Icon name={library ? "outline" : "book"} size={16} />
        {library ? "Back to contents" : "Documents"} <span>›</span>
      </button>
      {library || source ? <Sidebar /> : editor && <Tree editor={editor} />}
    </aside>
  );
}

function Tree({ editor }: { editor: Editor }) {
  const { doc, selection } = editor.state;
  const meta = useStore(app, (s) => s.meta);
  useStore(app, (s) => s.settings?.curriculum);
  const heads = useMemo(() => sections(doc), [doc]);
  const labels = useMemo(() => numberHeadings(doc, partLevels(meta)), [doc, meta]);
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
    const label = labels.get(h.pos);
    if (q && ![label, doc.textBetween(h.pos, h.bodyEnd, " ")].join(" ").toLowerCase().includes(q)) continue;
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
        style={{ paddingLeft: q ? 0 : (h.level - top) * 12 }}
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
            app.set({ preview: false });
            if (q) {
              search("");
              set({});
            }
            if (window.innerWidth <= 900) app.set({ sidebar: false });
            requestAnimationFrame(() => jumpToSection(h.pos));
          }}
        >
          <small>{label}</small>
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
            if (window.innerWidth <= 900) app.set({ sidebar: false });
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
