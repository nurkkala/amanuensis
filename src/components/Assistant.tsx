import { capital, counted, everyOne, tally } from "../../shared/counts";
import { authorText } from "../lib/models";
import { Ago } from "./Ago";
import { ModelPicker } from "./ModelPicker";
import type { Editor } from "@tiptap/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { annoState, dispatchAnno, type Annotation } from "../editor/annotations";
import { appendToParagraph, checkAlignment, cite, insertAfter, jumpTo, researchSelection, reviewDocument, reviewParagraphAtCursor, rewriteOutcome } from "../lib/amanuensis";
import { stream } from "../lib/api";
import { chatFigures, chatParts, proseOf, replaceFigure } from "../lib/chatParts";
import type { Alignment } from "../../shared/schemas";
import { traceStore } from "../lib/trace";
import { Backstage } from "./Backstage";
import { app, backendLabel, docContext, editorRef, rememberSources, type ChatMessage, type ResearchItem, type Tab } from "../lib/app";
import { uid, useStore } from "../lib/store";
import { redrawFromChat } from "../lib/studio/open";
import { AuthorLine, ClaimCard, SourceRow, SuggestionCard } from "./cards";
import { confirmDialog, Icon, Markdown, Spinner } from "./common";
import { CitationCheckCard } from "./CitationCheck";
import { PassageButtons } from "./PassageChange";
import { onePerPage } from "../lib/sources";
import { ChatSourceChip } from "./Library";
import { CheckCount, ChecksTab, LearnCard } from "./ChecksTab";
import { OutlineTab } from "./OutlineTab";
import { SourcesTab } from "./SourcesTab";
import { chatLibrary, linkLibraryCitations } from "../lib/library";
import { applyOp, describeOp, findSection, parseOutlineOps } from "../lib/outline";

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
  { id: "margin", label: "Review", icon: "margin" },
  { id: "outline", label: "Outline", icon: "outline" },
  { id: "checks", label: "Checks", icon: "check" },
  { id: "research", label: "Research", icon: "flask" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "sources", label: "Sources", icon: "book" },
  { id: "scenes", label: "Activity", icon: "pulse" },
];

export function Assistant() {
  const tab = useStore(app, (s) => s.tab);
  const editor = useEditorTick();
  const annos = editor ? annoState(editor).annos : [];
  const researchCount = useStore(app, (s) => s.research.filter((r) => r.status === "running").length);
  const calls = useStore(traceStore, (s) => s.entries.filter((e) => e.status === "running").length);
  return (
    <aside className="assistant">
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} title={t.id === "scenes" ? "Every exchange with the models, as it happens (⌘⌥B)" : undefined} onClick={() => app.set({ tab: t.id })}>
            <Icon name={t.icon} size={15} />
            {t.label}
            {t.id === "margin" && annos.length > 0 && <span className="count">{annos.length}</span>}
            {t.id === "checks" && <CheckCount />}
            {t.id === "scenes" && calls > 0 && <span className="count">{calls}</span>}
            {t.id === "research" && researchCount > 0 && <Spinner />}
          </button>
        ))}
      </nav>
      {tab === "scenes" ? (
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
  if (item.kind === "citations") return <CitationCheckCard item={item} />;
  const remove = () => app.set((s) => ({ research: s.research.filter((r) => r.id !== item.id) }));
  return (
    <div className="card research-card">
      <div className="card-head">
        <span className="tag">{item.kind === "docreview" ? "Document review" : item.kind === "alignment" ? "Alignment check" : "Research"}</span>
        <span className="grow" />
        <button className="icon-btn subtle" onClick={remove} aria-label="Remove">
          <Icon name="x" size={14} />
        </button>
      </div>
      {item.kind === "research" && <div className="quote">{item.title}</div>}
      {item.status === "running" && (
        <div className="working">
          <Spinner /> {item.kind === "research" ? "Searching and reading sources…" : "Reading the whole document…"}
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
                {onePerPage(f.sources).map((s, j) => (
                  <SourceRow key={j} source={s} onCite={() => cite(s)} />
                ))}
              </div>
            </div>
          ))}
        </>
      )}
      {item.alignment && <AlignmentView a={item.alignment} />}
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
      {item.status === "done" && <AuthorLine parts={[{ verb: "By", author: (item.research ?? item.review ?? item.alignment)?.author }]} />}
    </div>
  );
}

