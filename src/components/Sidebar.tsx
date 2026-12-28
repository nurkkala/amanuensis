import { useEffect, useState } from "react";
import { WRITING_MODES, type WritingMode } from "../../shared/schemas";
import { api, type DocInfo } from "../lib/api";
import { app, reportError } from "../lib/app";
import { useStore } from "../lib/store";
import { confirmDialog, Icon, openDialog } from "./common";
import { saveNow } from "./EditorPane";

export function Sidebar() {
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

  const open = async (id: string) => {
    if (id === docId) return;
    await saveNow();
    app.set({ docId: id });
    localStorage.setItem("am-doc", id);
  };

  const create = async () => {
    const spec = await openDialog<{ title: string; mode: WritingMode }>({ title: "New document", body: (close) => <NewDoc close={close} /> });
    if (!spec) return;
    await saveNow();
    const { id } = await api.createDoc(spec.title, spec.mode);
    app.set({ docId: id });
    localStorage.setItem("am-doc", id);
    refresh();
  };

  const remove = async (d: DocInfo) => {
    if (!(await confirmDialog("Move to trash", `Move “${d.title}” to documents/.trash?`, "Move to trash"))) return;
    await api.deleteDoc(d.id);
    if (d.id === docId) app.set({ docId: null });
    refresh();
  };

  const shown = docs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <aside className="sidebar">
      <div className="brand">
        <Icon name="quill" size={20} />
        <span>Amanuensis</span>
      </div>
      <button className="btn btn-primary new-doc" onClick={create}>
        <Icon name="plus" size={14} /> New document
      </button>
      {docs.length > 5 && <input className="input input-small" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <nav className="doc-list">
        {shown.map((d) => (
          <div key={d.id} className={`doc-item ${d.id === docId ? "on" : ""}`} onClick={() => open(d.id)}>
            <div className="doc-item-title">{d.id === docId ? title || "Untitled" : d.title}</div>
            <div className="doc-item-meta">
              {d.mode[0]?.toUpperCase() + d.mode.slice(1)} · {d.words.toLocaleString()} words
            </div>
            <button className="icon-btn subtle doc-del" onClick={(e) => (e.stopPropagation(), remove(d))} aria-label={`Delete ${d.title}`}>
              <Icon name="trash" size={13} />
            </button>
          </div>
        ))}
      </nav>
      <div className="sidebar-foot muted small">Files live in ./documents as Markdown.</div>
    </aside>
  );
}

function NewDoc({ close }: { close: (v: unknown) => void }) {
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<WritingMode>("technical");
  const blurbs: Record<WritingMode, string> = {
    technical: "Docs, guides, API references: precision and consistent terms",
    scientific: "Papers, reports: calibrated claims, evidence, citations",
    engineering: "Specs and design docs: verifiable requirements, units",
    creative: "Fiction, essays: voice, imagery, rhythm",
    general: "Anything else",
  };
  return (
    <div className="modal-body">
      <input className="input input-big" autoFocus placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && close({ title, mode })} />
      <div className="mode-grid">
        {WRITING_MODES.map((m) => (
          <button key={m} className={`mode-card ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
            <span className="mode-name">{m[0].toUpperCase() + m.slice(1)}</span>
            <span className="muted small">{blurbs[m]}</span>
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => close({ title, mode })}>
          Create
        </button>
      </div>
    </div>
  );
}
