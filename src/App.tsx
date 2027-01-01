import { EditorialProgress } from "./components/EditorialProgress";
import { NavigationArrows } from "./components/NavigationArrows";
import { workspaceNavigation } from "./lib/navigation";
import { WriteFind } from "./components/WriteFind";
import type { TourRequest } from "./lib/discovery";
import { Help } from "./components/Help";
import { reviewAccess } from "./lib/privacy";
import { reviewProgress } from "./lib/editorial";
import {Privacy} from "./components/Privacy";
import { tally } from "../shared/counts";
import { UsageDialog } from "./components/Usage";
import { ModelWarning } from "./components/ModelWarning";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Assistant } from "./components/Assistant";
import { ColumnGrip, columns, columnStyle } from "./components/Columns";
import { DialogHost, Icon } from "./components/common";
import { askAmanuensis, EditorPane, saveNow } from "./components/EditorPane";
import { openHistory } from "./components/HistoryDialog";
import { studio } from "./lib/studio/open";
import { hideMarkdown, MarkdownView, showMarkdown } from "./components/MarkdownView";
import { useContents, type ContentsState } from "./components/useContents";
import { CurrentLocation } from "./components/CurrentLocation";
import { checkSelection, PRESETS, propose, researchSelection, reviewParagraphAtCursor } from "./lib/amanuensis";

import { api } from "./lib/api";
import { app, backendLabel, editorRef, reportError, toast, type Tab } from "./lib/app";
import { useStore } from "./lib/store";
import { raw } from "./lib/saving";
import { connectTrace } from "./lib/trace";

import { trainingFrame } from "./training/boot";
const Tours = lazy(() => import("./training/Tours"));
const Contents = lazy(() => import("./components/Contents"));
const Preview = lazy(() => import("./components/Preview").then(m => ({ default: m.Preview })));
const StudioHost = lazy(() => import("./components/FigureStudio").then(m => ({ default: m.StudioHost })));
const SettingsDialog = lazy(() => import("./components/Settings").then(m => ({ default: m.SettingsDialog })));


function browseTools(setPanel: (open: boolean) => void) {
  setPanel(true);
  app.set({ focus: false });
  void import("./components/DeskCommands").then((m) => m.commands()).catch(reportError);
}

