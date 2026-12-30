import { capital, counted, tally } from "../shared/counts";
import { UsageDialog, UsageMeter } from "./components/Usage";
import { ModelWarning } from "./components/ModelWarning";
import { useEffect, useRef, useState } from "react";
import { Assistant } from "./components/Assistant";
import { ColumnGrip, columns, columnStyle } from "./components/Columns";
import { DialogHost, Icon } from "./components/common";
import { askAmanuensis, EditorPane, saveNow } from "./components/EditorPane";
import { openHistory } from "./components/HistoryDialog";
import { Preview } from "./components/Preview";
import { StudioHost } from "./components/FigureStudio";
import { hideMarkdown, MarkdownView, showMarkdown } from "./components/MarkdownView";
import { ExportButton } from "./components/ExportDialog";
import { SettingsDialog } from "./components/Settings";
import { Sidebar } from "./components/Sidebar";
import { checkSelection, PRESETS, propose, researchSelection, reviewParagraphAtCursor } from "./lib/amanuensis";
import { checkStore } from "./lib/checkup";
import { api } from "./lib/api";
import { app, backendLabel, editorRef, reportError, type Tab } from "./lib/app";
import { useStore } from "./lib/store";
import { raw } from "./lib/saving";
import { connectTrace } from "./lib/trace";

export function App() {
  const theme = useStore(app, (s) => s.theme);
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview) && !!docId;
  const markdown = useStore(raw, (s) => s.text !== null) && !!docId;
  const tab = useStore(app, (s) => s.tab);
  const writing = !preview && !markdown;
  const [panel, setPanel] = useState(true);
  const widths = useStore(columns, (s) => s);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("am-theme", theme);
  }, [theme]);

  useEffect(() => {
    api
      .settings()
      .then((settings) => app.set({ settings }))
      .catch(reportError);
    api
      .docs()
      .then((docs) => {
        const last = localStorage.getItem("am-doc");
        const pick = docs.find((d) => d.id === last) ?? docs[0];
        if (pick) app.set({ docId: pick.id });
      })
      .catch(reportError);
    connectTrace(); // keeps the count of calls in progress current
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.altKey && e.code === "KeyB") {
        e.preventDefault();
        toScenes.current();
        return;
      }
      if (e.altKey && e.code === "KeyP") {
        e.preventDefault();
        if (app.get().docId) showView(app.get().preview ? "write" : "preview");
        return;
      }
      if (e.key === "/" && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (app.get().docId) showView(raw.get().text !== null ? "write" : "markdown");
        return;
      }
      // Nothing is written while the editor is out of sight.
      const editor = app.get().preview || raw.get().text !== null ? null : editorRef.current;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        void saveNow();
      } else if (k === "k" && !e.shiftKey && editor) {
        e.preventDefault();
        void askAmanuensis(editor);
      } else if (k === "j" && editor) {
        e.preventDefault();
        const p = PRESETS.find((x) => x.id === "continue")!;
        void propose(p.instruction, p.label, { replace: false });
      } else if (k === "enter" && e.shiftKey && editor) {
        e.preventDefault();
        reviewParagraphAtCursor();
      } else if (k === "e" && e.shiftKey && editor) {
        e.preventDefault();
        void researchSelection();
      } else if (k === "f" && e.shiftKey && editor) {
        e.preventDefault();
        checkSelection();
      } else if (k === ".") {
        e.preventDefault();
        app.set((s) => ({ focus: !s.focus }));
      } else if (k === "\\") {
        e.preventDefault();
        app.set((s) => ({ sidebar: !s.sidebar }));
      } else if (k === ",") {
        e.preventDefault();
        app.set({ settingsOpen: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // To the Activity tab, and back to the one before it.
  const before = useRef<Tab>("margin");
  useEffect(() => {
    if (tab !== "scenes") before.current = tab;
  }, [tab]);
  const showPanel = panel && !focus && writing && !!docId;
  const toScenes = useRef(() => {});
  toScenes.current = () => {
    if (!docId) return;
    if (showPanel && tab === "scenes") return app.set({ tab: before.current });
    showView("write");
    setPanel(true);
    app.set({ focus: false, tab: "scenes" });
  };

  // Another document opens for writing.
  useEffect(() => app.set({ preview: false }), [docId]);

  useEffect(() => {
    localStorage.setItem("am-sidebar", sidebar ? "1" : "0");
  }, [sidebar]);

  const showSidebar = sidebar && !focus;
  return (
    <div className={`app ${showSidebar ? "with-sidebar" : ""} ${showPanel ? "with-panel" : ""} ${focus ? "focus" : ""}`} style={columnStyle(widths)}>
      {showSidebar && <Sidebar />}
      <main className="main">
        {showSidebar && <ColumnGrip side="left" column="side" label="Width of the document list" />}
        {showPanel && <ColumnGrip side="right" column="panel" label="Width of the side panel" />}
        <TopBar panel={panel} setPanel={setPanel} />
        <div className={`stage ${writing ? "" : "previewing"}`}>
          <EditorPane />
          {preview && <Preview docId={docId!} />}
          {markdown && <MarkdownView />}
        </div>
        <StatusBar showRepeats={() => (showView("write"), setPanel(true), app.set({ focus: false, tab: "checks" }))} />
      </main>
      {showPanel && <Assistant />}
      <SettingsDialog />
      <UsageDialog />
      <StudioHost />
      <DialogHost />
      <Toast />
    </div>
  );
}

type View = "write" | "markdown" | "preview";
const VIEWS: { id: View; label: string; title: string }[] = [
  { id: "write", label: "Write", title: "Write in the formatted document" },
  { id: "markdown", label: "Markdown", title: "See and edit the file itself (⌘/)" },
  { id: "preview", label: "Preview", title: "See the finished document (⌘⌥P)" },
];

function showView(view: View) {
  if (view === "markdown") return showMarkdown();
  hideMarkdown();
  app.set({ preview: view === "preview" });
}

function TopBar({ panel, setPanel }: { panel: boolean; setPanel: (v: boolean) => void }) {
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview);
  const markdown = useStore(raw, (s) => s.text !== null);
  const view: View = markdown ? "markdown" : preview ? "preview" : "write";
  return (
    <div className="topbar">
      {!focus && (
        <button className="icon-btn" onClick={() => app.set({ sidebar: !sidebar })} title="Documents (⌘\)">
          <Icon name="sidebar" />
        </button>
      )}
      {docId && (
        <div className="segmented view-tabs" role="tablist" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? "on" : ""} title={v.title} onClick={() => showView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      )}
      {docId && <SaveMark key={docId} />}
      <span className="grow" />
      {docId && (
        <>
          <button className="icon-btn" onClick={openHistory} title="History: earlier versions">
            <Icon name="history" />
          </button>
          <ExportButton />
        </>
      )}
      <button className={`icon-btn ${focus ? "on" : ""}`} onClick={() => app.set({ focus: !focus })} title="Focus mode (⌘.)">
        <Icon name="focus" />
      </button>
      <button className="icon-btn" onClick={() => app.set({ settingsOpen: true })} title="Settings (⌘,)">
        <Icon name="gear" />
      </button>
      {!focus && view === "write" && docId && (
        <button className={`icon-btn ${panel ? "on" : ""}`} onClick={() => setPanel(!panel)} title="Amanuensis panel">
          <Icon name="panel" />
        </button>
      )}
    </div>
  );
}

/** A dot while something is unsaved, then a check mark that fades. The browser tab has the dot too. */
function SaveMark() {
  const save = useStore(app, (s) => s.saveState);
  const title = useStore(app, (s) => s.meta.title.trim());
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (save !== "saved") setChanged(true);
  }, [save]);
  useEffect(() => {
    document.title = `${save === "saved" ? "" : "• "}${title || "Untitled"}`;
  }, [save, title]);
  useEffect(() => () => void (document.title = "Amanuensis"), []);
  const stuck = save === "error" || save === "conflict";
  if (save === "saved")
    return changed ? (
      <span className="save-mark done" title="Saved">
        <Icon name="check" size={14} />
      </span>
    ) : null;
  return <span className={`save-mark ${stuck ? "stuck" : ""}`} title={stuck ? "Not saved" : "Not saved yet"} />;
}

