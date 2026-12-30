import { capital, counted, inWords } from "../../shared/counts";
import { shortAuthors } from "../../shared/csl";
import type { CitationResult, CitationVerdict } from "../../shared/scholarship";
import { jumpTo } from "../lib/amanuensis";
import { app, type ResearchItem } from "../lib/app";
import { retryRow, stopCheck, type CitationRow } from "../lib/citationCheck";
import { useStore } from "../lib/store";
import { NoticeBadge } from "./AddReference";
import { AuthorLine } from "./cards";
import { hostOf, Icon, Spinner } from "./common";

const VERDICT: Record<CitationVerdict, string> = { supported: "Supported", partly: "Partly supported", not_supported: "Not supported", cant_tell: "Can't tell" };
/** The colours the fact-check verdicts already use. */
const COLOUR: Record<CitationVerdict, string> = { supported: "supported", partly: "partially_supported", not_supported: "refuted", cant_tell: "unverifiable" };
const RANK: Record<CitationVerdict, number> = { not_supported: 1, partly: 2, cant_tell: 3, supported: 4 };

const rank = (r: CitationRow) => (r.result?.notice?.kind === "retracted" ? 0 : r.result ? RANK[r.result.verdict] : r.status === "error" ? 2.5 : 5);

const readFrom = ({ basis, basisLabel, where }: CitationResult) =>
  ({
    attachment: `Compared with your copy (${basisLabel}${where ? `, ${where}` : ""})`,
    fulltext: `Compared with the full text (${basisLabel})`,
    abstract: `Compared with the abstract only (${basisLabel})`,
    page: `Compared with the web page (${basisLabel})`,
    none: "Nothing of this source could be read",
  })[basis];

export function CitationCheckCard({ item }: { item: ResearchItem }) {
  const { rows, missing } = item.citations ?? { rows: [], missing: [] };
  const running = item.status === "running";
  const finished = rows.filter((r) => r.status === "done" || r.status === "error").length;
  const count = (v: CitationVerdict) => rows.filter((r) => r.result?.verdict === v).length;
  const retracted = new Set(rows.filter((r) => r.result?.notice?.kind === "retracted").map((r) => r.key)).size;
  const verdicts = capital([retracted && `${inWords(retracted)} retracted`, ...(["not_supported", "partly", "cant_tell", "supported"] as const).map((v) => count(v) && `${inWords(count(v))} ${VERDICT[v].toLowerCase()}`)].filter(Boolean).join(" · "));
  // Problems first once it's finished; in the document's order while it's still going.
  const ordered = running ? rows : [...rows].sort((a, b) => rank(a) - rank(b));
  return (
    <div className="card research-card">
      <div className="card-head">
        <span className="tag">Citation check</span>
        <span className="muted small">{running ? `${finished} of ${rows.length}` : capital(counted(rows.length, "citation"))}</span>
        <span className="grow" />
        {running && (
          <button className="btn btn-small" onClick={() => stopCheck(item.id)}>
            <Icon name="stop" size={12} /> Stop
          </button>
        )}
        <button
          className="icon-btn subtle"
          aria-label="Remove"
          onClick={() => {
            stopCheck(item.id);
            app.set((s) => ({ research: s.research.filter((r) => r.id !== item.id) }));
          }}
        >
          <Icon name="x" size={14} />
        </button>
      </div>
      {verdicts && <p className="card-text">{verdicts}</p>}
      {missing.length > 0 && (
        <div className="error-box small">
          No reference for {missing.map((k) => `@${k}`).join(", ")}, so {missing.length === 1 ? "it wasn't" : "they weren't"} checked.
        </div>
      )}
      {ordered.map((r) => (
        <Row key={r.id} itemId={item.id} row={r} canRetry={!running} />
      ))}
    </div>
  );
}

function Row({ itemId, row, canRetry }: { itemId: string; row: CitationRow; canRetry: boolean }) {
  const ref = useStore(app, (s) => s.meta.references.find((r) => r.id === row.key));
  const r = row.result;
  const who = [shortAuthors(ref?.csl?.author ?? ref?.author), ref?.issued.slice(0, 4)].filter(Boolean).join(", ") || ref?.title || `@${row.key}`;
  return (
    <div className={`finding sch-check ${r ? `sch-v-${COLOUR[r.verdict]}` : ""}`}>
      <div className="card-head">
        {r && <span className={`tag verdict verdict-${COLOUR[r.verdict]}`}>{VERDICT[r.verdict]}</span>}
        <NoticeBadge notice={r?.notice} />
        <span className="small sch-who" title={ref?.title}>
          {who}
        </span>
      </div>
      <button className="link-btn quote-link sch-statement" title="Go to it in the text" onClick={() => jumpTo(row.statement)}>
        “{row.statement}”
      </button>
      {row.status === "queued" && <div className="muted small">Waiting…</div>}
      {row.status === "running" && (
        <div className="working">
          <Spinner /> Reading the source…
        </div>
      )}
      {(row.status === "error" || row.status === "stopped") && (
        <div className={row.status === "error" ? "error-box" : "row muted small"}>
          {row.error ?? "Not checked."}
          {canRetry && (
            <button className="btn btn-small" onClick={() => void retryRow(itemId, row)}>
              {row.status === "error" ? "Retry" : "Check"}
            </button>
          )}
        </div>
      )}
      {r && row.status === "done" && (
        <>
          {r.notice && (
            <p className="card-text sch-warning">
              {r.notice.kind === "retracted" ? "This paper has been retracted" : "An expression of concern has been published about this paper"}
              {r.notice.date && ` (${r.notice.date})`}. {r.notice.kind === "retracted" ? "Cite it only to discuss the retraction." : "Check its standing before relying on it."}
            </p>
          )}
          <p className="card-text">{r.explanation}</p>
          {r.quote && (
            <blockquote className="source-quote">
              <Highlighted text={r.context} part={r.quote} />
            </blockquote>
          )}
          <div className="muted small">
            {readFrom(r)}
            {/^https?:/i.test(r.url) && (
              <>
                {" · "}
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {hostOf(r.url)}
                </a>
              </>
            )}
          </div>
          <AuthorLine parts={[{ verb: "Checked by", author: r.author }]} />
        </>
      )}
    </div>
  );
}

/** The source's sentence, with the words the verdict rests on picked out. */
function Highlighted({ text, part }: { text: string; part: string }) {
  const p = part.replace(/\s+/g, " ").trim();
  const at = text.indexOf(p);
  if (at < 0 || p.length === text.length) return <>{at < 0 ? p : text}</>;
  return (
    <>
      {text.slice(0, at)}
      <strong>{p}</strong>
      {text.slice(at + p.length)}
    </>
  );
}