export function App() {
  const studioOpen = useStore(studio, s => !!s.session || s.suggesting);
  const settingsOpen = useStore(app, s => s.settingsOpen);
  const theme = useStore(app, (s) => s.theme);
  const focus = useStore(app, (s) => s.focus);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview) && !!docId;
  const markdown = useStore(raw, (s) => s.text !== null) && !!docId;
  const tab = useStore(app, (s) => s.tab);
  const writing = !preview && !markdown;
  const [loaded, setLoaded] = useState(false);
  const contents = useContents(docId, focus || !loaded);
  const [training, openTours] = useState<TourRequest>();
  useEffect(()=>{
    const show=(e:Event)=>openTours((e as CustomEvent<TourRequest>).detail??{});
    window.addEventListener("am-tours",show);
    return ()=>window.removeEventListener("am-tours",show);
  },[]);
  const [panel, setPanel] = useState(true);
  useEffect(()=>{
    const ask=()=>{setPanel(true); app.set({focus:false,tab:"write"}); requestAnimationFrame(()=>document.getElementById("workspace-ask")?.focus());};
    const reveal=()=>setPanel(true);
    window.addEventListener("am-desk-tool",reveal);
    window.addEventListener("am-ask",ask);
    return ()=>{window.removeEventListener("am-ask",ask);window.removeEventListener("am-desk-tool",reveal)};
  },[]);
  const proposalId = useStore(app,s=>s.proposal?.id);
  useEffect(()=>{
    if (proposalId) { setPanel(true); app.set({focus:false,tab:"write"}); }
  },[proposalId]);
  const widths = useStore(columns, (s) => s);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("am-theme", theme);
  }, [theme]);

  useEffect(() => {
    api
      .settings()
      .then((settings) => app.set({ settings }))
      .catch(() => toast("Could not load model settings. Open Local only to retry."));
    api
      .docs()
      .then((docs) => {
        const last = new URLSearchParams(location.search).get("doc") ?? localStorage.getItem("am-doc");
        const pick = docs.find((d) => d.id === last) ?? docs[0];
        if (pick) app.set({ docId: pick.id });
      })
      .catch(reportError)
      .finally(() => setLoaded(true));
    connectTrace(); // keeps the count of calls in progress current
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.shiftKey && e.code==="KeyP" && app.get().docId && !app.get().preview && raw.get().text===null && !document.querySelector('[role="dialog"],dialog[open]')) {
        e.preventDefault();
        browseTools(setPanel);
        return;
      }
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
      if (k === "f" && !e.shiftKey && !e.altKey && !e.defaultPrevented && editor && app.get().docId && !document.querySelector('[role="dialog"],dialog[open]')) {
        e.preventDefault();
        window.dispatchEvent(new Event("am-write-find"));
      } else if (k === "s") {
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
      } else if (k === ",") {
        e.preventDefault();
        if(app.get().settings) app.set({ settingsOpen: true }); else reviewAccess();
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
  useEffect(() => {
    if (tab !== "write") {
      setPanel(true);
      app.set({focus:false});
    }
  },[tab]);
  const showPanel = panel && !focus && writing && !!docId;
  const toScenes = useRef(() => {});
  toScenes.current = () => {
    if (!docId) return;
    if (showPanel && tab === "scenes") return app.set({ tab: before.current });
    showView("write");
    setPanel(true);
    app.set({ focus: false, tab: "scenes" });
  };

  useEffect(() => {
    const url = new URL(location.href);
    if (docId && url.searchParams.has("doc")) {
      url.searchParams.set("doc", docId);
      history.replaceState(null, "", url);
    }
  }, [docId]);

  // Another document opens for writing.
  useEffect(() => app.set({ preview: false }), [docId]);

  return (
    <div className={`app writing-desk ${contents.docked ? "with-sidebar" : ""} ${showPanel ? "with-panel" : ""} ${focus ? "focus" : ""}`} style={columnStyle(widths)}>
      {contents.drawer && <div className="contents-shade" aria-hidden="true" onClick={contents.close} />}
      {contents.open && <Suspense fallback={contents.docked ? <aside /> : null}>
        <Contents key={docId} state={contents} />
      </Suspense>}
      <main className="main">
        {contents.docked && docId && <ColumnGrip side="left" column="side" label="Width of contents" />}
        {showPanel && <ColumnGrip side="right" column="panel" label="Width of the side panel" />}
        <TopBar panel={panel} setPanel={setPanel} contents={contents} />
        {writing && docId && <WriteFind key={docId} />}
        <div className={`stage ${writing ? "" : "previewing"}`}>
          <EditorPane />
          {preview && <Suspense fallback={null}><Preview docId={docId!} /></Suspense>}
          {markdown && <MarkdownView />}
        </div>
        {docId && !showPanel && <EditorialProgress reveal={() => setPanel(true)} />}
        <StatusBar contents={contents} />
      </main>
      {docId && <Assistant hidden={!showPanel}/>}
      {settingsOpen && <Suspense fallback={null}><SettingsDialog /></Suspense>}
      <UsageDialog />
      {studioOpen && <Suspense fallback={null}><StudioHost /></Suspense>}
      <DialogHost />
      <Toast />
      {training && !trainingFrame && <Suspense fallback={null}><Tours request={training} close={()=>openTours(undefined)}
        canTry={!!docId && writing && !proposalId} /></Suspense>}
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

function TopBar({
  panel,
  setPanel,
  contents,
}: {
  contents: ContentsState;
  panel: boolean;
  setPanel: (v: boolean) => void;
}) {
  const offline = useStore(app, (s) => s.settings?.offline);
  const focus = useStore(app, (s) => s.focus);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview);
  const markdown = useStore(raw, (s) => s.text !== null);
  const proposing = useStore(app, (s) => !!s.proposal);
  const view: View = markdown ? "markdown" : preview ? "preview" : "write";
  return (
    <div className="topbar">
      <div className="bar-navigation">
        {!focus && (
          <button
            className="icon-btn contents-toggle"
            aria-label={docId ? "Contents" : "Documents"}
            aria-expanded={contents.open}
            aria-controls={contents.open ? "desk-contents" : undefined}
            onClick={contents.toggle}
            title={(docId ? "Contents" : "Documents") + " (⌘\\)"}
          >
            <Icon name="sidebar" />
          </button>
        )}
        {docId && <NavigationArrows state={workspaceNavigation} name="Workspace" disabled={proposing} />}
        {docId && (
          <div className="segmented view-tabs" role="tablist" aria-label="View">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                role="tab"
                aria-selected={view === v.id}
                className={view === v.id ? "on" : ""}
                title={v.title}
                onClick={() => showView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        {docId && <SaveMark key={docId} />}
      </div>
      <div className="bar-actions">
        {docId && (
          <div className="bar-group">
            {view === "write" && (
              <button
                className="icon-btn"
                title="Find in manuscript (⌘F)"
                aria-label="Find in manuscript"
                onClick={() => window.dispatchEvent(new Event("am-write-find"))}
              >
                <Icon name="search" size={18} />
              </button>
            )}

            <button className="icon-btn" onClick={openHistory} title="History: earlier versions">
              <Icon name="history" />
            </button>
            <button
              className="icon-btn"
              title="Export to Word, PDF and more"
              onClick={() => {
                void import("./components/ExportDialog")
                  .then((m) => {
                    if (app.get().docId === docId) return m.openExport(docId);
                    return;
                  })
                  .catch(reportError);
              }}
            >
              <Icon name="export" />
            </button>
          </div>
        )}
        <div className="bar-group">
          <button
            className={`icon-btn ${focus ? "on" : ""}`}
            onClick={() => app.set({ focus: !focus })}
            title="Focus mode (⌘.)"
          >
            <Icon name="focus" />
          </button>
          {!focus && view === "write" && docId && (
            <button
              className={`icon-btn ${panel ? "on" : ""}`}
              onClick={() => setPanel(!panel)}
              title="Amanuensis panel"
            >
              <Icon name="panel" />
            </button>
          )}
        </div>
        <div className="bar-group">
          <button
            className="icon-btn"
            onClick={() => (app.get().settings ? app.set({ settingsOpen: true }) : reviewAccess())}
            title="Settings (⌘,)"
          >
            <Icon name="gear" />
          </button>
          <Help browse={docId && view === "write" && !proposing ? () => browseTools(setPanel) : undefined} />
        </div>
        {offline && <strong>Offline</strong>}
        <Privacy />
      </div>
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

function StatusBar({ contents }: { contents: ContentsState }) {
  const preview = useStore(app, (s) => s.preview);
  const focus = useStore(app, (s) => s.focus);
  const words = useStore(app, (s) => s.words);
  const save = useStore(app, (s) => s.saveState);
  const activity = useStore(app, (s) => s.activity);
  const phase = useStore(reviewProgress, s => s.phase);
  const suspended = phase === "paused" || phase === "cancelled" || phase === "error" || phase === "blocked";
  const mode = useStore(app, (s) => s.settings?.watch.mode);
  const settings = useStore(app, (s) => s.settings);
  const docId = useStore(app, (s) => s.docId);
  const markdown = useStore(raw, (s) => s.text !== null);
  if (!docId) return null;
  const busy = activity.reviewing + activity.checking + activity.researching;
  const watchLabel = mode === "off" || settings?.offline ? "Watching off"
    : phase === "blocked" ? "Watcher blocked"
    : suspended ? "Watching paused"
    : mode === "active" ? "Watching actively" : "Watching on pauses";
  const cycle = () => {
    if (!settings) return;
    const next = settings.watch.mode === "off" ? "pauses" : settings.watch.mode === "pauses" ? "active" : "off";
    const s = { ...settings, watch: { ...settings.watch, mode: next } } as typeof settings;
    api.saveSettings(s).then((saved) => app.set({ settings: saved })).catch(reportError);
  };
  return (
    <div className="statusbar">
      {!markdown && !preview && !focus && <CurrentLocation key={docId} contents={contents} />}
      {!markdown && <span className="word-count">{tally(words, "word")}</span>}
      <span className={`save save-${save}`}>{save === "saved" ? "Saved" : save === "saving" ? "Saving…" : save === "dirty" ? "Edited" : save === "conflict" ? "Not saved: changed elsewhere" : "Not saved, trying again"}</span>
      <span className="grow" />
      <ModelWarning />
      {activity.error && (
        <button className="status-error" onClick={() => app.set((s) => ({ activity: { ...s.activity, error: "" } }))} title={activity.error}>
          ⚠ {activity.error.slice(0, 90)}
          {activity.error.length > 90 ? "…" : ""} ✕
        </button>
      )}
      <button className="watch-toggle" onClick={cycle} title="Click to change how actively Amanuensis watches">
        <span className={`pulse ${busy ? "busy" : ""} ${mode === "off" || settings?.offline || suspended ? "off" : ""}`} />
        {watchLabel}
        <span className="muted"> · {backendLabel("watcher")}</span>
      </button>
    </div>
  );
}

function Toast() {
  const toast = useStore(app, (s) => s.toast);
  return toast ? <div className="toast">{toast}</div> : null;
}
