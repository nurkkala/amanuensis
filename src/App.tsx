import type { TourRequest } from "./lib/discovery";
import { Help } from "./components/Help";
import {access} from "./lib/privacy";
import {identity,localCandidate} from "../shared/privacy";
import {Privacy} from "./components/Privacy";
import { capital, counted, tally } from "../shared/counts";
import { UsageDialog, UsageMeter } from "./components/Usage";
import { ModelWarning } from "./components/ModelWarning";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Assistant } from "./components/Assistant";
import { ColumnGrip, columns, columnStyle } from "./components/Columns";
import { DialogHost, Icon } from "./components/common";
import { askAmanuensis, EditorPane, saveNow } from "./components/EditorPane";
import { openHistory } from "./components/HistoryDialog";
import { studio } from "./lib/studio/open";
import { hideMarkdown, MarkdownView, showMarkdown } from "./components/MarkdownView";
import { Sidebar } from "./components/Sidebar";
import { checkSelection, PRESETS, propose, researchSelection, reviewParagraphAtCursor } from "./lib/amanuensis";
import { checkStore } from "./lib/checkup";
import { api } from "./lib/api";
import { app, backendLabel, editorRef, reportError, type Tab } from "./lib/app";
import { useStore } from "./lib/store";
import { deskMode } from "./lib/deskMode";
import { raw, readyToLeave } from "./lib/saving";
import { connectTrace } from "./lib/trace";

import { trainingFrame } from "./training/boot";
const Tours = lazy(() => import("./training/Tours"));
const Contents = lazy(() => import("./components/Contents"));
const Preview = lazy(() => import("./components/Preview").then(m => ({ default: m.Preview })));
const StudioHost = lazy(() => import("./components/FigureStudio").then(m => ({ default: m.StudioHost })));
const SettingsDialog = lazy(() => import("./components/Settings").then(m => ({ default: m.SettingsDialog })));
import {trace,evidence} from "./components/openTrace";

