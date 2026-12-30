import { useState } from "react";
import { appendToParagraph, cite, insertAfter, jumpTo, researchSelection, rewriteOutcome } from "../lib/amanuensis";
import type { Alignment } from "../../shared/schemas";
import { app, backendLabel, type ResearchItem } from "../lib/app";
import { useStore } from "../lib/store";
import { AuthorLine, SourceRow } from "./cards";
import { Icon, Markdown, Spinner } from "./common";
import { CitationCheckCard } from "./CitationCheck";
import { onePerPage } from "../lib/sources";
// ------------------------------------------------------------------ research

export function ResearchTab() {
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
      <div className="muted small pad">
        Uses {backendLabel("researcher")}. With no question, it researches the selection or the paragraph at the cursor.
      </div>
      {items.length === 0 && (
        <div className="hint-box">
          <Icon name="flask" size={22} />
          <p>
            Select a passage and choose Research to find corroborating evidence, authoritative sources, precise figures and counterpoints, each with
            text you can add.
          </p>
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
  if (!quote.trim())
    return (
      <span className="al-cell al-missing" title={`Not ${label.toLowerCase()} anywhere`}>
        ✕
      </span>
    );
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
