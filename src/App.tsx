import { UsageDialog, UsageMeter } from "./components/Usage";
import { ModelWarning } from "./components/ModelWarning";
import { useEffect, useState } from "react";
import { Assistant } from "./components/Assistant";
import { ColumnGrip, columns, columnStyle } from "./components/Columns";
import { Backstage } from "./components/Backstage";
import { DialogHost, Icon } from "./components/common";
import { askAmanuensis, EditorPane, saveNow } from "./components/EditorPane";
import { openHistory } from "./components/HistoryDialog";
import { Preview, printDocument } from "./components/Preview";
import { StudioHost } from "./components/FigureStudio";
import { ExportButton } from "./components/ExportDialog";
import { SettingsDialog } from "./components/Settings";
import { Sidebar } from "./components/Sidebar";
import { checkSelection, PRESETS, propose, researchSelection, reviewDocument, reviewParagraphAtCursor } from "./lib/amanuensis";
import { checkDocument, checkStore } from "./lib/checkup";
import { api } from "./lib/api";
import { app, backendLabel, editorRef, reportError } from "./lib/app";
import { joinFrontMatter } from "./lib/doc";
import { useStore } from "./lib/store";
import { connectTrace, setBackstage, traceStore } from "./lib/trace";

export function App() {
  const theme = useStore(app, (s) => s.theme);
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview) && !!docId;
  const backstage = useStore(traceStore, (s) => s.open);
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
    connectTrace(); // keeps the Behind the scenes button's count of calls in progress current
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.altKey && e.code === "KeyB") {
        e.preventDefault();
        setBackstage(!traceStore.get().open);
        return;
      }
      if (e.altKey && e.code === "KeyP") {
        e.preventDefault();
        if (app.get().docId) app.set((s) => ({ preview: !s.preview }));
        return;
      }
      // Nothing is written while the editor is out of sight.
      const editor = app.get().preview ? null : editorRef.current;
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

  // Another document opens for writing.
  useEffect(() => app.set({ preview: false }), [docId]);

  useEffect(() => {
    localStorage.setItem("am-sidebar", sidebar ? "1" : "0");
  }, [sidebar]);

  const showSidebar = sidebar && !focus;
  const showBackstage = backstage && !focus;
  const showPanel = (panel && !focus && !preview && docId) || showBackstage;
  return (
    <div className={`app ${showSidebar ? "with-sidebar" : ""} ${showPanel ? "with-panel" : ""} ${showBackstage ? "with-backstage" : ""} ${focus ? "focus" : ""}`} style={columnStyle(widths)}>
      {showSidebar && <Sidebar />}
      <main className="main">
        {showSidebar && <ColumnGrip side="left" column="side" label="Width of the document list" />}
        {showPanel && <ColumnGrip key={showBackstage ? "back" : "panel"} side="right" column={showBackstage ? "back" : "panel"} label="Width of the side panel" />}
        <TopBar panel={panel} setPanel={setPanel} />
        <div className={`stage ${preview ? "previewing" : ""}`}>
          <EditorPane />
          {preview && <Preview docId={docId!} />}
        </div>
        <StatusBar showRepeats={() => (setBackstage(false), setPanel(true), app.set({ focus: false, preview: false, tab: "checks" }))} />
      </main>
      {showBackstage ? <Backstage /> : showPanel && <Assistant />}
      <SettingsDialog />
      <UsageDialog />
      <StudioHost />
      <DialogHost />
      <Toast />
    </div>
  );
}

function TopBar({ panel, setPanel }: { panel: boolean; setPanel: (v: boolean) => void }) {
  const theme = useStore(app, (s) => s.theme);
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview);
  const download = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const { meta } = app.get();
    const blob = new Blob([joinFrontMatter(meta, editor.getMarkdown())], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${docId ?? "document"}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="topbar">
      {!focus && (
        <button className="icon-btn" onClick={() => app.set({ sidebar: !sidebar })} title="Documents (⌘\)">
          <Icon name="sidebar" />
        </button>
      )}
      {docId && (
        <div className="segmented view-tabs" role="tablist" aria-label="View">
          <button role="tab" aria-selected={!preview} className={preview ? "" : "on"} onClick={() => app.set({ preview: false })} title={preview ? "Back to writing (⌘⌥P)" : undefined}>
            Write
          </button>
          <button role="tab" aria-selected={preview} className={preview ? "on" : ""} onClick={() => app.set({ preview: true })} title="See the finished document (⌘⌥P)">
            Preview
          </button>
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
          <button className="icon-btn if-room" onClick={download} title="Download Markdown">
            <Icon name="download" />
          </button>
          <button className="icon-btn if-ample" onClick={printDocument} title="Print or save as PDF">
            <Icon name="print" />
          </button>
          {!preview && (<>
          <button className="icon-btn if-ample" onClick={() => void reviewDocument()} title="Review the whole document">
            <Icon name="sparkle" />
          </button>
          <button className="icon-btn if-ample" onClick={() => void checkDocument()} title="Check the whole document for contradictions, inconsistencies and slips">
            <Icon name="check" />
          </button>
          </>)}
        </>
      )}
      <BackstageButton />
      <button className={`icon-btn if-ample ${focus ? "on" : ""}`} onClick={() => app.set({ focus: !focus })} title="Focus mode (⌘.)">
        <Icon name="focus" />
      </button>
      <button className="icon-btn if-room" onClick={() => app.set({ theme: theme === "dark" ? "light" : "dark" })} title="Light / dark">
        <Icon name={theme === "dark" ? "sun" : "moon"} />
      </button>
      <button className="icon-btn" onClick={() => app.set({ settingsOpen: true })} title="Settings (⌘,)">
        <Icon name="gear" />
      </button>
      {!focus && !preview && docId && (
        <button className={`icon-btn ${panel ? "on" : ""}`} onClick={() => setPanel(!panel)} title="Amanuensis panel">
          <Icon name="panel" />
        </button>
      )}
    </div>
  );
}

function BackstageButton() {
  const open = useStore(traceStore, (s) => s.open);
  const running = useStore(traceStore, (s) => s.entries.filter((e) => e.status === "running").length);
  return (
    <button className={`icon-btn bs-btn ${open ? "on" : ""}`} onClick={() => setBackstage(!open)} title="Behind the scenes: see every exchange with the models (⌘⌥B)">
      <Icon name="pulse" />
      {running > 0 && <span className="bs-badge">{running}</span>}
    </button>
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
      <span>{words.toLocaleString()} words</span>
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
          {repeated} repeated passage{repeated === 1 ? "" : "s"}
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