function Where({ quote, label }: { quote: string; label: string }) {
  if (!quote.trim()) return <span className="al-cell al-missing" title={`Not ${label.toLowerCase()} anywhere`}>✕</span>;
  return (
    <button className="al-cell al-ok" title={`${label}: “${quote}” (click to jump there)`} onClick={() => jumpTo(quote)}>
      ✓
    </button>
  );
}

function AlignmentView({ a }: { a: Alignment }) {
  const covered = a.outcomes.filter((o) => o.taught && o.practised && o.formative && o.summative).length;
  const groups: { name: string; rows: Alignment["outcomes"] }[] = [];
  for (const o of a.outcomes) {
    let g = groups.find((x) => x.name === o.lesson);
    if (!g) groups.push((g = { name: o.lesson, rows: [] }));
    g.rows.push(o);
  }
  return (
    <>
      <p className="card-text">{a.summary}</p>
      <div className="small-head">
        Outcomes · {covered} of {a.outcomes.length} fully covered
      </div>
      <table className="al-table">
        <thead>
          <tr>
            <th>Outcome</th>
            <th title="Taught">Teach</th>
            <th title="Practised">Pract.</th>
            <th title="Formative assessment: checked during learning">Form.</th>
            <th title="Summative assessment: judged at the end">Summ.</th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.name}>
            {g.name && (
              <tr className="al-group">
                <th colSpan={5}>
                  <button className="link-btn" onClick={() => jumpTo(g.name)} title="Jump there">
                    {g.name}
                  </button>
                </th>
              </tr>
            )}
            {g.rows.map((o, i) => (
              <tr key={i}>
                <td>
                  <div className={`al-obj ${o.stated ? "" : "al-inferred"}`}>
                    {o.stated ? (
                      <button className="link-btn" onClick={() => jumpTo(o.outcome)} title="Jump to this outcome">
                        {o.outcome}
                      </button>
                    ) : (
                      o.outcome
                    )}
                  </div>
                  {!o.stated && <div className="muted small">Inferred: the document doesn't state it</div>}
                  {!o.measurable && o.rewrite && (
                    <div className="al-rewrite">
                      <span className="muted small">Not measurable. Try:</span> {o.rewrite}
                      {o.stated && (
                        <button className="btn btn-small" onClick={() => rewriteOutcome(o.outcome, o.rewrite)}>
                          Use this
                        </button>
                      )}
                    </div>
                  )}
                  {o.gap && <div className="al-gap">{o.gap}</div>}
                </td>
                <td>
                  <Where quote={o.taught} label="Taught" />
                </td>
                <td>
                  <Where quote={o.practised} label="Practised" />
                </td>
                <td>
                  <Where quote={o.formative} label="Assessed formatively" />
                </td>
                <td>
                  <Where quote={o.summative} label="Assessed summatively" />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {a.orphans.length > 0 && (
        <>
          <div className="small-head">Not tied to any outcome</div>
          {a.orphans.map((o, i) => (
            <div key={i} className="issue pri-low">
              {o.quote && (
                <button className="link-btn quote-link" onClick={() => jumpTo(o.quote)}>
                  “{o.quote}”
                </button>
              )}
              <div className="muted">{o.problem}</div>
            </div>
          ))}
        </>
      )}
      {a.suggestions.map((s, i) => (
        <div key={i} className={`issue pri-${s.priority}`}>
          <div className="issue-head">
            <span className={`tag pri-${s.priority}`}>{s.priority}</span>
          </div>
          <div className="issue-text">{s.suggestion}</div>
        </div>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ chat

let chatCtl: AbortController | null = null;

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
          backend,
          ...chatLibrary(),
        },
        (e) => {
          if (e.type === "text") patch({ content: current().content + e.text, status: undefined });
          else if (e.type === "status") patch({ status: e.text });
          else if (e.type === "author") patch({ by: authorText(e.author), at: e.author.at });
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
