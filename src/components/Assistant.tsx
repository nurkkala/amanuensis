import type { Editor } from "@tiptap/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { annoState, dispatchAnno, type Annotation } from "../editor/annotations";
import { appendToParagraph, cite, insertAfter, researchSelection, reviewDocument, reviewParagraphAtCursor } from "../lib/amanuensis";
import { stream } from "../lib/api";
import { app, backendLabel, docContext, editorRef, rememberSources, type ChatMessage, type ResearchItem, type Tab } from "../lib/app";
import { uid, useStore } from "../lib/store";
import { ClaimCard, SourceRow, SuggestionCard } from "./cards";
import { confirmDialog, Icon, Markdown, Spinner } from "./common";

/** Re-render on every editor transaction (annotations live in editor state). */
function useEditorTick(): Editor | null {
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
  { id: "margin", label: "Margin", icon: "margin" },
  { id: "research", label: "Research", icon: "flask" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "sources", label: "Sources", icon: "book" },
];

export function Assistant() {
  const tab = useStore(app, (s) => s.tab);
  const editor = useEditorTick();
  const annos = editor ? annoState(editor).annos : [];
  const researchCount = useStore(app, (s) => s.research.filter((r) => r.status === "running").length);
  return (
    <aside className="assistant">
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => app.set({ tab: t.id })}>
            <Icon name={t.icon} size={15} />
            {t.label}
            {t.id === "margin" && annos.length > 0 && <span className="count">{annos.length}</span>}
            {t.id === "research" && researchCount > 0 && <Spinner />}
          </button>
        ))}
      </nav>
      <div className="tab-body">
        {tab === "margin" && <Margin annos={annos} />}
        {tab === "research" && <ResearchTab />}
        {tab === "chat" && <ChatTab />}
        {tab === "sources" && <SourcesTab />}
      </div>
    </aside>
  );
}

// ------------------------------------------------------------------ margin

