import { leavingPassage } from "../lib/navigation";
import { FocusGraph, GraphDetails } from "./FocusGraph";
import { useMemo, useState } from "react";
import { stages, type OutcomeLink, type Stage } from "../../shared/workshop";
import { alignmentLead, chapterFromMarkdown, coverage, linkFor, type Outcome, type Evidence } from "../lib/coverage";
import { useStore } from "../lib/store";
import { editorRef, toast, app } from "../lib/app";
import { lessonAt, sections } from "../lib/outline";
import { currentMarkdown, sync } from "../lib/saving";
import { checkAlignment, jumpTo, propose } from "../lib/amanuensis";
import { draftOutcomes } from "../lib/curriculum";
import { markAssessment } from "../../shared/curriculum";
import type { WorkshopProps } from "./Workshop";

const briefs: Record<Stage, string> = {
  Teaching: "Teach the skill with a worked example, explaining each decision. End with a common misconception and how to correct it.",
  Practice: "Design a short hands-on exercise with inputs, a task, a hint, and a way to check the result independently.",
  Formative: "Write a low-stakes check that elicits the stated action. Include likely errors and actionable feedback for each.",
  Summative: "Design an authentic performance task, an observable success criterion, and a short scoring rubric aligned to the action.",
};
function draft(outcome: Outcome, stage: Stage) {
  const editor = editorRef.current;
  if (!editor) return;
  const doc = editor.state.doc;
  const h = sections(doc)[outcome.heading];
  const lesson = h && lessonAt(doc, h.pos);
  const depth = lesson ? Math.min(6, lesson.level + 1) : 1;
  const end = lesson?.end ?? doc.content.size;
  const label = stage + " · " + outcome.text;
  return propose(
    [
      briefs[stage],
      "Target only this learning outcome: " + outcome.text,
      "Match the audience and prerequisites in the supplied text. Use Markdown. Start with a short descriptive heading at level " + depth + ".",
    ].join(" "),
    label,
    {
      replace: false,
      range: { from: (lesson?.pos ?? 0) + 1, to: end - 1 },
      insertAt: end,
      finish: (body) => {
        const title = body.match(/^#+\s+([^\n{]+)/)?.[1].trim() || stage;
        const content = body.replace(/^#+\s+.*\n?/, "").trim();
        const result = "#".repeat(depth) + " " + title + (stage === "Practice" ? " {.practice}" : "") + "\n\n" + content;
        return stage === "Formative" || stage === "Summative"
          ? markAssessment(result, stage === "Formative" ? "formative" : "summative", stage, depth)
          : result;
      },
    },
  );
}
export function Outcomes({ id, text, desk, run, send, close,heading,outcome }: WorkshopProps) {
  const [stage, focus] = useState<Stage>("Teaching"),
    [filter, search] = useState("");
  const [preview, show] = useState<Evidence>();
  const [area, setArea] = useState("All");
  const model = useMemo(() => {
    const docs = [{ id, markdown: text, order: desk.order, links: desk.links }, ...desk.members];
    const chapters = docs.map(chapterFromMarkdown);
    return {
      ...coverage(
        chapters,
        docs.flatMap((d) => d.links),
      ),
      problems: chapters.filter((c) => c.problem),
    };
  }, [desk, id, text]);
  const { rows, evidence, changes, unmapped, empty } = model;
  const report = useStore(app, (s) => s.research.find((r) => r.alignment)?.alignment);
  const [index,pick]=useState(()=>{
    if(outcome){
      const exact=rows.findIndex(r=>r.outcome.heading===heading&&r.outcome.text===outcome);
      if(exact>=0)return exact;
    }
    if(heading===undefined)return 0;
    const target=model.evidence.find(e=>e.chapter.id===id&&e.heading===heading);
    return Math.max(0,rows.findIndex(r=>r.outcome.chapter.id===id&&(r.outcome.heading===heading||r.outcome.lesson===target?.lesson)||r.linked.some(c=>c.source===target&&target!==undefined)));
  });
  const row = rows[index];
  const local = row?.outcome.chapter.id === id;
  function safe() {
    if (sync.id === id && currentMarkdown() === text) return true;
    toast("This manuscript changed. Reopen Trace to refresh the map.");
    return false;
  }
  function update(links: OutcomeLink[]) {
    if (safe()) run(() => send({ op: "coverage", rev: desk.coverageRev, links }));
  }
  function remove(link: OutcomeLink) {
    update(desk.links.filter((l) => l !== link));
  }
  function visit(e: Evidence) {
    if (!safe()) return;
    close();
    const editor = editorRef.current;
    if (!editor) return;
    const pos = sections(editor.state.doc)[e.heading]?.pos ?? 0;
    leavingPassage();
    editor
      .chain()
      .focus()
      .setTextSelection(pos + 1)
      .scrollIntoView()
      .run();
  }
  function select(i: number, s: Stage) {
    show(undefined);
    pick(i);
    focus(s);
    search("");
  }
  const suggestions = row?.suggestions.filter((s) => s.source.stage === stage) ?? [];
  const lead = local && row ? alignmentLead(report, row.outcome, stage, evidence) : undefined;
  const candidates = filter.trim()
    ? evidence.filter((e) => [e.chapter.title, e.section, e.text].join(" ").toLowerCase().includes(filter.trim().toLowerCase()))
    : [...new Set([...(lead?.source ? [lead.source] : []), ...suggestions.map((s) => s.source)])];
  const fully = rows.filter((r) => !r.gaps.length).length;
  const matching = rows
    .map((r, i) => ({ ...r, i }))
    .filter((r) => area === "All" || (area === "Warnings" ? r.warnings.length : r.gaps.includes(area as Stage)));
  function showSource(e: Evidence) {
    return (
      <details key={e.chapter.id + ":" + e.heading} className="out-source">
        <summary>
          {e.role && <span className="kind-chip" data-section-tone={e.tone}>{e.role}</span>} {e.chapter.title} · {e.section}
        </summary>
        <pre>{e.text}</pre>
        {e.chapter.id === id && (
          <button className="btn btn-small" onClick={() => visit(e)}>
            Go to section
          </button>
        )}
      </details>
    );
  }
  const anchored=new Map<OutcomeLink,OutcomeLink>();
  for(const r of rows)for(const c of r.linked){
    if(c.link.owner!==id||!c.source)continue;
    const next=linkFor(r.outcome,c.source,c.link.stage);
    if((!c.link.lessonId&&next.lessonId)||(!c.link.sectionId&&next.sectionId))anchored.set(c.link,next);
  }
  return (
    <div className="outcomes">
      {!!anchored.size&&<button className="btn" onClick={()=>update(desk.links.map(l=>anchored.get(l)??l))}>Attach heading IDs to {anchored.size} confirmed links</button>}
      <div className="wkrow">
        <h3>Learning outcomes</h3>
        <span className="grow" />
        <button
          className="btn btn-small"
          title="Send the current manuscript to the configured reviewer"
          onClick={() => {
            if (safe()) {
              close();
              void checkAlignment();
            }
          }}
        >
          Run AI alignment review
        </button>
      </div>
      <p>
        Where do learners encounter a skill, try it and demonstrate it? Confirm links after reading the passages. A gap means no link has been
        confirmed.
      </p>
      {model.problems.map((c) => (
        <p role="alert" key={c.id}>
          {c.title} · {c.problem}
        </p>
      ))}
      {!!empty.length && (
        <details>
          <summary>Parts without stated learning outcomes · {empty.length}</summary>
          {empty.map((l) => (
            <p key={l.chapter.id + ":" + l.heading}>
              {l.title}{" "}
              {l.chapter.id === id && (
                <button
                  className="btn btn-small"
                  onClick={() => {
                    if (!safe()) return;
                    const ed = editorRef.current;
                    const h = ed && sections(ed.state.doc)[l.heading];
                    if (ed && h) {
                      leavingPassage();
                      close();
                      ed.chain()
                        .focus()
                        .setTextSelection(h.pos + 1)
                        .scrollIntoView()
                        .run();
                    }
                  }}
                >
                  Go to heading
                </button>
              )}
            </p>
          ))}
        </details>
      )}
      {!!changes.length && (
        <details open className="out-impact">
          <summary>
            Recheck {changes.length} {changes.length === 1 ? "link" : "links"}
          </summary>
          {changes.map(({ link, changes: reasons, source, outcome }, i) => (
            <article key={i}>
              <strong>{link.outcome}</strong> → {link.stage} · {link.section}
              <p>{reasons.join(" · ")}</p>
              {source && showSource(source)}
              {link.owner === id ? (
                <div className="wkrow">
                  {outcome && source && (
                    <button
                      className="btn btn-small"
                      onClick={() => update(desk.links.map((l) => (l === link ? linkFor(outcome, source, link.stage) : l)))}
                    >
                      Reconfirm link
                    </button>
                  )}
                  <button className="btn btn-small" onClick={() => remove(link)}>
                    Remove old link
                  </button>
                </div>
              ) : (
                <small>Edit in {outcome?.chapter.title ?? link.lesson}</small>
              )}
            </article>
          ))}
        </details>
      )}
      {!rows.length ? (
        <article>
          <h4>Start with what a learner can do</h4>
          <p>Add a list under a Learning outcomes heading or after “By the end of this lesson, you will be able to:”</p>
          <pre>- Diagnose a race condition from an execution trace.{"\n"}- Correct the program and explain why the fix works.</pre>
          <button
            className="btn"
            onClick={() => {
              if (safe()) {
                close();
                void draftOutcomes();
              }
            }}
          >
            Draft outcomes with AI at cursor
          </button>
        </article>
      ) : (
        <>
          <div className="wkrow">
            <strong>
              {fully} of {rows.length} linked at all four stages
            </strong>
            <span className="grow" />
            <select
              aria-label="Filter learning outcomes"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                pick(-1);
              }}
            >
              <option value="All">All outcomes</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s} gaps
                </option>
              ))}
              <option value="Warnings">Design warnings</option>
            </select>
          </div>
          <div className="out-grid">
            <table>
              <thead>
                <tr>
                  <th>Outcome</th>
                  {stages.map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matching.map(({ outcome: o, linked, i, warnings, suggestions }) => (
                  <tr key={i}>
                    <td>
                      <small>{o.chapter.title === o.lesson ? o.lesson : o.chapter.title + " · " + o.lesson}</small>
                      <br />
                      {o.text}
                      {warnings.length > 0 && " ⚑"}
                    </td>
                    {stages.map((s) => {
                      const count = linked.filter((l) => l.link.stage === s).length;
                      const value = count ? "✓ " + count : suggestions.some((x) => x.source.stage === s) ? "Review" : "Gap";
                      return (
                        <td key={s}>
                          <button
                            className="btn btn-small"
                            aria-label={s + " · " + o.text + " · " + value}
                            aria-pressed={index === i && stage === s}
                            onClick={() => select(i, s)}
                          >
                            {value}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!matching.length && <p>No matching outcomes.</p>}
          {row && matching.some((r) => r.i === index) && (
            <article>
              <div className="wkrow">
                <strong>
                  {stage} · {row.outcome.text}
                </strong>
                <span className="grow" />
                {local && (
                  <button
                    className="btn btn-small"
                    onClick={() => {
                      if (safe()) {
                        close();
                        jumpTo(row.outcome.text);
                      }
                    }}
                  >
                    Go to outcome
                  </button>
                )}
              </div>
              <GraphDetails key={index} label="Show outcome graph">
                <FocusGraph
                  label="Learning outcome"
                  root={row.outcome.text}
                  links={stages.flatMap((s) => {
                    const confirmed = row.linked.filter((c) => c.link.stage === s);
                    const stale = changes.filter((c) => c.outcome === row.outcome && c.link.stage === s);
                    const entries = [...confirmed, ...stale];
                    return (entries.length ? entries : [undefined]).map((c) => ({
                      relation: s,
                      warning: !c || !!c.changes.length,
                      title: c
                        ? (c.changes.length ? "Recheck · " : "") + (c.link.section.split(" › ").pop() || c.link.section)
                        : "Gap · Find evidence",
                      detail: c?.link.section,
                      open: () => {
                        select(index, s);
                        show(c?.source);
                      },
                    }));
                  })}
                />
                {preview && (
                  <pre>
                    {preview.role && <span className="kind-chip" data-section-tone={preview.tone}>{preview.role}</span>} {preview.chapter.title} · {preview.section}
                    {"\n"}
                    {preview.text}
                  </pre>
                )}
              </GraphDetails>
              {row.warnings.map((w) => (
                <p key={w} className="out-impact">
                  {w}
                </p>
              ))}
              {row.linked
                .filter((l) => l.link.stage === stage)
                .map(({ link, source }, i) => (
                  <div key={i}>
                    {source && showSource(source)}
                    {local && (
                      <button className="btn btn-small" onClick={() => remove(link)}>
                        Unlink
                      </button>
                    )}
                  </div>
                ))}
              {lead && (
                <p>
                  Latest alignment review · “{lead.quote}” {lead.source ? "" : "This quote no longer has a unique match. Run the review again."}
                </p>
              )}
              {local ? (
                <>
                  <div className="wkrow">
                    <input
                      type="search"
                      aria-label="Find evidence"
                      placeholder="Search all sections or type a chapter title"
                      value={filter}
                      onChange={(e) => search(e.target.value)}
                    />
                    <button
                      className="btn btn-small"
                      onClick={() => {
                        if (safe()) {
                          close();
                          void draft(row.outcome, stage);
                        }
                      }}
                    >
                      Draft {stage.toLowerCase()} with AI
                    </button>
                  </div>
                  <p>
                    {filter
                      ? "Matching sections"
                      : suggestions.length
                        ? "Suggested by shared terms. Read the section before confirming."
                        : "Search for evidence in any chapter, or draft material for this outcome."}
                  </p>
                  {candidates
                    .filter((e) => !row.linked.some((c) => c.source === e && c.link.stage === stage))
                    .map((e) => {
                      const why = suggestions.find((s) => s.source === e)?.shared;
                      const ambiguous =
                        evidence.some((x) => x !== e && x.chapter.id === e.chapter.id && x.section === e.section) ||
                        rows.some(
                          (r) =>
                            r !== row &&
                            r.outcome.text === row.outcome.text &&
                            r.outcome.lesson === row.outcome.lesson &&
                            r.outcome.chapter.id === id,
                        );
                      return (
                        <div className="out-choice" key={e.chapter.id + ":" + e.heading}>
                          {showSource(e)}
                          {lead?.source === e && <small>From Research</small>}
                          {why && <small>Shared terms · {why.join(", ")}</small>}
                          {ambiguous ? (
                            <p>Give repeated headings or outcomes distinct wording before linking.</p>
                          ) : (
                            <button className="btn btn-small" onClick={() => update([...desk.links, linkFor(row.outcome, e, stage)])}>
                              Confirm {stage.toLowerCase()}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </>
              ) : (
                <p>Open {row.outcome.chapter.title} to edit its links.</p>
              )}
            </article>
          )}
        </>
      )}
      {!!unmapped.length && (
        <details>
          <summary>Practice and assessments without confirmed outcomes · {unmapped.length}</summary>
          {unmapped.map(showSource)}
        </details>
      )}
    </div>
  );
}
