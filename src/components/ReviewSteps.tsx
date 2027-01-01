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
import { mentionedHeading, reviewSteps } from "../lib/reviewSteps";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
import type { Range } from "../lib/workspace";
import { trace } from "./openTrace";

type Props = {
  reply: ChatMessage;
  editor: Editor;
  headings: SectionInfo[];
  ranges: Record<string, Range[]>;
  applied: (ask: string, label: string) => NonNullable<Proposal["onApplied"]>;
};

export function ReviewSteps({ reply, editor, headings, ranges, applied }: Props) {
  const items = useMemo(() => {
    const entries = reviewSteps(reply.content);
    return entries.length ? entries : [""];
  }, [reply.content]);
  const done = reply.reviewDone ?? [];
  const [at, select] = useState(() =>
    Math.max(
      0,
      items.findIndex((_, i) => !done.includes(i)),
    ),
  );
  const [instructions, edit] = useState<Record<number, string>>({});
  const text = instructions[at] ?? items[at] ?? "";
  const [target, choose] = useState<{ index: number; doc: typeof editor.state.doc }>();
  const settings = useStore(app, (s) => s.settings);
  const trust = useStore(access, (s) => s.trust);
  const accessNeeded = needsConfirmation(settings, "writer", undefined, trust);
  const { doc } = editor.state;
  const meta = useStore(app, (s) => s.meta);
  const labels = useMemo(() => numberHeadings(doc, partLevels(meta)), [doc, meta]);
  function headingTitle(h: SectionInfo) {
    const number = labels.get(h.pos);
    return number && number !== h.title ? number + " — " + h.title : h.title;
  }
  const match = useMemo(() => mentionedHeading(items[at] ?? "", headings), [items, at, headings]);
  const index =
    target?.doc === doc &&
    editor.state.selection.empty &&
    editor.state.selection.from === headings[target.index]?.pos + 1
      ? target.index
      : undefined;
  const section = index !== undefined ? headings[index] : undefined;
  const selected = ranges.Selection;
  const paragraph = ranges.Paragraph?.[0];
  // Exclude the heading, author notes and all subsections from a section rewrite.
  const start = section && (section.notePos ?? section.pos);
  const bodyStart = start !== undefined ? start + doc.nodeAt(start)!.nodeSize : undefined;
  const body =
    section && bodyStart !== undefined && section.bodyEnd > bodyStart
      ? { from: bodyStart, to: section.bodyEnd }
      : undefined;
  const passage = selected ? (selected.length === 1 ? selected[0] : undefined) : section ? body : paragraph;
  const owner = passage && headings.findLast((h) => h.pos <= passage.from && h.end >= passage.to);
  const location = owner ? headingTitle(owner) : "";
  const scope = selected ? "Selection" : section ? "Section text" : "Current paragraph";
  const label = location ? (section && !selected ? location : scope + " · " + location) : scope;
  const from = passage?.from;
  const to = passage?.to;
  const source = useMemo(
    () =>
      from !== undefined && to !== undefined && editor.state.doc === doc && doc.textBetween(from, to, " ").trim()
        ? selectionMarkdown(editor, from, to)
        : "",
    [editor, doc, from, to],
  );
  const { html, prerequisites } = useMemo(() => reviewTarget(source, meta.mode === "curriculum"), [source, meta.mode]);
  function go(i: number) {
    choose(undefined);
    select(i);
  }
  function locate(i: number) {
    if (i < 0) {
      choose(undefined);
      return;
    }
    jumpToSection(headings[i].pos);
    choose({ doc, index: i });
  }
  function mark(complete: boolean) {
    const updated = complete ? [...new Set([...done, at])] : done.filter((n) => n !== at);
    app.set((s) => ({ chat: s.chat.map((m) => (m.id === reply.id ? { ...m, reviewDone: updated } : m)) }));
    if (complete && updated.length < items.length) {
      const next = items.findIndex((_, i) => i > at && !updated.includes(i));
      go(
        next < 0
          ? Math.max(
              0,
              items.findIndex((_, i) => !updated.includes(i)),
            )
          : next,
      );
    }
  }
  function preview() {
    if (
      !passage ||
      !source ||
      !text.trim() ||
      editor.state.doc !== doc ||
      sync.id !== app.get().docId ||
      app.get().proposal
    )
      return;
    if (accessNeeded) return reviewAccess();
    if (source.length > 120000) return toast("Select a shorter passage.");
    const instruction =
      "Revise only the supplied passage to address this review suggestion. Preserve unrelated material.\n\n" +
      text.trim();
    const onApplied = applied(instruction, label);
    void propose(instruction, label, {
      replace: true,
      ...(selected && doc.resolve(passage.from).parent.inlineContent ? { range: passage } : { blocks: [passage] }),
      onApplied: (p) => {
        onApplied(p);
        mark(true);
      },
    });
  }
  return (
    <section className="review-steps">
      <h2>Manuscript review</h2>
      <small role="status">
        {done.length === items.length && items.length
          ? "All suggestions reviewed"
          : done.length + " of " + items.length + " done"}
      </small>
      {items.length > 1 && (
        <select className="input" aria-label="Review suggestion" value={at} onChange={(e) => go(+e.target.value)}>
          {items.map((item, i) => (
            <option value={i} key={i}>
              {done.includes(i) ? "✓ " : ""}
              {i + 1}. {item.split("\n")[0].slice(0, 90)}
            </option>
          ))}
        </select>
      )}
      <label>
        What should change?
        <textarea
          className="input"
          rows={5}
          value={text}
          onChange={(e) => edit({ ...instructions, [at]: e.target.value })}
          placeholder="Describe one change from the review."
        />
      </label>
      <p>Choose a section or select text in Write. You can make the edit yourself and mark it done.</p>
      {match !== undefined && index !== match && (
        <button className="desk-back" onClick={() => locate(match)}>
          Go to “{meta.mode === "curriculum" ? headingTitle(headings[match]) : headings[match].title}” →
        </button>
      )}
      {!!headings.length && (
        <select
          className="input"
          aria-label="Section to revise"
          value={index ?? -1}
          onChange={(e) => locate(+e.target.value)}
        >
          <option value={-1}>Use cursor or selection</option>
          {headings.map((h, i) => (
            <option value={i} key={i}>
              {headingTitle(h)}
            </option>
          ))}
        </select>
      )}
      {source ? (
        <div className="review-target">
          <strong>{label}</strong>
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
            <details key={from + "-" + to} open={source.length <= 180}>
              <summary>Passage to revise</summary>
              <div className="md review-body" dangerouslySetInnerHTML={{ __html: html }} />
            </details>
          )}
          <small>
            {section && !selected ? "Heading and subsections stay unchanged. " : ""}
            {!!prerequisites.length && "Prerequisites are included in the request. "}
            Preview with {backendLabel("writer")} · includes nearby text and the document outline.
          </small>
        </div>
      ) : (
        <small>
          {section && !selected
            ? "This heading has no text of its own. Choose a subsection."
            : "Select one continuous passage or click a paragraph in Write."}
        </small>
      )}
      {accessNeeded && (
        <div className="desk-permission">
          Nothing sent. Confirm access to {accessNeeded.model} for a preview.
          <button className="btn btn-small" onClick={reviewAccess}>
            Review model access
          </button>
        </div>
      )}
      <div className="desk-reply-actions">
        <button
          className="btn btn-primary btn-small"
          disabled={!source || !text.trim() || !!accessNeeded}
          onClick={preview}
        >
          Preview revision
        </button>
        <button className="desk-back" onClick={() => mark(!done.includes(at))}>
          {done.includes(at) ? "Reopen" : "Mark done"}
        </button>
      </div>
      <button
        className="desk-back"
        disabled={!text.trim()}
        onClick={() => trace("Revisions", undefined, undefined, undefined, undefined, text)}
      >
        Plan changes across sections…
      </button>
    </section>
  );
}
