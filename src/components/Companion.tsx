import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { annoState } from "../editor/annotations";
import { acceptProposal, closeProposal, propose, selectionMarkdown } from "../lib/amanuensis";
import { app, backendLabel, toast, type ChatMessage, type Proposal } from "../lib/app";
import { buildAtlas } from "../lib/atlas";
import { chatParts } from "../lib/chatParts";
import { course, type Step } from "../lib/course";
import { deskIntent, findTerm, namedScope } from "../lib/deskIntent";
import { jumpToSection, outcomesOf, sections } from "../lib/outline";
import { currentMarkdown, sync } from "../lib/saving";
import { useStore } from "../lib/store";
import { manuscript, contextAt } from "../lib/workspace";
import type { sendChat } from "./Assistant";
import { Icon, Markdown, Spinner } from "./common";
import { DiffView } from "./DiffView";
import { PassageButtons } from "./PassageChange";
import { ProposalWarnings } from "./ProposalParts";
import "../styles/desk.css";

const Overview = lazy(() => import("./DeskOverview"));
const Evidence = lazy(() => import("./DeskEvidence"));
const Graph = lazy(() => import("./DeskGraph"));
type Props = { editor: Editor; id: string; send: typeof sendChat; stop: () => void };
type View = { kind: "conversation" | "overview" | "history" | "evidence" } | { kind: "graph"; term: string };
const conversation = { kind: "conversation" } as const;

function Revision({ p }: { p: Proposal }) {
  const done = p.status === "done";
  return (
    <section className="desk-revision">
      <small>{p.label}</small>
      <h2>{p.replace ? "Proposed revision" : "Proposed addition"}</h2>
      {done ? (
        <>
          <DiffView before={p.original ?? ""} after={p.text} empty="No wording changed." />
          <ProposalWarnings p={p} />
          <details>
            <summary>Read the result</summary>
            <Markdown text={p.text} />
          </details>
        </>
      ) : p.error ? (
        <p role="alert">{p.error}</p>
      ) : (
        <>
          <Spinner /> Preparing a preview…
        </>
      )}
      <div className="row">
        <button className="btn btn-small" onClick={closeProposal}>
          {done ? "Discard" : "Cancel"}
        </button>
        {done && (
          <button
            className="btn btn-primary btn-small"
            disabled={!p.text.trim() || p.original === p.text}
            onClick={() => acceptProposal(p.replace ? "replace" : "insert")}
          >
            {p.replace ? "Apply revision" : "Insert draft"}
          </button>
        )}
      </div>
    </section>
  );
}

function Turn({ m }: { m: ChatMessage }) {
  if (m.role === "user") return <p className="desk-question">{m.content}</p>;
  return (
    <article className="desk-answer">
      {chatParts(m.content, m.streaming).map(({ kind, text }, i) => (
        <div key={i}>
          {kind === "outline" ? <pre>{text}</pre> : <Markdown text={text} />}
          {kind === "insert" && !m.streaming && !m.error && (
            <PassageButtons text={text.trim()} streaming={false} previewOnly />
          )}
        </div>
      ))}
      {m.streaming && (
        <small>
          <Spinner /> {m.status || "Reading…"}
        </small>
      )}
      {m.error && <p role="alert">{m.error}</p>}
      {!!m.sources?.length && (
        <details>
          <summary>Sources</summary>
          {m.sources.map((source, i) => (
            <p key={i}>
              {/^https?:\/\//i.test(source.url) ? (
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title || source.url}
                </a>
              ) : (
                source.title
              )}
              {source.quote && <q>{source.quote}</q>}
            </p>
          ))}
        </details>
      )}
      {m.by && <small>{m.by}</small>}
    </article>
  );
}

