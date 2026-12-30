import { deskMode } from "../lib/deskMode";
import { docLevel, levelName, levels, levelWord, withArticle } from "../../shared/curriculum";
import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { WRITING_MODES, type WritingMode } from "../../shared/schemas";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
// ------------------------------------------------------------------ title & document settings

const MODE_LABEL: Record<WritingMode, string> = {
  technical: "Technical",
  scientific: "Scientific",
  engineering: "Engineering",
  curriculum: "Curriculum",
  creative: "Creative",
  general: "General",
};

export function DocHeader({ editor }: { editor: Editor }) {
  const meta = useStore(app, (s) => s.meta);
  useStore(app, (s) => s.settings?.curriculum); // the levels may be renamed
  const [more, setMore] = useState(false);
  const set = (patch: Partial<typeof meta>) => app.set({ meta: { ...app.get().meta, ...patch } });
  return (
    <header className="doc-header">
      <textarea
        className="doc-title"
        rows={1}
        value={meta.title}
        placeholder="Untitled"
        onChange={(e) => set({ title: e.target.value.replace(/\n/g, "") })}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            editor.commands.focus("start");
          }
        }}
        ref={(el) => {
          if (el) {
            el.style.height = "auto";
            el.style.height = `${el.scrollHeight}px`;
          }
        }}
      />
      {deskMode && <button className="desk-properties" onClick={()=>setMore(!more)} aria-expanded={more}>Document details {more?"−":"+"}</button>}
      {(!deskMode || more) && <div className="doc-meta">
        <div className="segmented" role="radiogroup" aria-label="Kind of writing">
          {WRITING_MODES.map((m) => (
            <button key={m} role="radio" aria-checked={meta.mode === m} className={meta.mode === m ? "on" : ""} onClick={() => set({ mode: m })}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        {meta.mode === "curriculum" && (
          <label className="level-pick" title="What this whole document is. Its parts are the levels below.">
            <span className="muted small">This is {withArticle(levelWord(docLevel(meta.level))).split(" ")[0]}</span>
            <select
              className="input input-small"
              aria-label="Level of this document"
              value={docLevel(meta.level)}
              onChange={(e) => set({ level: e.target.value })}
            >
              {levels().map((l) => (
                <option key={l} value={l}>
                  {levelName(l)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!deskMode && <button className="btn btn-ghost btn-small" onClick={() => setMore(!more)}>
          {more ? "Hide" : "Purpose & audience"}
        </button>}
      </div>}
      {meta.source?.error && (
        <p className="front-matter-error" role="status">
          This file's front matter isn't valid YAML ({meta.source.error}). Amanuensis keeps it as it is, so changes to the title, purpose, audience,
          style notes and references won't be saved until it is corrected. You can do that in the Markdown view (⌘/).
        </p>
      )}
      {more && (
        <div className="doc-more">
          <label>
            <span className="field-label">Purpose</span>
            <textarea
              className="input"
              rows={2}
              value={meta.purpose}
              placeholder="What is this for? e.g. a 2-day hands-on course that gets support engineers debugging Kubernetes networking on their own"
              onChange={(e) => set({ purpose: e.target.value })}
            />
          </label>
          <label>
            <span className="field-label">Audience</span>
            <input
              className="input"
              value={meta.audience}
              placeholder="e.g. firmware engineers new to the codebase"
              onChange={(e) => set({ audience: e.target.value })}
            />
          </label>
          <label>
            <span className="field-label">Style notes for Amanuensis</span>
            <textarea
              className="input"
              rows={2}
              value={meta.styleNotes}
              placeholder="e.g. British spelling; SI units; use “shall” for requirements; numbered citations"
              onChange={(e) => set({ styleNotes: e.target.value })}
            />
          </label>
        </div>
      )}
    </header>
  );
}