function Margin({ annos }: { annos: Annotation[] }) {
  const [filter, setFilter] = useState<"all" | "suggestion" | "claim">("all");
  const activity = useStore(app, (s) => s.activity);
  const mode = useStore(app, (s) => s.settings?.watch.mode ?? "pauses");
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
              {activity.reviewing ? "Reading what you wrote…" : activity.checking ? `Checking ${activity.checking} claim${activity.checking > 1 ? "s" : ""}…` : mode === "off" ? "Not watching" : "Watching as you write"}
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
        </div>
      </div>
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
                if (await confirmDialog("Clear suggestions", `Dismiss all ${suggestions.length} suggestions?`, "Dismiss all"))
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
          <Icon name="quill" size={22} />
          <p>
            {mode === "off"
              ? "Watching is off. Use Review paragraph, or turn watching on in Settings."
              : "Write freely. When you pause after a paragraph, the Amanuensis reads it and leaves suggestions here and underlined in the text. Factual claims get checked against the web."}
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

// ------------------------------------------------------------------ research

function ResearchTab() {
  const items = useStore(app, (s) => s.research);
  const [q, setQ] = useState("");
  return (
    <div className="research">
      <form
        className="ask-row"
        onSubmit={(e) => {
          e.preventDefault();
          void researchSelection(q.trim());
          setQ("");
        }}
      >
        <input className="input" value={q} placeholder="Research a question about this paragraph…" onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary" type="submit">
          <Icon name="search" size={14} />
        </button>
      </form>
      <div className="muted small pad">Uses {backendLabel("researcher")}. With no question, it researches the selection or the paragraph at the cursor.</div>
      {items.length === 0 && (
        <div className="hint-box">
          <Icon name="flask" size={22} />
          <p>Select a passage and choose Research to find corroborating evidence, authoritative sources, precise figures and counterpoints, each with text you can add.</p>
        </div>
      )}
      {items.map((item) => (
        <ResearchCard key={item.id} item={item} />
      ))}
    </div>
  );
}

function ResearchCard({ item }: { item: ResearchItem }) {
  const remove = () => app.set((s) => ({ research: s.research.filter((r) => r.id !== item.id) }));
  return (
    <div className="card research-card">
      <div className="card-head">
        <span className="tag">{item.kind === "docreview" ? "Document review" : "Research"}</span>
        <span className="grow" />
        <button className="icon-btn subtle" onClick={remove} aria-label="Remove">
          <Icon name="x" size={14} />
        </button>
      </div>
      {item.kind === "research" && <div className="quote">{item.title}</div>}
      {item.status === "running" && (
        <div className="working">
          <Spinner /> {item.kind === "docreview" ? "Reading the whole document…" : "Searching and reading sources…"}
        </div>
      )}
      {item.status === "error" && <div className="error-box">{item.error}</div>}
      {item.research && (
        <>
          <p className="card-text">{item.research.summary}</p>
          {item.research.findings.map((f, i) => (
            <div key={i} className="finding">
              <div className="finding-point">{f.point}</div>
              <p className="card-text">{f.detail}</p>
              {f.suggestedText && (
                <div className="suggested">
                  <Markdown text={f.suggestedText} />
                  <div className="card-actions">
                    <button className="btn btn-small btn-primary" onClick={() => appendToParagraph(f.suggestedText, item.anchor)}>
                      Add to paragraph
                    </button>
                    <button className="btn btn-small" onClick={() => insertAfter(f.suggestedText, item.anchor)}>
                      New paragraph
                    </button>
                  </div>
                </div>
              )}
              <div className="sources">
                {f.sources.map((s, j) => (
                  <SourceRow key={j} source={s} onCite={() => cite(s)} />
                ))}
              </div>
            </div>
          ))}
        </>
      )}
      {item.review && (
        <>
          <p className="card-text">{item.review.overall}</p>
          {item.review.strengths.length > 0 && (
            <>
              <div className="small-head">Strengths</div>
              <ul className="plain-list">
                {item.review.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </>
          )}
          {item.review.issues.map((iss, i) => (
            <div key={i} className={`issue pri-${iss.priority}`}>
              <div className="issue-head">
                <span className={`tag pri-${iss.priority}`}>{iss.priority}</span>
                <span className="issue-section">{iss.section}</span>
              </div>
              <div className="issue-text">{iss.issue}</div>
              <div className="muted">{iss.suggestion}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ chat

let chatCtl: AbortController | null = null;

function ChatTab() {
  const messages = useStore(app, (s) => s.chat);
  const [input, setInput] = useState("");
  const [web, setWeb] = useState(true);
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
    const user: ChatMessage = { id: uid(), role: "user", content: text };
    const reply: ChatMessage = { id: uid(), role: "assistant", content: "", streaming: true, sources: [] };
    const history = [...app.get().chat, user];
    app.set({ chat: [...history, reply] });
    const patch = (p: Partial<ChatMessage>) => app.set((s) => ({ chat: s.chat.map((m) => (m.id === reply.id ? { ...m, ...p } : m)) }));
    const current = () => app.get().chat.find((m) => m.id === reply.id)!;
    chatCtl = new AbortController();
    try {
      await stream(
        "/api/chat",
        {
          context: docContext(),
          markdown: editor.getMarkdown(),
          messages: history.map((m) => ({ role: m.role, content: m.content })),
          web,
        },
        (e) => {
          if (e.type === "text") patch({ content: current().content + e.text, status: undefined });
          else if (e.type === "status") patch({ status: e.text });
          else if (e.type === "source") {
            patch({ sources: [...(current().sources ?? []), e.source] });
            rememberSources([e.source]);
          }
        },
        chatCtl.signal,
      );
      patch({ streaming: false, status: undefined });
    } catch (err) {
      patch({ streaming: false, status: undefined, error: chatCtl?.signal.aborted ? "Stopped." : (err as Error).message });
    }
  };

  return (
    <div className="chat">
      <div className="chat-log">
        {messages.length === 0 && (
          <div className="hint-box">
            <Icon name="chat" size={22} />
            <p>Talk through the document with the Amanuensis: ask what's missing, test an argument, get a derivation checked, or have it draft a section. It can see the whole document{web ? " and search the web" : ""}.</p>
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
          <label className="toggle small" title="Let the Amanuensis search the web">
            <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
            <Icon name="globe" size={14} /> Web
          </label>
          <span className="muted small grow">{backendLabel("writer")}</span>
          {messages.length > 0 && !busy && (
            <button className="btn btn-ghost btn-small" onClick={() => app.set({ chat: [] })}>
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
  // Split out ```insert blocks so they can be dropped into the document.
  const parts = m.content.split(/```insert\n([\s\S]*?)(?:```|$)/);
  return (
    <div className="bubble-ai">
      {m.status && (
        <div className="working small">
          <Spinner /> {m.status}
        </div>
      )}
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <div key={i} className="insert-block">
            <Markdown text={part} />
            <div className="card-actions">
              <button className="btn btn-small btn-primary" onClick={() => insertAfter(part.trim(), null)}>
                Insert at cursor
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => navigator.clipboard.writeText(part.trim())}>
                Copy
              </button>
            </div>
          </div>
        ) : (
          part.trim() && <Markdown key={i} text={part} />
        ),
      )}
      {m.streaming && !m.content && !m.status && <Spinner />}
      {m.error && <div className="error-box">{m.error}</div>}
      {!m.streaming && m.sources && m.sources.length > 0 && (
        <details className="chat-sources">
          <summary>{m.sources.length} sources</summary>
          {m.sources.map((s, i) => (
            <SourceRow key={i} source={s} onCite={() => cite(s)} />
          ))}
        </details>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ sources

function SourcesTab() {
  const refs = useStore(app, (s) => s.meta.references);
  const seen = useStore(app, (s) => s.seen);
  const unused = seen.filter((s) => !refs.some((r) => r.URL === s.url));
  const removeRef = async (id: string) => {
    if (!(await confirmDialog("Remove reference", `Remove @${id} from the references? Citations to it in the text will show as missing.`, "Remove"))) return;
    const { meta } = app.get();
    app.set({ meta: { ...meta, references: meta.references.filter((r) => r.id !== id) } });
  };
  return (
    <div className="sources-tab">
      <div className="small-head">References in this document</div>
      {refs.length === 0 && <p className="muted pad">None yet. Choose Cite on any source to add it here and put [n] in the text. They're saved in the document's front matter, so Pandoc can format them.</p>}
      <ol className="ref-ol">
        {refs.map((r) => (
          <li key={r.id}>
            <div className="ref-row">
              <div>
                <a href={r.URL} target="_blank" rel="noopener noreferrer">
                  {r.title}
                </a>
                <div className="muted small">
                  @{r.id}
                  {r.accessed && ` · accessed ${r.accessed}`}
                </div>
              </div>
              <button className="btn btn-small btn-ghost" onClick={() => editorRef.current?.chain().focus().insertCitation(r.id).run()}>
                Cite
              </button>
              <button className="icon-btn subtle" onClick={() => removeRef(r.id)} aria-label="Remove reference">
                <Icon name="trash" size={14} />
              </button>
            </div>
          </li>
        ))}
      </ol>
      {unused.length > 0 && (
        <>
          <div className="small-head">Found while researching</div>
          {unused.map((s, i) => (
            <SourceRow key={i} source={s} onCite={() => cite(s)} />
          ))}
        </>
      )}
    </div>
  );
}