export function App() {
  const studioOpen = useStore(studio, s => !!s.session || s.suggesting);
  const settingsOpen = useStore(app, s => s.settingsOpen);
  const theme = useStore(app, (s) => s.theme);
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview) && !!docId;
  const markdown = useStore(raw, (s) => s.text !== null) && !!docId;
  const tab = useStore(app, (s) => s.tab);
  const writing = !preview && !markdown;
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
    if (deskMode && proposalId) { setPanel(true); app.set({focus:false,tab:"write"}); }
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
      .catch(reportError);
    api
      .docs()
      .then((docs) => {
        const last = new URLSearchParams(location.search).get("doc") ?? localStorage.getItem("am-doc");
        const pick = docs.find((d) => d.id === last) ?? docs[0];
        if (pick) app.set({ docId: pick.id });
        else app.set({sidebar:true});
      })
      .catch(reportError);
    connectTrace(); // keeps the count of calls in progress current
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (deskMode && e.shiftKey && e.code==="KeyP" && app.get().docId && !app.get().preview && raw.get().text===null && !document.querySelector('[role="dialog"],dialog[open]')) {
        e.preventDefault();
        setPanel(true);
        app.set({focus:false});
        void import("./components/DeskCommands").then(m=>m.commands());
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
  useEffect(() => {
    if (deskMode && tab !== "write") {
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

  useEffect(() => {
    localStorage.setItem(deskMode ? "am-desk-sidebar" : "am-sidebar", sidebar ? "1" : "0");
  }, [sidebar]);

  const showSidebar = sidebar && !focus;
  return (
    <div className={`app ${deskMode ? "writing-desk" : ""} ${showSidebar ? "with-sidebar" : ""} ${showPanel ? "with-panel" : ""} ${focus ? "focus" : ""}`} style={columnStyle(widths)}>
      {showSidebar && (deskMode && docId ? <Suspense fallback={<aside />}><Contents key={docId}/></Suspense> : <Sidebar />)}
      <main className="main">
        {showSidebar && <ColumnGrip side="left" column="side" label={deskMode ? "Width of contents" : "Width of the document list"} />}
        {showPanel && <ColumnGrip side="right" column="panel" label="Width of the side panel" />}
        <TopBar panel={panel} setPanel={setPanel} />
        <div className={`stage ${writing ? "" : "previewing"}`}>
          <EditorPane />
          {preview && <Suspense fallback={null}><Preview docId={docId!} /></Suspense>}
          {markdown && <MarkdownView />}
        </div>
        <StatusBar showRepeats={() => (showView("write"), setPanel(true), app.set({ focus: false, tab: "checks" }))} />
      </main>
      {(showPanel || (deskMode && docId)) && <Assistant hidden={!showPanel}/>}
      {settingsOpen && <Suspense fallback={null}><SettingsDialog /></Suspense>}
      <UsageDialog />
      {studioOpen && <Suspense fallback={null}><StudioHost /></Suspense>}
      <DialogHost />
      <Toast />
      {training && !trainingFrame && <Suspense fallback={null}><Tours request={training} close={()=>openTours(undefined)}
        canTry={!!docId && deskMode && writing && !proposalId} /></Suspense>}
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
  const offline=useStore(app,s=>s.settings?.offline);
  const focus = useStore(app, (s) => s.focus);
  const sidebar = useStore(app, (s) => s.sidebar);
  const docId = useStore(app, (s) => s.docId);
  const preview = useStore(app, (s) => s.preview);
  const markdown = useStore(raw, (s) => s.text !== null);
  const view: View = markdown ? "markdown" : preview ? "preview" : "write";
  return (
    <div className="topbar">
      {!focus && (
        <button className="icon-btn" onClick={() => app.set({ sidebar: !sidebar })} title={deskMode ? "Contents" : "Documents (⌘\)"}>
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
          {!deskMode && view === "write" && <button className="btn btn-small btn-ghost" onClick={()=>trace()}>Trace</button>}
          {!deskMode && view === "write" && <button className="btn btn-small btn-ghost" title="Explore claims, citations and figures" onClick={()=>evidence()}>Evidence map</button>}
          <button className="icon-btn" onClick={openHistory} title="History: earlier versions">
            <Icon name="history" />
          </button>
          <button className="icon-btn" title="Export to Word, PDF and more" onClick={() => {
            void import("./components/ExportDialog").then(m => {
              if (app.get().docId === docId) return m.openExport(docId);
              return;
            }).catch(reportError);
          }}><Icon name="export" /></button>
        </>
      )}
      <button className="btn btn-small btn-ghost desk-switch" onClick={async () => {
        if (!(await readyToLeave())) return;
        const url = new URL(location.href);
        url.searchParams.delete("desk");
        if (deskMode) url.searchParams.set("classic","1");
        else url.searchParams.delete("classic");
        if (docId) url.searchParams.set("doc", docId);
        location.assign(url.href);
      }}>{deskMode ? "Classic" : "Writing desk"}</button>
      <button className={`icon-btn ${focus ? "on" : ""}`} onClick={() => app.set({ focus: !focus })} title="Focus mode (⌘.)">
        <Icon name="focus" />
      </button>
      {!trainingFrame && <Help />}
      <Privacy/>{offline&&<strong>Offline</strong>}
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
  const trust=useStore(access,s=>s.trust);
  const watcher=useStore(app,s=>s.settings?.backends.find(b=>b.id===s.settings?.roles.watcher));
  const blocked=watcher&&watcher.kind!=="demo"&&(!localCandidate(watcher)||identity(watcher)!==trust);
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
      {!deskMode && repeated > 0 && (
        <button className="status-repeats" title="Passages or figures are in this document more than once. Click to compare the copies." onClick={showRepeats}>
          {capital(counted(repeated, "repeated passage"))}
        </button>
      )}
      {!deskMode && <UsageMeter />}
      <button className="watch-toggle" onClick={cycle} title="Click to change how actively Amanuensis watches">
        <span className={`pulse ${busy ? "busy" : ""} ${mode === "off" ? "off" : ""}`} />
        {mode === "off" ? "Watching off" : blocked ? "Watcher paused for privacy" : mode === "active" ? "Watching actively" : "Watching on pauses"}
        <span className="muted"> · {backendLabel("watcher")}</span>
      </button>
    </div>
  );
}

function Toast() {
  const toast = useStore(app, (s) => s.toast);
  return toast ? <div className="toast">{toast}</div> : null;
}
