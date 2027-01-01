import { EditorialProgress } from "./EditorialProgress";
import { ToolIntro } from "./ToolIntro";
import { loadUsage, usageStore } from "../lib/usage";
import { ResearchTab } from "./ResearchTab";
import { counted, everyOne } from "../../shared/counts";
import { authorText } from "../lib/models";

import type { Editor } from "@tiptap/core";
import { lazy, Suspense, useEffect, useReducer, useState } from "react";
import { annoState, dispatchAnno, type Annotation } from "../editor/annotations";
import { checkAlignment, reviewDocument, reviewParagraphAtCursor } from "../lib/amanuensis";
import { stream } from "../lib/api";

import {
  app,
  backendLabel,
  documentSignal,
  docContext,
  editorRef,
  rememberSources,
  type ChatMessage,
  type Tab,
} from "../lib/app";
import { uid, useStore } from "../lib/store";

import { ClaimCard, SuggestionCard } from "./cards";
import { confirmDialog, Icon, Spinner } from "./common";

import { ChecksTab, LearnCard } from "./ChecksTab";
import { chatLibrary } from "../lib/library";

const Companion = lazy(() => import("./Companion"));
const Backstage = lazy(() => import("./Backstage").then((m) => ({ default: m.Backstage })));
const OutlineTab = lazy(() => import("./OutlineTab").then((m) => ({ default: m.OutlineTab })));
const SourcesTab = lazy(() => import("./SourcesTab").then((m) => ({ default: m.SourcesTab })));

/** Re-render on every editor transaction (annotations live in editor state). */
export function useEditorTick(): Editor | null {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const editor = editorRef.current;
  useEffect(() => {
    if (!editor) return;
    editor.on("transaction", bump);
    return () => {
      editor.off("transaction", bump);
    };
  }, [editor]);
  // The editor is created after first render; poll briefly until it exists.
  useEffect(() => {
    if (editor) return;
    const t = setInterval(() => editorRef.current && bump(), 200);
    return () => clearInterval(t);
  }, [editor]);
  return editor;
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "margin", label: "Annotations", icon: "margin" },
  { id: "outline", label: "Outline", icon: "outline" },
  { id: "checks", label: "Checks", icon: "check" },
  { id: "research", label: "Research", icon: "flask" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "sources", label: "Sources", icon: "book" },
  { id: "scenes", label: "Activity", icon: "pulse" },
];

export function Assistant({ hidden = false }: { hidden?: boolean }) {
  const tab = useStore(app, (s) => s.tab);
  const id = useStore(app, (s) => s.docId);
  const editor = useEditorTick();
  const annos = editor ? annoState(editor).annos : [];
  const title = TABS.find((t) => t.id === tab && t.id !== "chat")?.label;
  const progress = hidden ? null : <EditorialProgress count={annos.length} open={tab === "margin"} />;
  return (
    <aside hidden={hidden} className="assistant companion" aria-label="Amanuensis">
      <Suspense fallback={<Spinner />}>
        <div className="companion-body" hidden={!!title}>
          {editor && id && (
            <Companion progress={!title && progress} key={id} editor={editor} id={id} send={sendChat} stop={() => chatCtl?.abort()} />
          )}
        </div>
      </Suspense>
      {title && (
        <>
          <header className="companion-head">
            <button className="desk-back" onClick={() => app.set({ tab: "write" })}>
              ‹ Back
            </button>
            {tab === "scenes" ? (
              <>
                <span className="grow">Behind the scenes</span>
                <button
                  className="btn btn-small"
                  onClick={() => {
                    usageStore.set({ open: true });
                    void loadUsage();
                  }}
                >
                  Usage
                </button>
              </>
            ) : (
              title
            )}
          </header>
          {progress}
          <Suspense fallback={<Spinner />}>
            {(tab === "scenes" ||
              tab === "checks" ||
              tab === "research" ||
              tab === "sources" ||
              tab === "margin" ||
              tab === "outline") && <ToolIntro id={tab} />}
            {tab === "scenes" ? (
              <Backstage />
            ) : (
              <div className="tab-body">
                {tab === "margin" && <Margin annos={annos} />}
                {tab === "outline" && <OutlineTab />}
                {tab === "checks" && <ChecksTab />}
                {tab === "research" && <ResearchTab />}
                {tab === "sources" && <SourcesTab />}
              </div>
            )}
          </Suspense>
        </>
      )}
    </aside>
  );
}

// ------------------------------------------------------------------ margin

