import { useMemo } from "react";
import { Ago } from "./Ago";
import { NoteReply } from "./NoteReply";
import type { Author, Source } from "../../shared/schemas";
import type { Annotation } from "../editor/annotations";
import { confirmClaim, applyCorrection, applySuggestion, citeAfterAnno, dismiss, focusAnno, lostBy, unplaced, UNPLACED, watcher } from "../lib/amanuensis";
import { editorRef } from "../lib/app";
import { listLost } from "../lib/rewrite";
import { authorText } from "../lib/models";
import { isLibraryUrl } from "../../shared/library";
import { onePerPage, type SourcePage } from "../lib/sources";
import { CiteButton, useCiting } from "./CiteButton";
import { LibrarySourceRow } from "./Library";
import { hostOf, Icon, Spinner } from "./common";

export const KIND_LABEL: Record<string, string> = {
  clarity: "Clarity",
  concision: "Concision",
  correctness: "Correctness",
  grammar: "Grammar",
  terminology: "Terminology",
  consistency: "Consistency",
  structure: "Structure",
  evidence: "Evidence",
  style: "Style",
  enhancement: "Idea",
};

export const VERDICT_LABEL: Record<string, string> = {
  supported: "Supported",
  partially_supported: "Partly supported",
  disputed: "Disputed",
  refuted: "Refuted",
  unverifiable: "Unverifiable",
};

/** "Suggested by Claude Code CLI · claude-opus-5-6": which AI produced a card. */
export function AuthorLine({ parts, at }: { parts: { verb: string; author?: Author }[]; /** When the card was made, if that isn't when the first of these finished. */ at?: number }) {
  const shown = parts.filter((p) => p.author);
  if (!shown.length) return null;
  // One AI did everything: say it once.
  const same = shown.every((p) => p.author && authorText(p.author) === authorText(shown[0].author!));
  const raw = same && shown.length > 1 ? `By ${authorText(shown[0].author!)}` : shown.map((p) => `${p.verb} ${authorText(p.author!)}`).join(" · ");
  const text = raw.charAt(0).toUpperCase() + raw.slice(1);
  const made = at || shown[0].author!.at;
  const later = shown.slice(1).flatMap(({ verb, author }) => (made && author!.at ? [{ what: verb.replace(/ by$/, "").replace(/^./, (c) => c.toUpperCase()), at: author!.at }] : []));
  return (
    <div className="author-line">
      <Icon name="sparkle" size={11} /> <span title="The AI backend and model that produced this">{text}</span>
      <Ago at={made} later={later} />
    </div>
  );
}

// Keep a native button for keyboard users. The rest of the card is a
// larger click target, except while copying text or using another control.
function selectPassage(anno: Annotation, event: React.MouseEvent<HTMLDivElement>) {
  const { currentTarget: card, target } = event;
  if (!(target instanceof Element) || !card.contains(target) || event.defaultPrevented) return;
  if (!target.closest(".note-passage")) {
    if (!card.closest(".companion")) return;
    if (target.closest("button, a, input, textarea, select, label, summary, [role=button], [contenteditable], [tabindex]")) return;
  }
  const selection = window.getSelection();
  if (event.detail && selection && !selection.isCollapsed && selection.containsNode(card, true)) return;
  focusAnno(anno);
}

