import { ToolIntro } from "./ToolIntro";
import { loadUsage, usageStore } from "../lib/usage";
import { ResearchTab } from "./ResearchTab";
import { capital, counted, everyOne, tally } from "../../shared/counts";
import { authorText } from "../lib/models";
import { Ago } from "./Ago";
import { ModelPicker } from "./ModelPicker";
import type { Editor } from "@tiptap/core";
import { lazy, Suspense, useEffect, useReducer, useRef, useState } from "react";
import { annoState, dispatchAnno, type Annotation } from "../editor/annotations";
import { checkAlignment, cite, reviewDocument, reviewParagraphAtCursor } from "../lib/amanuensis";
import { stream } from "../lib/api";
import { chatFigures, chatParts, proseOf, replaceFigure } from "../lib/chatParts";
import { traceStore } from "../lib/trace";
import { app, backendLabel, documentSignal, docContext, editorRef, rememberSources, type ChatMessage, type Tab } from "../lib/app";
import { uid, useStore } from "../lib/store";
import { redrawFromChat } from "../lib/studio/open";
import { ClaimCard, SourceRow, SuggestionCard } from "./cards";
import { confirmDialog, Icon, Markdown, Spinner } from "./common";
import { PassageButtons } from "./PassageChange";
import { onePerPage } from "../lib/sources";
import { ChatSourceChip } from "./Library";
import { CheckCount, ChecksTab, LearnCard } from "./ChecksTab";
import { chatLibrary, linkLibraryCitations } from "../lib/library";
import { applyOp, describeOp, findSection, parseOutlineOps } from "../lib/outline";

import { deskMode } from "../lib/deskMode";
const Companion = lazy(() => import("./Companion"));
const Workspace=lazy(()=>import("./Workspace").then(m=>({default:m.Workspace})));
const Backstage = lazy(() => import("./Backstage").then(m => ({ default: m.Backstage })));
const OutlineTab = lazy(() => import("./OutlineTab").then(m => ({ default: m.OutlineTab })));
const SourcesTab = lazy(() => import("./SourcesTab").then(m => ({ default: m.SourcesTab })));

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

