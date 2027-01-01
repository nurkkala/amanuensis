import { useState } from "react";
import { app, editorRef, toast, type Proposal } from "../lib/app";
import { applyProposal, closeProposal, findElsewhere, selectionMarkdown, showVersion } from "../lib/amanuensis";
import { revisionQueue, type Change } from "../lib/revisionQueue";
import { DiffView } from "./DiffView";
import { ProposalWarnings } from "./ProposalParts";
import { Markdown } from "./common";

export function RevisionChoices({ p }: { p: Proposal }) {
  const editor = editorRef.current!;
  const [review, set] = useState(() => ({
    doc: editor.state.doc,
    remaining: revisionQueue(editor, p),
    accepted: [] as Change[],
    at: 0,
  }));
  const [draft, edit] = useState<string>();
  const { doc, remaining, accepted, at } = review;
  const [current, ...rest] = remaining;
  const value = draft ?? current.after;
  const searching = p.elsewhere?.status === "running";
  const related = current.related !== undefined;
  const total = at + remaining.length;
  function finish(changes: Change[]) {
    closeProposal();
    if (changes.length)
      p.onApplied?.({
        ...p,
        original: changes.map((c) => c.before).join("\n\n"),
        text: changes.map((c) => c.after).join("\n\n"),
      });
    editor.view.focus();
  }
  function decide(apply: boolean) {
    if (app.get().proposal !== p || searching) return;
    const kept = accepted.slice();
    let next = rest;
    if (apply) {
      if (
        doc !== editor.state.doc ||
        (!accepted.length &&
          ([p, ...(p.also ?? [])].some((r) => r.to > doc.content.size) ||
            [p, ...(p.also ?? [])].map((r) => selectionMarkdown(editor, r.from, r.to)).join("\n\n") !==
              p.original))
      ) {
        return toast("The passage changed. Close this preview and request a new one.");
      }
      const { from, to, before, also } = current;
      if (
        !applyProposal(
          {
            ...p,
            from,
            to,
            also,
            original: before,
            text: value,
            elsewhere: undefined,
            blocks: !doc.resolve(from).depth,
          },
          "replace",
        )
      )
        return;
      kept.push({ ...current, after: value });
      const growth = editor.state.doc.content.size - doc.content.size;
      next = rest.map((c) => (c.from >= to ? { ...c, from: c.from + growth, to: c.to + growth } : c));
    }
    // Related wording only makes sense after accepting a primary change.
    if (!next.length || (!kept.length && next[0].related !== undefined)) return finish(kept);
    set({ doc: apply ? editor.state.doc : doc, remaining: next, accepted: kept, at: at + 1 });
    edit(undefined);
    // Refining the old full proposal would reintroduce resolved changes.
    app.set({ proposal: { ...p, refine: undefined } });
  }
  const noChange = current.before === value.trim();
  const deletion = !value.trim() && !!current.before && !!p.text.trim() && !current.after;
  return (
    <div className="revision-choice">
      <small role="status">
        {related ? "Related wording · " : ""}Change {at + 1} of {total}
      </small>
      {related && <p>{current.related}</p>}
      <DiffView key={at} before={current.before} after={value} empty="No wording changed." />
      {draft !== undefined && (
        <label>
          Edit proposed text
          <textarea className="input" rows={6} value={value} onChange={(e) => edit(e.target.value)} autoFocus />
        </label>
      )}
      <ProposalWarnings
        p={{ ...p, original: current.before, text: value, refine: draft === undefined ? p.refine : undefined }}
      />
      {!p.text.trim() && <p role="alert">The model returned no replacement. Edit the wording or try again.</p>}
      {deletion && <p>This removes the displayed passage.</p>}
      <div className="row">
        <button
          className="btn btn-primary btn-small"
          disabled={searching || noChange || (!value.trim() && (!!current.after || !p.text.trim()))}
          onClick={() => decide(true)}
        >
          Apply
        </button>
        <button
          className="btn btn-small"
          disabled={searching}
          onClick={() => edit(draft === undefined ? current.after : undefined)}
        >
          {draft === undefined ? "Edit" : "Cancel edit"}
        </button>
        <button className="desk-back" disabled={searching} onClick={() => decide(false)}>
          Ignore
        </button>
      </div>
      {total > 1 && <small>Apply changes the manuscript now. Undo each edit with ⌘Z or Ctrl+Z.</small>}
      {!at && draft === undefined && (
        <>
          {p.versions && p.versions.length > 1 && (
            <div className="row">
              <button className="btn btn-small" disabled={!p.at} onClick={() => showVersion(p.at! - 1)}>
                Earlier
              </button>
              {(p.at ?? 0) + 1} of {p.versions.length}
              <button
                className="btn btn-small"
                disabled={p.at === p.versions.length - 1}
                onClick={() => showVersion(p.at! + 1)}
              >
                Later
              </button>
            </div>
          )}
          <details>
            <summary>Read the result</summary>
            <Markdown text={p.text} />
          </details>
          {p.text && p.text !== p.original && !p.also && (
            <details>
              <summary>Check related wording</summary>
              <small>This check includes the whole manuscript. Review each match after the main revision.</small>
              {!p.elsewhere && (
                <button className="btn btn-small" onClick={() => void findElsewhere()}>
                  Find matching changes elsewhere
                </button>
              )}
            </details>
          )}
          {searching && <p role="status">Checking the manuscript…</p>}
          {p.elsewhere?.error && <p role="alert">{p.elsewhere.error}</p>}
          {p.elsewhere?.status === "done" && (
            <small>Related changes to review · {remaining.filter((c) => c.related !== undefined).length}</small>
          )}
        </>
      )}
      <small>{p.versions?.[p.at ?? 0]?.by}</small>
      {(remaining.length > 1 || searching) && (
        <button className="desk-back" onClick={() => finish(accepted)}>
          {at ? "Skip remaining changes" : "Close preview"}
        </button>
      )}
    </div>
  );
}