/** Whether a note's words can be replaced, and what to know before doing so. */
function useChange(anno: Annotation, replacement: string | undefined) {
  const editor = editorRef.current;
  const block = editor && anno.to <= editor.state.doc.content.size ? editor.state.doc.resolve(anno.from).parent : null;
  return useMemo(() => {
    if (!editor || !block || !replacement) return { can: !!replacement, warning: null };
    const why = unplaced(editor, anno);
    if (why) return { can: false, warning: why === "changed" ? null : UNPLACED[why] };
    const lost = lostBy(editor, anno, replacement);
    return { can: true, warning: lost.length ? <><b>Missing from the new text:</b> {listLost(lost)}</> : null };
    // The note itself is a new object after every edit anywhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, block, anno.text, replacement]);
}

export function SuggestionCard({ anno, onDone }: { anno: Annotation; onDone?: () => void }) {
  const s = anno.suggestion!;
  const { can, warning } = useChange(anno, s.replacement);
  return (
    <div className={`card card-suggestion k-${s.kind} sev-${s.severity}`} onClick={(e) => selectPassage(anno, e)}>
      <div className="card-head">
        <span className={`tag tag-${s.kind}`}>{KIND_LABEL[s.kind] ?? s.kind}</span>
        {s.severity === "important" && <span className="tag tag-important">Important</span>}
        <span className="grow" />
        <button className="icon-btn subtle" title="Dismiss" onClick={() => (dismiss(anno), onDone?.())}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {s.replacement ? (
        <button type="button" className="note-passage diff" title="Select passage in Write">
          <del>{s.quote}</del> <ins>{s.replacement}</ins>
        </button>
      ) : (
        <button type="button" className="note-passage quote" title="Select passage in Write">
          “{s.quote}”
        </button>
      )}
      <p className="card-text">{s.explanation}</p>
      {warning && <p className="small passage-lost">{warning}</p>}
      <div className="card-actions">
        {can ? (
          <button className="btn btn-small btn-primary" onClick={() => (applySuggestion(anno), onDone?.())}>
            Make this change
          </button>
        ) : null}
        <button className="btn btn-small" onClick={() => (dismiss(anno), onDone?.())}>
          Dismiss
        </button>
      </div>
      <NoteReply anno={anno} onDone={onDone} />
      <AuthorLine at={anno.createdAt} parts={[{ verb: "Suggested by", author: anno.author }]} />
    </div>
  );
}

export function ClaimCard({ anno }: { anno: Annotation }) {
  const c = anno.claim!;
  const f = anno.fact;
  const r = f?.result;
  const { can, warning } = useChange(anno, r?.correction);
  return (
    <div className={`card card-claim ${r ? `v-${r.verdict}` : ""}`} onClick={(e) => selectPassage(anno, e)}>
      <div className="card-head">
        <span className="tag tag-claim">Claim</span>
        {r && <span className={`tag verdict verdict-${r.verdict}`}>{VERDICT_LABEL[r.verdict]}</span>}
        {r && <span className="muted small">{Math.round(r.confidence * 100)}% confident</span>}
        <span className="grow" />
        <button className="icon-btn subtle" title="Dismiss" onClick={() => dismiss(anno)}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <button type="button" className="note-passage quote" title="Select passage in Write">
        {c.claim}
      </button>
      {anno.confirmedAt && (
        <div className="card-actions">
          <strong>Author confirmed</strong>
          <Ago at={anno.confirmedAt} />
          <button className="btn btn-small" onClick={() => confirmClaim(anno.id, false)}>Undo confirmation</button>
        </div>
      )}
      {anno.previousFact && !r && !anno.confirmedAt && <p className="muted">The wording changed. Check the revised claim again.</p>}
      {!f && !anno.confirmedAt && (
        <div className="card-actions">
          <button className="btn btn-small btn-primary" onClick={() => watcher.checkNow(anno.id)}>
            <Icon name="search" size={14} /> Check this claim
          </button>
          <button className="btn btn-small" title="Record your judgment locally without a search" onClick={() => confirmClaim(anno.id, true)}>
            I confirm this claim
          </button>
          <span className="muted small">{c.checkworthiness} priority</span>
        </div>
      )}
      {(f?.status === "queued" || f?.status === "checking") && (
        <div className="working">
          <Spinner /> {f.status === "queued" ? "Waiting to check…" : "Searching for evidence…"}
        </div>
      )}
      {f?.status === "error" && (
        <div className="error-box">
          {f.error}
          <button className="btn btn-small" onClick={() => watcher.checkNow(anno.id)}>
            Retry
          </button>
          {!anno.confirmedAt && <button className="btn btn-small" onClick={() => confirmClaim(anno.id, true)}>I confirm this claim</button>}
        </div>
      )}
      {r && (
        <>
          <p className="card-text">{r.summary}</p>
          {r.correction && (
            <div className="correction">
              <div className="small muted">Suggested wording</div>
              <div>{r.correction}</div>
              {warning && <p className="small passage-lost">{warning}</p>}
              {can && <button className="btn btn-small" onClick={() => applyCorrection(anno)}>
                Use this wording
              </button>}
            </div>
          )}
          {!r.sources.length && <p className="muted">Model assessment only. No sources were verified.</p>}
          {r.sources.length > 0 && (
            <div className="sources">
              {onePerPage(r.sources).map((s, i) => (
                <SourceRow key={i} source={s} at={anno.to} onCite={() => citeAfterAnno(s, anno)} />
              ))}
            </div>
          )}
        </>
      )}
      <AuthorLine
        at={anno.createdAt}
        parts={[
          { verb: "Spotted by", author: anno.author },
          { verb: "checked by", author: r?.author },
        ]}
      />
    </div>
  );
}

interface SourceRowProps {
  source: Source & Partial<SourcePage>;
  onCite?: () => unknown;
  /** Where Cite puts it, when that isn't the cursor. It then counts as cited only if it's cited there. */
  at?: number;
}

export const SourceRow = (p: SourceRowProps) => (isLibraryUrl(p.source.url) ? <LibrarySourceRow {...p} /> : <WebSourceRow {...p} />);

function WebSourceRow({ source, onCite, at }: SourceRowProps) {
  const c = useCiting(source, at, onCite);
  const quotes = source.quotes ?? (source.quote ? [{ text: source.quote, stance: source.stance }] : []);
  return (
    <div className={`source stance-${source.stance} ${c.cited ? "cited" : ""}`}>
      <div className="source-main">
        <a href={source.url} target="_blank" rel="noopener noreferrer" className="source-title">
          {source.title || source.url}
        </a>
        {!c.shut && <div className="source-host">
          <span className={`stance-dot stance-${source.stance}`} title={source.stance} />
          {hostOf(source.url)}
          {source.mixed ? <span className="muted"> · supports and contradicts</span> : source.stance !== "context" && <span className="muted"> · {source.stance}</span>}
        </div>}
        {!c.shut && quotes.map((q, i) => (
          <blockquote key={i} className="source-quote">
            {source.mixed && q.stance !== "context" && <span className={`stance-dot stance-${q.stance}`} title={q.stance} />}
            {q.text}
          </blockquote>
        ))}
      </div>
      {onCite && <CiteButton c={c} again={at === undefined} />}
    </div>
  );
}