function StatusBar({ showRepeats }: { showRepeats: () => void }) {
  const words = useStore(app, (s) => s.words);
  const save = useStore(app, (s) => s.saveState);
  const activity = useStore(app, (s) => s.activity);
  const mode = useStore(app, (s) => s.settings?.watch.mode);
  const settings = useStore(app, (s) => s.settings);
  const docId = useStore(app, (s) => s.docId);
  const repeated = useStore(checkStore, (s) => s.repeated);
  const markdown = useStore(raw, (s) => s.text !== null);
  if (!docId) return null;
  const busy = activity.reviewing + activity.checking + activity.researching;
  const cycle = () => {
    if (!settings) return;
    const next = settings.watch.mode === "off" ? "pauses" : settings.watch.mode === "pauses" ? "active" : "off";
    const s = { ...settings, watch: { ...settings.watch, mode: next } } as typeof settings;
    api.saveSettings(s).then((saved) => app.set({ settings: saved })).catch(reportError);
  };
  return (
    <div className="statusbar">
      {!markdown && <span>{tally(words, "word")}</span>}
      <span className={`save save-${save}`}>{save === "saved" ? "Saved" : save === "saving" ? "Saving…" : save === "dirty" ? "Edited" : save === "conflict" ? "Not saved: changed elsewhere" : "Not saved, trying again"}</span>
      <span className="grow" />
      <ModelWarning />
      {activity.error && (
        <button className="status-error" onClick={() => app.set((s) => ({ activity: { ...s.activity, error: "" } }))} title={activity.error}>
          ⚠ {activity.error.slice(0, 90)}
          {activity.error.length > 90 ? "…" : ""} ✕
        </button>
      )}
      {repeated > 0 && (
        <button className="status-repeats" title="Passages or figures are in this document more than once. Click to compare the copies." onClick={showRepeats}>
          {capital(counted(repeated, "repeated passage"))}
        </button>
      )}
      <UsageMeter />
      <button className="watch-toggle" onClick={cycle} title="Click to change how actively Amanuensis watches">
        <span className={`pulse ${busy ? "busy" : ""} ${mode === "off" ? "off" : ""}`} />
        {mode === "off" ? "Watching off" : mode === "active" ? "Watching actively" : "Watching on pauses"}
        <span className="muted"> · {backendLabel("watcher")}</span>
      </button>
    </div>
  );
}

function Toast() {
  const toast = useStore(app, (s) => s.toast);
  return toast ? <div className="toast">{toast}</div> : null;
}