export default function Companion({ editor, id, send, stop }: Props) {
  const meta = useStore(app, (s) => s.meta);
  const messages = useStore(app, (s) => s.chat);
  const p = useStore(app, (s) => s.proposal);
  const { doc } = editor.state;
  const model = useMemo(() => manuscript(doc), [doc]);
  const { current, ranges, heading, from, to } = contextAt(editor, model);
  const [view, show] = useState<View>(conversation);
  const [input, type] = useState("");
  const [web, includeWeb] = useState(false);
  const [choice, choose] = useState("");
  const [first, begin] = useState("");
  const [dismissed, dismiss] = useState<string[]>([]);
  const [snapshot, update] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const curriculum = meta.mode === "curriculum";
  const busy = messages.some((m) => m.streaming);
  const options = Object.keys(ranges);
  const scope = choice || namedScope(input) || options[0];
  const blocks = ranges[scope];
  const start = first ? messages.findIndex((m) => m.id === first) : -1;
  const thread = start >= 0 ? messages.slice(start) : [];
  const thinking = p?.status === "streaming" || busy;
  const lesson = model.headings.find((h) => h.pos === ranges.Lesson?.[0].from);
  const outcomes = useMemo(() => (curriculum && lesson ? outcomesOf(doc, lesson) : []), [doc, lesson, curriculum]);
  const note = annoState(editor).annos.find(
    (a) => !a.withdrawn && a.suggestion && a.from >= (current?.pos ?? 0) && a.from < (current?.bodyEnd ?? doc.content.size),
  );
  const selected = doc.textBetween(from, to, " ");
  useEffect(() => {
    const t = setTimeout(() => {
      if (sync.id === id) update(currentMarkdown());
    }, 300);
    return () => clearTimeout(t);
  }, [doc, id, meta]);
  const steps = useMemo(() => course([{ id, markdown: snapshot, order: 0, links: [] }]).steps, [id, snapshot]);
  // Follow names from an opening example even when they have no formal definition.
  const index = useMemo(() => {
    const examples = steps[0]?.text.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){1,3}\b/g) ?? [];
    const recurring = [...new Set(examples.map((name) => name.toLowerCase()))].filter((name) =>
      steps.slice(1).some((s) => s.text.toLowerCase().includes(name)),
    );
    return buildAtlas(steps, false, recurring);
  }, [steps]);
  const here = steps.find((s) => s.heading === heading);
  const localTerm =
    findTerm(selected, index.terms) ||
    here?.defines.keys().next().value ||
    here?.mentions[0] ||
    index.terms.find((t) => index.hits.get(t)?.some((h) => h.step === here));
  const matches = localTerm ? index.hits.get(localTerm) : undefined;
  const elsewhere =
    matches?.find((h) => h.step !== here && h.relation === "Defines") ?? matches?.find((h) => h.step !== here);
  const thought =
    note?.suggestion?.explanation ||
    (elsewhere
      ? "“" +
        localTerm +
        "” " +
        (elsewhere.relation === "Defines" ? "is defined" : "also appears") +
        " in “" +
        elsewhere.step.title +
        "”."
      : outcomes[0] || current?.intent);
  useEffect(() => {
    const overview = () => show({ kind: "overview" });
    const evidence = () => show({ kind: "evidence" });
    window.addEventListener("am-evidence", evidence);
    const ask = () => {
      show(conversation);
      choose("");
      area.current?.focus();
    };
    window.addEventListener("am-overview", overview);
    window.addEventListener("am-ask", ask);
    return () => {
      window.removeEventListener("am-evidence", evidence);
      window.removeEventListener("am-overview", overview);
      window.removeEventListener("am-ask", ask);
    };
  }, []);
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    if (view.kind !== "conversation" || p?.id) el.scrollTop = 0;
    else if (messages.at(-1)?.streaming) el.scrollTop = el.scrollHeight;
  }, [messages, view, p?.id, p?.status]);
  function visit(step: Step) {
    const h = sections(editor.state.doc)[step.heading];
    if (!h || h.title !== step.title) return toast("That section changed. Search for it again.");
    jumpToSection(h.pos);
  }
  function prepare(text: string, scope = "") {
    show(conversation);
    choose(scope);
    type(text);
    area.current?.focus();
  }
  function graph(term = localTerm ?? "") {
    update(currentMarkdown());
    show({ kind: "graph", term });
  }
  const requested = deskIntent(input);
  const intent = requested === "overview" && !curriculum ? "ask" : requested;
  function submit() {
    const text = input.trim();
    if (!text || thinking || sync.id !== id) return;
    if (p) {
      if (p.status === "done") {
        p.refine?.(text);
        type("");
      }
      return;
    }
    if (intent !== "ask") includeWeb(false);
    if (intent === "graph") {
      const fresh = currentMarkdown();
      const terms =
        fresh === snapshot ? index.terms : buildAtlas(course([{ id, markdown: fresh, order: 0, links: [] }]).steps).terms;
      const term = findTerm(text, terms) ?? findTerm(selected, terms);
      graph(term ?? "");
      if (!term) toast("Choose a term from this manuscript to explore.");
      type("");
      return;
    }
    if (intent === "evidence") {
      show({ kind: "evidence" });
      type("");
      return;
    }
    if (intent === "overview" && curriculum) {
      show({ kind: "overview" });
      type("");
      return;
    }
    if (!blocks?.length) return toast("Choose the passage again.");
    const markdown = blocks.map((b) => selectionMarkdown(editor, b.from, b.to)).join("\n\n");
    if (markdown.length > 120000) return toast("Choose a shorter passage for this request.");
    show(conversation);
    if (intent === "revise" || intent === "draft") {
      const replace = intent === "revise";
      if (replace && !markdown.trim()) return toast("Select some text to revise.");
      const range = scope === "Selection" && blocks.length === 1 && blocks[0].from === from && blocks[0].to === to;
      void propose(text, scope + " · " + (current?.title || meta.title), {
        replace,
        ...(range ? { range: blocks[0] } : { blocks }),
        ...(!replace ? { insertAt: to } : {}),
      });
    } else {
      const prior = thread
        .filter((m, i) => !m.error && !m.streaming && !(m.role === "user" && thread[i + 1]?.error))
        .slice(-6);
      const pending = send(text, markdown, web, "", true, prior);
      includeWeb(false);
      if (!thread.length) begin(app.get().chat.at(-2)?.id ?? "");
      void pending;
    }
    type("");
    choose("");
    includeWeb(false);
  }
  const title = current?.title || meta.title;
  return (
    <>
      <header className="companion-head">
        <Icon name="nib" size={19} /> Amanuensis
        <span className="grow" />
        {messages.length > 0 && !p && (
          <button className="icon-btn" title="Conversation history" onClick={() => show({ kind: "history" })}>
            <Icon name="history" size={16} />
          </button>
        )}
      </header>
      <div className="desk-log" ref={log}>
        {p ? (
          <Revision p={p} />
        ) : view.kind !== "conversation" ? (
          <>
            <button className="desk-back" onClick={() => show(conversation)}>
              ‹ Back to conversation
            </button>
            {view.kind === "history" ? (
              <>
                <h2>Conversation history</h2>
                {messages.map((m) => (
                  <Turn key={m.id} m={m} />
                ))}
              </>
            ) : view.kind === "overview" ? (
              <Suspense fallback={<Spinner />}>
                <Overview editor={editor} id={id} headings={model.headings} lesson={lesson} lessons={model.lessons} />
              </Suspense>
            ) : view.kind === "evidence" ? (
              <Suspense fallback={<Spinner />}>
                <Evidence editor={editor} from={blocks?.[0]?.from ?? from} to={blocks?.at(-1)?.to ?? to} />
              </Suspense>
            ) : (
              view.kind === "graph" && (
                <>
                  <h2>Connections</h2>
                  <Suspense fallback={<Spinner />}>
                    <Graph key={view.term} initial={view.term} index={index} visit={visit} />
                  </Suspense>
                </>
              )
            )}
          </>
        ) : thread.length > 0 ? (
          <>
            {thread.map((m) => (
              <Turn m={m} key={m.id} />
            ))}
            {!busy && (
              <button
                className="desk-back"
                onClick={() => {
                  begin("");
                  choose("");
                }}
              >
                New conversation
              </button>
            )}
          </>
        ) : (
          <>
            <small>In this passage</small>
            <h2>{title}</h2>
            {thought && !dismissed.includes(thought) ? (
              <section className="desk-thought">
                <small>
                  {note
                    ? "An editorial note"
                    : elsewhere
                      ? "A connection"
                      : outcomes.length
                        ? "Learning outcome"
                        : "Purpose"}
                </small>
                <p>{thought}</p>
                <div className="row">
                  {note ? (
                    <button
                      onClick={() =>
                        editor.chain().focus().setTextSelection({ from: note.from, to: note.to }).scrollIntoView().run()
                      }
                    >
                      Show passage
                    </button>
                  ) : elsewhere ? (
                    <button onClick={() => graph()}>Follow this term →</button>
                  ) : (
                    outcomes.length > 0 && (
                      <button
                        onClick={() =>
                          prepare(
                            "Where does this lesson give students a chance to demonstrate the learning outcome? Cite specific passages.",
                            "Lesson",
                          )
                        }
                      >
                        Check this lesson
                      </button>
                    )
                  )}
                  <button onClick={() => dismiss([...dismissed, thought])}>Dismiss</button>
                </div>
              </section>
            ) : (
              <p>What would you like to work on here?</p>
            )}
            <div className="desk-starters">
              <button onClick={() => prepare("Revise this passage for clarity. Preserve my voice and meaning.", scope)}>
                Revise {ranges.Selection ? "selection" : scope.toLowerCase()}
              </button>
              <button onClick={() => graph()}>Explore connections</button>
              <button
                onClick={() =>
                  prepare(
                    "Read this manuscript as a critical reader. Suggest the three most valuable improvements and point to specific passages.",
                    "Document",
                  )
                }
              >
                Review manuscript
              </button>
            </div>
          </>
        )}
      </div>
      <div className="desk-input">
        <div className="desk-compose">
          <textarea
            id="workspace-ask"
            aria-label="Ask Amanuensis"
            placeholder={p ? "Refine this proposal…" : "How can I help?"}
            ref={area}
            value={input}
            rows={3}
            onChange={(e) => {
              type(e.target.value);
              if (!e.target.value) {
                choose("");
                includeWeb(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="row">
            {!p && (
              <select aria-label="Passage to include" value={scope} onChange={(e) => choose(e.target.value)}>
                {!blocks && (
                  <option value={scope} disabled>
                    {scope} unavailable
                  </option>
                )}
                {options.map((k) => (
                  <option key={k} value={k}>
                    {k === "Document" ? "Whole manuscript" : k === "Selection" ? k : "This " + k.toLowerCase()}
                  </option>
                ))}
              </select>
            )}
            <span className="grow" />
            {thinking ? (
              <button className="btn btn-small" onClick={p ? closeProposal : stop}>
                Stop
              </button>
            ) : (
              <button
                className="desk-send"
                aria-label="Send request"
                onClick={submit}
                disabled={!input.trim() || !blocks || p?.status === "error"}
              >
                ↑
              </button>
            )}
          </div>
        </div>
        <small>
          {p
            ? "Refine the proposed wording"
            : ["graph", "evidence", "overview"].includes(intent)
              ? "Search this document locally"
              : intent === "revise"
                ? "Preview replacement"
                : intent === "draft"
                  ? "Preview insertion at cursor"
                  : web
                    ? "Ask with web research"
                    : "Ask about the text"}{" "}
          · ⌘K
        </small>
        <details>
          <summary>What’s included?</summary>
          <p>
            Questions include the chosen passage, relevant library excerpts and up to three previous exchanges in this
            conversation. Revisions and drafts include nearby text. Both include the document description and outline. Graphs
            and course navigation run locally.
          </p>
          {!p && intent === "ask" && (
            <label>
              <input type="checkbox" checked={web} onChange={(e) => includeWeb(e.target.checked)} /> Request web research
              with this question
            </label>
          )}
          <p>Writer · {backendLabel("writer")}</p>
        </details>
      </div>
    </>
  );
}