function Margin({ annos }: { annos: Annotation[] }) {
  const [filter, setFilter] = useState<"all" | "suggestion" | "claim">("all");
  const activity = useStore(app, (s) => s.activity);
  const mode = useStore(app, (s) => s.settings?.watch.mode ?? "pauses");
  const docMode = useStore(app, (s) => s.meta.mode);
  const shown = annos.filter((a) => filter === "all" || a.type === filter);
  const hover = (id: string | null) => editorRef.current && dispatchAnno(editorRef.current, { type: "hover", id });
  const suggestions = annos.filter((a) => a.type === "suggestion");
  return (
    <div className="margin">
      <div className="watch-head">
        <div className={`watch-state ${mode === "off" ? "off" : ""}`}>
          <span className={`pulse ${activity.reviewing || activity.checking ? "busy" : ""}`} />
          <div>
            <div className="watch-title">
              {activity.reviewing
                ? "Reading what you wrote…"
                : activity.checking
                  ? `Checking ${counted(activity.checking, "claim")}…`
                  : mode === "off"
                    ? "Not watching"
                    : "Watching as you write"}
            </div>
            <div className="muted small">{backendLabel("watcher")}</div>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-small" onClick={reviewParagraphAtCursor} title="⌘⇧↵">
            Review paragraph
          </button>
          <button className="btn btn-small" onClick={reviewDocument}>
            Review document
          </button>
          {docMode === "curriculum" && (
            <button
              className="btn btn-small"
              onClick={() => void checkAlignment()}
              title="Map outcomes to where they're taught, practised and assessed"
            >
              Check alignment
            </button>
          )}
        </div>
      </div>
      <LearnCard />
      {annos.length > 0 && (
        <div className="filter-row">
          {(["all", "suggestion", "claim"] as const).map((f) => (
            <button key={f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
              {f === "all"
                ? `All ${annos.length}`
                : f === "suggestion"
                  ? `Suggestions ${suggestions.length}`
                  : `Claims ${annos.length - suggestions.length}`}
            </button>
          ))}
          <span className="grow" />
          {suggestions.length > 1 && (
            <button
              className="btn btn-ghost btn-small"
              onClick={async () => {
                if (
                  await confirmDialog(
                    "Clear suggestions",
                    `Dismiss ${everyOne(suggestions.length, "suggestion")}?`,
                    suggestions.length === 2 ? "Dismiss both" : "Dismiss all",
                  )
                )
                  dispatchAnno(editorRef.current!, { type: "remove", ids: suggestions.map((a) => a.id) });
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}
      {shown.length === 0 && (
        <div className="hint-box">
          <Icon name="nib" size={22} />
          <p>
            {mode === "off"
              ? "Watching is off. Use Review paragraph, or turn watching on in Settings."
              : "The Watcher reads near your cursor first. Suggestions and factual claims appear here and in the text. You can confirm a claim yourself or ask for a check."}
          </p>
          <p className="muted small">
            Select text for Improve, Check and Research. Type / for blocks, equations and drafting. ⌘K asks
            anything.
          </p>
        </div>
      )}
      <div className="cards">
        {shown.map((a) => (
          <div key={a.id} onMouseEnter={() => hover(a.id)} onMouseLeave={() => hover(null)}>
            {a.type === "suggestion" ? <SuggestionCard anno={a} /> : <ClaimCard anno={a} />}
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ chat

let chatCtl: AbortController | null = null;

export async function sendChat(
  text: string,
  markdown: string,
  web: boolean,
  backend: string,
  scoped: boolean,
  prior: ChatMessage[] = [],
  thread?: string,
  target?: ChatMessage["target"],
) {
  const user: ChatMessage = { thread, target, id: uid(), role: "user", content: text };
  const reply: ChatMessage = { thread, id: uid(), role: "assistant", content: "", streaming: true, sources: [] };
  const history = [...app.get().chat, user];
  app.set({ chat: [...history, reply] });
  const patch = (p: Partial<ChatMessage>) =>
    app.set((s) => ({ chat: s.chat.map((m) => (m.id === reply.id ? { ...m, ...p } : m)) }));
  const current = () => app.get().chat.find((m) => m.id === reply.id)!;
  const ctl = new AbortController();
  chatCtl = ctl;
  const signal = AbortSignal.any([ctl.signal, documentSignal()]);
  try {
    await stream(
      "/api/chat",
      {
        context: docContext(),
        desk: true,
        markdown,
        messages: (scoped ? [...prior, user] : history).map((m) => ({ role: m.role, content: m.content })),
        web,
        backend,
        ...chatLibrary(),
      },
      (e) => {
        if (signal.aborted || !current()) return;
        if (e.type === "text") patch({ content: current().content + e.text, status: undefined });
        else if (e.type === "status") patch({ status: e.text });
        else if (e.type === "author") patch({ by: authorText(e.author), at: e.author.at });
        else if (e.type === "source") {
          patch({ sources: [...(current().sources ?? []), e.source] });
          rememberSources([e.source]);
        }
      },
      signal,
    );
    patch({ streaming: false, status: undefined });
  } catch (err) {
    patch({ streaming: false, status: undefined, error: signal.aborted ? "Stopped." : (err as Error).message });
  }
}