export function Assistant({hidden=false}:{hidden?:boolean}) {
  const tab = useStore(app, (s) => s.tab);
  const id=useStore(app,s=>s.docId);
  const reply=useStore(app,s=>s.chat.at(-1));
  const primary=["write","explore","review","publish"] as const;
  const active=!TABS.some(t=>t.id===tab);
  const editor = useEditorTick();
  const annos = editor ? annoState(editor).annos : [];
  const researchCount = useStore(app, (s) => s.research.filter((r) => r.status === "running").length);
  const calls = useStore(traceStore, (s) => s.entries.filter((e) => e.status === "running").length);
  if (deskMode) {
    const title = TABS.find(t=>t.id===tab && t.id!=="chat")?.label;
    return (
      <aside hidden={hidden} className="assistant companion" aria-label="Amanuensis">
        <Suspense fallback={<Spinner/>}>
          <div className="companion-body" hidden={!!title}>
            {editor && id && <Companion key={id} editor={editor} id={id} send={sendChat} stop={() => chatCtl?.abort()} />}
          </div>
        </Suspense>
        {title && <>
          <header className="companion-head">
            <button className="desk-back" onClick={()=>app.set({tab:"write"})}>‹ Back</button>
            {tab==="scenes" ? <>
              <span className="grow">Behind the scenes</span>
              <button className="btn btn-small" onClick={()=>{usageStore.set({open:true});void loadUsage()}}>Usage</button>
            </> : title}
          </header>
          <Suspense fallback={<Spinner/>}>
            {(tab==="scenes"||tab==="checks"||tab==="research"||tab==="sources"||tab==="margin"||tab==="outline") && <ToolIntro id={tab}/>}
            {tab==="scenes" ? <Backstage/> : <div className="tab-body">
              {tab==="margin" && <Margin annos={annos}/>}
              {tab==="outline" && <OutlineTab/>}
              {tab==="checks" && <ChecksTab/>}
              {tab==="research" && <ResearchTab/>}
              {tab==="sources" && <SourcesTab/>}
            </div>}
          </Suspense>
        </>}
      </aside>
    );
  }
  return (
    <aside className="assistant">
      <nav className="tabs" role="tablist" aria-label="Writing tools">
        {primary.map(t=><button key={t} role="tab" aria-selected={tab===t} className={tab===t?"on":""} onClick={()=>app.set({tab:t})}>{capital(t)}</button>)}
        <button role="tab" aria-selected={tab==="scenes"} className={tab==="scenes"?"on":""} onClick={()=>app.set({tab:"scenes"})}>Activity{calls>0&&<span className="count">{calls}</span>}</button>
      </nav>
      <div className="desk-tools">
        <select value={active||tab==="scenes"?"":tab} aria-label="More tools" onChange={e=>app.set({tab:(e.target.value||"write") as Tab})}>
          <option value="">More tools</option>
          {TABS.filter(t=>t.id!=="scenes").map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <button onClick={()=>app.set({tab:"margin"})}>Annotations · {annos.length}</button>
        <button onClick={()=>app.set({tab:"checks"})}>Checks <CheckCount/></button>
        <button onClick={()=>app.set({tab:"research"})}>Reports {researchCount>0&&<Spinner/>}</button>
      </div>
      <Suspense fallback={<Spinner />}>
      {editor && id && <div className="desk-shell" hidden={!active}><Workspace key={id} id={id} editor={editor} tab={tab} answer={reply?.role==="assistant"?<ChatBubble m={reply}/>:null} ask={(text,markdown,backend)=>sendChat(text,markdown,false,backend,true)}/></div>}
      {active ? null : tab === "scenes" ? (
        <Backstage />
      ) : (
      <div className="tab-body">
        {tab === "margin" && <Margin annos={annos} />}
        {tab === "outline" && <OutlineTab />}
        {tab === "checks" && <ChecksTab />}
        {tab === "research" && <ResearchTab />}
        {tab === "chat" && <ChatTab />}
        {tab === "sources" && <SourcesTab />}
      </div>
      )}
      </Suspense>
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
              {activity.reviewing ? "Reading what you wrote…" : activity.checking ? `Checking ${counted(activity.checking, "claim")}…` : mode === "off" ? "Not watching" : "Watching as you write"}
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
            <button className="btn btn-small" onClick={() => void checkAlignment()} title="Map outcomes to where they're taught, practised and assessed">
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
              {f === "all" ? `All ${annos.length}` : f === "suggestion" ? `Suggestions ${suggestions.length}` : `Claims ${annos.length - suggestions.length}`}
            </button>
          ))}
          <span className="grow" />
          {suggestions.length > 1 && (
            <button
              className="btn btn-ghost btn-small"
              onClick={async () => {
                if (await confirmDialog("Clear suggestions", `Dismiss ${everyOne(suggestions.length, "suggestion")}?`, suggestions.length === 2 ? "Dismiss both" : "Dismiss all"))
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
              : "Write freely. When you pause after a paragraph, Amanuensis reads it and leaves suggestions here and underlined in the text. Factual claims get checked against the web."}
          </p>
          <p className="muted small">Select text for Improve, Check and Research. Type / for blocks, equations and drafting. ⌘K asks anything.</p>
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

export async function sendChat(text:string,markdown:string,web:boolean,backend:string,scoped:boolean,prior:ChatMessage[] = [], thread?:string, target?:ChatMessage["target"]){
    const user: ChatMessage = { thread, target, id: uid(), role: "user", content: text };
    const reply: ChatMessage = { thread, id: uid(), role: "assistant", content: "", streaming: true, sources: [] };
    const history = [...app.get().chat, user];
    app.set({ chat: [...history, reply] });
    const patch = (p: Partial<ChatMessage>) => app.set((s) => ({ chat: s.chat.map((m) => (m.id === reply.id ? { ...m, ...p } : m)) }));
    const current = () => app.get().chat.find((m) => m.id === reply.id)!;
    const ctl = new AbortController();
    chatCtl = ctl;
    const signal = AbortSignal.any([ctl.signal, documentSignal()]);
    try {
      await stream(
        "/api/chat",
        {
          context: docContext(),
          desk:deskMode,
          markdown,
          messages: (scoped ? [...prior, user] : history).map((m) => ({ role: m.role, content: m.content })),
          web,
          backend,
          ...(scoped && !deskMode ? {} : chatLibrary()),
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
function ChatTab() {
  const messages = useStore(app, (s) => s.chat);
  const [input, setInput] = useState("");
  const [web, setWeb] = useState(true);
  const backend = useStore(app, (s) => (s.settings?.backends.some((b) => b.id === s.chatBackend) ? s.chatBackend : ""));
  const endRef = useRef<HTMLDivElement>(null);
  const busy = messages.some((m) => m.streaming);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = async () => {
    const text = input.trim();
    const editor = editorRef.current;
    if (!text || busy || !editor) return;
    setInput("");
    await sendChat(text,editor.getMarkdown(),web,backend,false);
  };

  return (
    <div className="chat">
      <div className="chat-log">
        {messages.length === 0 && (
          <div className="hint-box">
            <Icon name="chat" size={22} />
            <p>Talk through the document with Amanuensis: ask what's missing, test an argument, get a derivation checked, or have it draft a section. It can see the whole document{web ? " and search the web" : ""}.</p>
            <div className="chips">
              {["What's the weakest part of this argument?", "What would a skeptical reviewer ask?", "Suggest a better structure", "What terms should I define?"].map((c) => (
                <button key={c} className="chip" onClick={() => setInput(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <ChatBubble key={m.id} m={m} />
        ))}
        <div ref={endRef} />
      </div>
      <div className="chat-input">
        <ChatSourceChip />
        <ModelPicker role="writer" value={backend} onChange={(chatBackend) => app.set({ chatBackend })} until="you start a new chat or open another document" sends="this conversation, the whole document and passages from its library" compact />
        <textarea
          className="input"
          rows={2}
          value={input}
          placeholder="Ask about the document…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="row">
          <label className="toggle small" title="Let Amanuensis search the web">
            <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
            <Icon name="globe" size={14} /> Web
          </label>
          <span className="grow" />
          {messages.length > 0 && !busy && (
            <button className="btn btn-ghost btn-small" onClick={() => app.set({ chat: [], chatBackend: "" })}>
              New chat
            </button>
          )}
          {busy ? (
            <button className="btn btn-small" onClick={() => chatCtl?.abort()}>
              <Icon name="stop" size={12} /> Stop
            </button>
          ) : (
            <button className="btn btn-primary btn-small" onClick={send} disabled={!input.trim()}>
              <Icon name="send" size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ChatBubble({ m }: { m: ChatMessage }) {
  if (m.role === "user") return <div className="bubble-user">{m.content}</div>;
  const parts = chatParts(m.content, m.streaming);
  return (
    <div className="bubble-ai">
      {m.status && (
        <div className="working small">
          <Spinner /> {m.status}
        </div>
      )}
      {parts.map(({ kind, text }, i) =>
        kind === "outline" ? (
          <OutlineOpsBlock key={i} text={text} streaming={!!m.streaming} />
        ) : kind === "insert" ? (
          <div key={i} className="insert-block">
            <Markdown text={text} />
            <div className="card-actions">
              <PassageButtons text={text.trim()} streaming={!!m.streaming} />
              <button className="btn btn-small btn-ghost" onClick={() => navigator.clipboard.writeText(text.trim())}>
                Copy
              </button>
              <RedrawButtons m={m} text={text} passage />
            </div>
          </div>
        ) : (
          <div key={i}>
            <Markdown text={linkLibraryCitations(text)} />
            <RedrawButtons m={m} text={text} />
          </div>
        ),
      )}
      {m.streaming && !m.content && !m.status && <Spinner />}
      {m.error && <div className="error-box">{m.error}</div>}
      {!m.streaming && m.sources && m.sources.length > 0 && (
        <details className="chat-sources">
          <summary>{capital(counted(onePerPage(m.sources).length, "source"))}</summary>
          {onePerPage(m.sources).map((s, i) => (
            <SourceRow key={i} source={s} onCite={() => cite(s)} />
          ))}
        </details>
      )}
      {m.by && (
        <div className="muted small chat-by">
          <span>{m.by}</span>
          <Ago at={m.at} />
        </div>
      )}
    </div>
  );
}

/** For each diagram in part of a reply: have it redrawn by the model chosen for figures. */
function RedrawButtons({ m, text, passage }: { m: ChatMessage; text: string; passage?: boolean }) {
  const figures = m.streaming ? [] : chatFigures(text);
  const redraw = (f: (typeof figures)[number]) => {
    const editor = editorRef.current;
    if (!editor) return;
    // A passage keeps its diagram, so that they still go into the document together.
    const putBack = (now: { language: string; source: string; caption: string }, width: string) => {
      const content = replaceFigure(app.get().chat.find((x) => x.id === m.id)?.content ?? "", f.raw, now, width);
      if (content === null) return false;
      app.set((s) => ({ chat: s.chat.map((x) => (x.id === m.id ? { ...x, content } : x)) }));
      return true;
    };
    redrawFromChat(editor, { language: f.language, source: f.source, caption: f.caption }, { context: proseOf(text), putBack: passage ? putBack : undefined });
  };
  return figures.map((f, i) => (
    <button key={i} className="btn btn-small btn-ghost" title={`Drawn by ${backendLabel("figures")}`} onClick={() => redraw(f)}>
      {figures.length > 1 ? `Redraw figure ${i + 1} in figure studio` : "Redraw in figure studio"}
    </button>
  ));
}

/** Outline changes proposed in chat, each applied with one click. */
function OutlineOpsBlock({ text, streaming }: { text: string; streaming: boolean }) {
  const ops = parseOutlineOps(text);
  const [state, setState] = useState<Record<number, string>>({}); // index -> "done" or an error
  if (!ops) return <div className="working small">{streaming ? <><Spinner /> Preparing outline changes…</> : "Amanuensis proposed outline changes it couldn't express clearly; ask it to try again."}</div>;
  const apply = async (i: number) => {
    const op = ops[i];
    if (op.op === "delete") {
      const s = findSection(op.section);
      if (s && s.words > 0 && !(await confirmDialog("Delete section", `Delete “${s.title}” and everything in it (${tally(s.words, "word")})? You can undo with ⌘Z.`, "Delete"))) return;
    }
    const err = applyOp(op);
    setState((st) => ({ ...st, [i]: err ?? "done" }));
  };
  const applyAll = async () => {
    for (let i = 0; i < ops.length; i++) if (state[i] !== "done") await apply(i);
  };
  const pending = ops.filter((_, i) => state[i] !== "done").length;
  return (
    <div className="ops-block">
      <div className="ops-head">
        <Icon name="outline" size={14} /> Outline changes
        <span className="grow" />
        {pending > 1 && !streaming && (
          <button className="btn btn-small btn-primary" onClick={() => void applyAll()}>
            Apply all
          </button>
        )}
      </div>
      {ops.map((op, i) => (
        <div key={i} className={`op-row ${state[i] === "done" ? "done" : ""}`}>
          <div className="grow">
            <div>{describeOp(op)}</div>
            {op.op === "add" && op.intent && <div className="outline-intent static">{op.intent}</div>}
            {op.op === "note" && <div className="outline-intent static">{op.intent}</div>}
            {op.op === "split" && (
              <ul className="plain-list small">
                {op.into.map((x, j) => (
                  <li key={j}>{x.title}</li>
                ))}
              </ul>
            )}
            {state[i] && state[i] !== "done" && <div className="error-box small">{state[i]}</div>}
          </div>
          {state[i] === "done" ? (
            <span className="op-done">
              <Icon name="check" size={14} /> Done
            </span>
          ) : (
            <button className="btn btn-small" disabled={streaming} onClick={() => void apply(i)}>
              Apply
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
