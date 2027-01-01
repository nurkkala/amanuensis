import { leavingPassage } from "../lib/navigation";
import { useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import { partLevels } from "../../shared/curriculum";
import { numberHeadings } from "../lib/numbering";
import { reviewTarget } from "../lib/reviewTarget";
import { app, backendLabel, toast, type ChatMessage, type Proposal } from "../lib/app";
import { propose, selectionMarkdown } from "../lib/amanuensis";
import { jumpToSection, type SectionInfo } from "../lib/outline";
import { sync } from "../lib/saving";
import { useStore } from "../lib/store";
import { mentionedHeading, reviewSteps, reviewAnchor, reviewFinding } from "../lib/reviewSteps";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
import type { Range } from "../lib/workspace";
import type { sendChat } from "./Assistant";
import { useChatScroll } from "./useChatScroll";
import { Cited, LocationTitle } from "./Cited";
import { trace } from "./openTrace";

type Props = {
  reply: ChatMessage;
  editor: Editor;
  headings: SectionInfo[];
  ranges: Record<string, Range[]>;
  applied: (ask: string, label: string) => NonNullable<Proposal["onApplied"]>;
  send: typeof sendChat;
  stop: () => void;
};

export function ReviewSteps(props: Props) {
  const { reply } = props;
  const items = useMemo(() => {
    const entries = reviewSteps(reply.content);
    return (entries.length ? entries : [""]).map(reviewFinding);
  }, [reply.content]);
  const done = reply.reviewDone ?? [];
  const dismissed = reply.reviewDismissed ?? [];
  const [at, select] = useState(() =>
    Math.max(
      0,
      items.findIndex((_, i) => !done.includes(i)),
    ),
  );
  const [instructions, edit] = useState<Record<number, string>>({});
  function mark(status: "done" | "dismissed" | "open") {
    const updated = done.filter((i) => i !== at);
    const skipped = dismissed.filter((i) => i !== at);
    if (status !== "open") updated.push(at);
    if (status === "dismissed") skipped.push(at);
    app.set((s) => ({
      chat: s.chat.map((m) => (m.id === reply.id ? { ...m, reviewDone: updated, reviewDismissed: skipped } : m)),
    }));
    if (status !== "open" && updated.length < items.length) {
      const next = items.findIndex((_, i) => i > at && !updated.includes(i));
      select(
        next < 0
          ? Math.max(
              0,
              items.findIndex((_, i) => !updated.includes(i)),
            )
          : next,
      );
    }
  }
  return (
    <section className="review-steps">
      <h2>Manuscript review</h2>
      <small role="status">
        {done.length === items.length ? "All suggestions reviewed" : done.length + " of " + items.length + " done"}
      </small>
      {items.length > 1 && (
        <select
          className="input"
          aria-label="Review suggestion"
          value={at}
          onChange={(e) => select(+e.target.value)}
        >
          {items.map((item, i) => (
            <option value={i} key={i}>
              {dismissed.includes(i) ? "Dismissed · " : done.includes(i) ? "✓ " : ""}
              {i + 1}. {(item.where || item.what || item.action).split("\n")[0].slice(0, 90)}
            </option>
          ))}
        </select>
      )}
      {done.includes(at) && (
        <div className="desk-reply-actions">
          {dismissed.includes(at) ? "Dismissed" : "Done"}
          <button className="desk-back" onClick={() => mark("open")}>
            Reopen
          </button>
        </div>
      )}
      <Finding
        key={at}
        {...props}
        item={items[at]}
        text={instructions[at] ?? items[at].action}
        edit={(text) => edit({ ...instructions, [at]: text })}
        resolved={done.includes(at)}
        mark={mark}
        thread={"review-" + reply.id + "-" + at}
      />
    </section>
  );
}

function Finding({
  item,
  text,
  edit,
  thread,
  resolved,
  mark,
  editor,
  headings,
  ranges,
  applied,
  send,
  stop,
}: Props & {
  item: ReturnType<typeof reviewFinding>;
  text: string;
  edit: (text: string) => void;
  thread: string;
  resolved: boolean;
  mark: (status: "done" | "dismissed") => void;
}) {
  const { doc } = editor.state;
  const [target, choose] = useState<{ doc: typeof doc; range?: Range; index?: number }>();
  const settings = useStore(app, (s) => s.settings);
  const trust = useStore(access, (s) => s.trust);
  const accessNeeded = needsConfirmation(settings, "writer", undefined, trust);
  const meta = useStore(app, (s) => s.meta);
  const labels = useMemo(() => numberHeadings(doc, partLevels(meta)), [doc, meta]);
  const messages = useStore(app, (s) => s.chat);
  const discussion = messages.filter((m) => m.thread === thread);
  const busy = messages.some((m) => m.streaming);
  const [discuss, open] = useState(false);
  const scroll = useChatScroll(discuss ? thread : undefined, discussion.at(-1));
  const [question, ask] = useState("How would this change help the reader? What are the tradeoffs?");
  function title(h: SectionInfo) {
    const n = labels.get(h.pos);
    return n && n !== h.title ? n + " — " + h.title : h.title;
  }
  const anchor = useMemo(() => reviewAnchor(doc, headings, item.where, item.quote), [doc, headings, item]);
  const match = mentionedHeading(item.where || item.action, headings);
  const index = target?.doc === doc ? target.index : undefined;
  const section = index === undefined ? undefined : headings[index];
  const passage = target ? (target.doc === doc ? target.range : undefined) : anchor;
  const owner = passage && headings.findLast((h) => h.pos <= passage.from && h.end >= passage.to);
  const label = section
    ? title(section)
    : (target ? "Selection" : "Quoted passage") + (owner ? " · " + title(owner) : "");
  const from = passage?.from,
    to = passage?.to;
  const source = useMemo(
    () =>
      from !== undefined && to !== undefined && editor.state.doc === doc && doc.textBetween(from, to, " ").trim()
        ? selectionMarkdown(editor, from, to)
        : "",
    [editor, doc, from, to],
  );
  const { html, prerequisites } = useMemo(
    () => reviewTarget(source, meta.mode === "curriculum"),
    [source, meta.mode],
  );
  function locate(i: number) {
    if (i < 0) return choose(undefined);
    const h = headings[i];
    const start = h.notePos ?? h.pos;
    const from = start + doc.nodeAt(start)!.nodeSize;
    choose({ doc, index: i, range: from < h.bodyEnd ? { from, to: h.bodyEnd } : undefined });
    jumpToSection(h.pos);
  }
  function show() {
    if (section) return jumpToSection(section.pos);
    if (!passage) return;
    leavingPassage();
    editor.commands.setTextSelection(passage);
    editor.view.focus();
    const node = editor.view.domAtPos(editor.state.selection.from).node;
    const el = node instanceof HTMLElement ? node : node.parentElement;
    el?.scrollIntoView({ block: "center" });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el?.animate(
      [
        { backgroundColor: "#ffea52", color: "#241d00" },
        { backgroundColor: "#ffea52", color: "#241d00", offset: 0.7 },
        { backgroundColor: "transparent" },
      ],
      { duration: 2100 },
    );
  }
  const context = [item.what, item.why, text.trim()].filter(Boolean).join("\n");
  function request(chat = false) {
    if (busy || editor.state.doc !== doc || sync.id !== app.get().docId || app.get().proposal) return;
    if (accessNeeded) return reviewAccess();
    if (source.length > 120000) return toast("Select a shorter passage.");
    if (chat) {
      if (!question.trim()) return;
      void send(
        "Discuss this review suggestion without rewriting the manuscript.\n" + context + "\n\n" + question.trim(),
        source,
        false,
        "",
        true,
        discussion.filter((m) => !m.error).slice(-6),
        thread,
      );
      ask("");
      return;
    }
    if (!passage || !source || !text.trim()) return;
    const instruction = "Revise only the supplied passage. Preserve unrelated material.\n\n" + context;
    const onApplied = applied(instruction, label);
    void propose(instruction, label, {
      replace: true,
      ...(doc.resolve(passage.from).parent.inlineContent ? { range: passage } : { blocks: [passage] }),
      onApplied: (p) => {
        onApplied(p);
        mark("done");
      },
    });
  }
  return (
    <>
      <div className="review-where">
        <small>Where</small>
        {resolved ? (
          <>
            {item.where && (
              <strong>
                <Cited text={item.where} />
              </strong>
            )}
            {item.quote && <blockquote>{item.quote}</blockquote>}
            {!item.quote && !item.where && <span>Original review</span>}
          </>
        ) : source ? (
          <div className="review-target">
            <strong>
              {section ? (
                <LocationTitle {...section} />
              ) : (
                <>
                  {target ? "Selection" : "Quoted passage"}
                  {owner && (
                    <>
                      {" "}
                      · <LocationTitle {...owner} />
                    </>
                  )}
                </>
              )}
            </strong>
            {!!prerequisites.length && (
              <div className="review-prerequisites">
                <small>Prerequisites</small>
                <ul>
                  {prerequisites.map((term, i) => (
                    <li key={i}>{term}</li>
                  ))}
                </ul>
              </div>
            )}
            {html && (
              <details key={from + "-" + to} open={source.length <= 180 || !target}>
                <summary>Passage to revise</summary>
                <div className="md review-body" dangerouslySetInnerHTML={{ __html: html }} />
              </details>
            )}
            <button className="desk-back" onClick={show}>
              Show in manuscript
            </button>
            {section && <small> Heading and subsections stay unchanged.</small>}
            {!!prerequisites.length && <small> Prerequisites are included in the request.</small>}
          </div>
        ) : (
          <>
            {item.where && (
              <strong>
                <Cited text={item.where} />
              </strong>
            )}
            {item.quote && <blockquote>{item.quote}</blockquote>}
            <p>
              {target
                ? section
                  ? "This heading has no text of its own."
                  : "Your chosen passage changed."
                : item.quote
                  ? "I couldn’t verify a unique match for this quote."
                  : "The reviewer didn’t give an exact quote."}{" "}
              Choose a passage to preview a revision.
            </p>
            {match !== undefined && !section && (
              <button className="desk-back" onClick={() => locate(match)}>
                Use section “{title(headings[match])}”
              </button>
            )}
          </>
        )}
        {!resolved && (
          <details open={!source}>
            <summary>{source ? "Choose a different passage" : "Choose a passage"}</summary>
            <button
              className="btn btn-small"
              disabled={ranges.Selection?.length !== 1}
              onClick={() => choose({ doc, range: ranges.Selection[0] })}
            >
              Use selection in Write
            </button>
            {!!headings.length && (
              <select
                className="input"
                aria-label="Section to revise"
                value={index ?? -1}
                onChange={(e) => locate(+e.target.value)}
              >
                <option value={-1}>{anchor ? "Use reviewer’s quote" : "Choose a section…"}</option>
                {headings.map((h, i) => (
                  <option value={i} key={i}>
                    {title(h)}
                  </option>
                ))}
              </select>
            )}
          </details>
        )}
      </div>
      {item.what && (
        <div>
          <strong>What</strong>
          <div>
            <Cited text={item.what} />
          </div>
        </div>
      )}
      {item.why && (
        <div>
          <strong>Why</strong>
          <div>
            <Cited text={item.why} />
          </div>
        </div>
      )}
      {!resolved && (
        <label>
          <strong>Suggested action</strong>
          <textarea className="input" rows={3} value={text} onChange={(e) => edit(e.target.value)} />
        </label>
      )}
      {resolved && (
        <div>
          <strong>Suggested action</strong>
          <div>{text}</div>
        </div>
      )}
      {!resolved && (
        <>
          {accessNeeded && (
            <div className="desk-permission">
              Nothing sent. Confirm access to {accessNeeded.model}.
              <button className="btn btn-small" onClick={reviewAccess}>
                Review model access
              </button>
            </div>
          )}
          <small>Preview with {backendLabel("writer")} · includes nearby text and the document outline.</small>
          <div className="desk-reply-actions">
            <button
              className="btn btn-primary btn-small"
              disabled={!source || !text.trim() || !!accessNeeded || busy}
              onClick={() => request()}
            >
              Preview revision
            </button>
            <button className="desk-back" aria-expanded={discuss} onClick={() => open(!discuss)}>
              Discuss
            </button>
            <button className="desk-back" disabled={busy} onClick={() => mark("dismissed")}>
              Dismiss
            </button>
          </div>
          {discuss && (
            <div className="review-discuss">
              <div className="review-dialogue" {...scroll.log}>
                {discussion.map((m) => (
                  <div key={m.id}>
                    {m.error ||
                      (m.role === "user" ? (
                        <strong>{m.content.split("\n\n").at(-1)}</strong>
                      ) : (
                        <Cited text={m.content} markdown />
                      ))}
                  </div>
                ))}
              </div>
              {scroll.button}
              <label>
                Question
                <textarea className="input" rows={3} value={question} onChange={(e) => ask(e.target.value)} />
              </label>
              <small>
                Includes this suggestion{source ? " and the passage shown above" : " without a passage"},
                discussion and document context.
              </small>
              {busy ? (
                <button className="btn" onClick={stop}>
                  Stop
                </button>
              ) : (
                <button
                  className="btn btn-small"
                  disabled={!question.trim() || !!accessNeeded}
                  onClick={() => request(true)}
                >
                  Send question
                </button>
              )}
            </div>
          )}
          <div className="desk-reply-actions">
            <button className="desk-back" onClick={() => mark("done")}>
              Mark done
            </button>
            <button
              className="desk-back"
              disabled={!text.trim()}
              onClick={() => trace("Revisions", undefined, undefined, undefined, undefined, text)}
            >
              Plan changes across sections…
            </button>
          </div>
        </>
      )}
    </>
  );
}
