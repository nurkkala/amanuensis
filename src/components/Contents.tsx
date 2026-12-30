import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { partLevels } from "../../shared/curriculum";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { raw } from "../lib/saving";
import { numberHeadings } from "../lib/numbering";
import { jumpToSection, sections } from "../lib/outline";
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
      <div key={i} className={active ? "leaf current" : "leaf"} style={{ paddingLeft: q ? 0 : (h.level - top) * 12 }}>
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
          Course overview <span>↗</span>
        </button>
      )}
    </>
  );
}
