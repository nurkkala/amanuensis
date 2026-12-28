import { NoteReply } from "./NoteReply";
import type { Author, Source } from "../../shared/schemas";
import type { Annotation } from "../editor/annotations";
import { applyCorrection, applySuggestion, citeAfterAnno, dismiss, focusAnno, watcher } from "../lib/amanuensis";
import { isLibraryUrl } from "../../shared/library";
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

const KIND_SHORT: Record<string, string> = { "claude-cli": "Claude Code", "codex-cli": "Codex", ollama: "Ollama", openai: "Local server", demo: "Demo" };

function authorText(a: Author) {
  const name = (a.backend || KIND_SHORT[a.kind] || a.kind).replace(/\s*\([^)]*\)\s*$/, "");
  return a.model && a.model !== name ? `${name} · ${a.model}` : name;
}

/** "Suggested by Claude Code CLI · claude-opus-5-6": which AI produced a card. */
export function AuthorLine({ parts }: { parts: { verb: string; author?: Author }[] }) {
  const shown = parts.filter((p) => p.author);
  if (!shown.length) return null;
  // One AI did everything: say it once.
  const same = shown.every((p) => p.author && authorText(p.author) === authorText(shown[0].author!));
  const raw = same && shown.length > 1 ? `By ${authorText(shown[0].author!)}` : shown.map((p) => `${p.verb} ${authorText(p.author!)}`).join(" · ");
  const text = raw.charAt(0).toUpperCase() + raw.slice(1);
  return (
    <div className="author-line" title="The AI backend and model that produced this">
      <Icon name="sparkle" size={11} /> {text}
    </div>
  );
}

export function SuggestionCard({ anno, onDone }: { anno: Annotation; onDone?: () => void }) {
  const s = anno.suggestion!;
  return (
    <div className={`card card-suggestion k-${s.kind} sev-${s.severity}`}>
      <div className="card-head">
        <span className={`tag tag-${s.kind}`}>{KIND_LABEL[s.kind] ?? s.kind}</span>
        {s.severity === "important" && <span className="tag tag-important">Important</span>}
        <span className="grow" />
        <button className="icon-btn subtle" title="Dismiss" onClick={() => (dismiss(anno), onDone?.())}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {s.replacement ? (
        <div className="diff" onClick={() => focusAnno(anno)}>
          <del>{s.quote}</del> <ins>{s.replacement}</ins>
        </div>
      ) : (
        <div className="quote" onClick={() => focusAnno(anno)}>
          “{s.quote}”
        </div>
      )}
      <p className="card-text">{s.explanation}</p>
      <div className="card-actions">
        {s.replacement ? (
          <button className="btn btn-small btn-primary" onClick={() => (applySuggestion(anno), onDone?.())}>
            <Icon name="check" size={14} /> Accept
          </button>
        ) : null}
        <button className="btn btn-small" onClick={() => (dismiss(anno), onDone?.())}>
          Dismiss
        </button>
      </div>
      <NoteReply anno={anno} onDone={onDone} />
      <AuthorLine parts={[{ verb: "Suggested by", author: anno.author }]} />
    </div>
  );
}

export function ClaimCard({ anno }: { anno: Annotation }) {
  const c = anno.claim!;
  const f = anno.fact;
  const r = f?.result;
  return (
    <div className={`card card-claim ${r ? `v-${r.verdict}` : ""}`}>
      <div className="card-head">
        <span className="tag tag-claim">Claim</span>
        {r && <span className={`tag verdict verdict-${r.verdict}`}>{VERDICT_LABEL[r.verdict]}</span>}
        {r && <span className="muted small">{Math.round(r.confidence * 100)}% confident</span>}
        <span className="grow" />
        <button className="icon-btn subtle" title="Dismiss" onClick={() => dismiss(anno)}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="quote" onClick={() => focusAnno(anno)}>
        {c.claim}
      </div>
      {!f && (
        <div className="card-actions">
          <button className="btn btn-small btn-primary" onClick={() => watcher.checkNow(anno.id)}>
            <Icon name="search" size={14} /> Check this claim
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
        </div>
      )}
      {r && (
        <>
          <p className="card-text">{r.summary}</p>
          {r.correction && (
            <div className="correction">
              <div className="small muted">Suggested wording</div>
              <div>{r.correction}</div>
              <button className="btn btn-small" onClick={() => applyCorrection(anno)}>
                Use this wording
              </button>
            </div>
          )}
          {r.sources.length > 0 && (
            <div className="sources">
              {r.sources.map((s, i) => (
                <SourceRow key={i} source={s} onCite={() => citeAfterAnno(s, anno)} />
              ))}
            </div>
          )}
        </>
      )}
      <AuthorLine
        parts={[
          { verb: "Spotted by", author: anno.author },
          { verb: "checked by", author: r?.author },
        ]}
      />
    </div>
  );
}

export function SourceRow({ source, onCite }: { source: Source; onCite?: () => void }) {
  if (isLibraryUrl(source.url)) return <LibrarySourceRow source={source} onCite={onCite} />;
  return (
    <div className={`source stance-${source.stance}`}>
      <div className="source-main">
        <a href={source.url} target="_blank" rel="noopener noreferrer" className="source-title">
          {source.title || source.url}
        </a>
        <div className="source-host">
          <span className={`stance-dot stance-${source.stance}`} title={source.stance} />
          {hostOf(source.url)}
          {source.stance !== "context" && <span className="muted"> · {source.stance}</span>}
        </div>
        {source.quote && <blockquote className="source-quote">{source.quote}</blockquote>}
      </div>
      {onCite && (
        <button className="btn btn-small btn-ghost" title="Add to references and cite here" onClick={onCite}>
          Cite
        </button>
      )}
    </div>
  );
}
