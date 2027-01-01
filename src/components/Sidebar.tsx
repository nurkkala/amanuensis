import { tally } from "../../shared/counts";
import { docLevel, levelName, levels, levelWord, plural, type Level } from "../../shared/curriculum";
import { useEffect, useRef, useState } from "react";
import { WRITING_MODES, type WritingMode } from "../../shared/schemas";
import { api, call, type DocInfo } from "../lib/api";
import { app, reportError } from "../lib/app";
import { outlineWhenOpened } from "../lib/outline";
import { deleteDocument, readyToLeave } from "../lib/saving";
import { useStore } from "../lib/store";
import { confirmDialog, Icon, openDialog } from "./common";
import { openTrash } from "./TrashDialog";

export function Sidebar({ onCurrent }: { onCurrent: () => void }) {
  const docId = useStore(app, (s) => s.docId);
  const saveState = useStore(app, (s) => s.saveState);
  const title = useStore(app, (s) => s.meta.title);
  const [docs, setDocs] = useState<DocInfo[]>([]);
  const [q, setQ] = useState("");

  const refresh = () => api.docs().then(setDocs).catch(reportError);
  useEffect(() => {
    refresh();
  }, [docId]);
  // Keep the open document's title fresh in the list after saves.
  useEffect(() => {
    if (saveState === "saved") refresh();
  }, [saveState]);

  // Saving the open document can take a while: the last one clicked is the one to open.
  const asked = useRef("");
  const open = async (id: string) => {
    asked.current = id;
    if (id === docId) return onCurrent();
    if (!(await readyToLeave()) || asked.current !== id) return;
    app.set({ docId: id });
    localStorage.setItem("am-doc", id);
  };

  const create = async () => {
    const spec = await openDialog<{ title: string; mode: WritingMode; purpose: string; level: Level }>({ title: "New document", body: (close) => <NewDoc close={close} /> });
    if (!spec || !(await readyToLeave())) return;
    const { id } = await api.createDoc(spec.title, spec.mode, spec.purpose, spec.mode === "curriculum" ? spec.level : undefined);
    if (spec.purpose.trim()) outlineWhenOpened(id);
    app.set({ docId: id });
    localStorage.setItem("am-doc", id);
    refresh();
  };

  const [copying, setCopying] = useState(false);
  const copySample = async () => {
    setCopying(true);
    try {
      const { id } = await call<{ id: string }>("POST", "/api/samples/gallery", {});
      refresh();
      await open(id);
    } catch (error) {
      reportError(error);
    } finally {
      setCopying(false);
    }
  };

  const remove = async (d: DocInfo) => {
    if (!(await confirmDialog("Move to trash", `Move “${d.title}” to documents/.trash?`, "Move to trash"))) return;
    try {
      await deleteDocument(d.id, api.deleteDoc);
    } catch (err) {
      return reportError(err);
    }
    if (d.id === docId) app.set({ docId: null });
    refresh();
  };

  const shown = docs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <aside className="sidebar">
      <div className="brand">
        <Icon name="nib" size={20} />
        <span>Amanuensis</span>
      </div>
      <button className="btn btn-primary new-doc" onClick={create}>
        <Icon name="plus" size={14} /> New document
      </button>
      {docs.length > 5 && <input className="input input-small" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <nav className="doc-list">
        {shown.map((d) => (
          <div key={d.id} className={`doc-item ${d.id === docId ? "on" : ""}`}>
            <button className="doc-open" onClick={() => open(d.id)} aria-current={d.id === docId ? "page" : undefined}>
              <span className="doc-item-title">{d.id === docId ? title || "Untitled" : d.title}</span>
              <span className="doc-item-meta">
                {d.mode[0]?.toUpperCase() + d.mode.slice(1)} · {tally(d.words, "word")}
              </span>
            </button>
            <button className="icon-btn subtle doc-del" onClick={() => remove(d)} aria-label={`Delete ${d.title}`}>
              <Icon name="trash" size={13} />
            </button>
          </div>
        ))}
      </nav>
      <div className="sidebar-foot muted small">
        <div>
          <button className="link-btn" disabled={copying} onClick={copySample} title="Create an editable copy of Relational Database Design">
            New sample course
          </button>
          <a className="link-btn" href="/api/samples/gallery/kit" download>SQLite kit</a>
        </div>
        Files live in ./documents as Markdown.
        <button className="link-btn" onClick={() => void openTrash().then((id) => (id ? open(id) : undefined)).then(refresh)}>
          Trash
        </button>
      </div>
    </aside>
  );
}

function NewDoc({ close }: { close: (v: unknown) => void }) {
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<WritingMode>("technical");
  const [purpose, setPurpose] = useState("");
  const [level, setLevel] = useState<Level>(() => docLevel());
  const blurbs: Record<WritingMode, string> = {
    technical: "Docs, guides, API references: precision and consistent terms",
    scientific: "Papers, reports: calibrated claims, evidence, citations",
    engineering: "Specs and design docs: verifiable requirements, units",
    curriculum: `${levels().slice(0, 4).map((l) => plural(levelWord(l))).join(", ").replace(/^./, (c) => c.toUpperCase())}: outcomes, practice, assessment`,
    creative: "Fiction, essays: voice, imagery, rhythm",
    general: "Anything else",
  };
  return (
    <div className="modal-body">
      <input className="input input-big" autoFocus placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && close({ title, mode, purpose, level })} />
      <div className="mode-grid">
        {WRITING_MODES.map((m) => (
          <button key={m} className={`mode-card ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
            <span className="mode-name">{m[0].toUpperCase() + m.slice(1)}</span>
            <span className="muted small">{blurbs[m]}</span>
          </button>
        ))}
      </div>
      {mode === "curriculum" && (
        <div className="newdoc-level">
          <span className="field-label">This document is a</span>
          <div className="segmented" role="radiogroup" aria-label="Level">
            {levels().map((l) => (
              <button key={l} role="radio" aria-checked={level === l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>
                {levelName(l)}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="newdoc-purpose">
        <span className="field-label">What are you making? (optional)</span>
        <textarea
          className="input"
          rows={3}
          value={purpose}
          placeholder="Its goal, audience and scope. If you fill this in, Amanuensis proposes an outline to start from."
          onChange={(e) => setPurpose(e.target.value)}
        />
      </label>
      <div className="modal-actions">
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => close({ title, mode, purpose, level })}>
          Create
        </button>
      </div>
    </div>
  );
}
