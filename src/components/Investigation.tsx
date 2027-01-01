import { Cited, StepPill } from "./Cited";
import { usePassageRanges } from "./usePassageRanges";
import { Recheck } from "./Recheck";
import type { FollowUp } from "../lib/recheck";
import { useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useDesk } from "./useDesk";
import { app, toast, backendLabel, type Proposal } from "../lib/app";
import { course, type Step } from "../lib/course";
import { analyze, type Inquiry, type Report } from "../lib/investigations";
import { sections } from "../lib/outline";
import type { Range } from "../lib/workspace";
import { currentMarkdown, sync } from "../lib/saving";
import { propose } from "../lib/amanuensis";
import { needsConfirmation, access, reviewAccess } from "../lib/privacy";
import { trace } from "./openTrace";
import { ConceptMap } from "./ConceptMap";
import { Spinner, openDialog } from "./common";
import { visitStep } from "./visitStep";
import { AskReader } from "./Interpretation";
import { activityOf } from "../../shared/curriculum";
import "../styles/atlas.css";

export type InvestigationTarget = {
  mode: Inquiry;
  origin?: "shortcut" | "question";
  question: string;
  heading: number;
  scope: string;
  blocks: Range[];
};
type Props = {
  follow?: FollowUp;
  id: string;
  editor: Editor;
  target: InvestigationTarget;
  applied: (ask: string, label: string) => Proposal["onApplied"];
};

export default function Investigation(props: Props) {
  const { id, editor, target } = props;
  const desk = useDesk(id);
  const [project, include] = useState(false);
  const [picked, pick] = useState("");
  const blocks = usePassageRanges(editor, target.blocks);
  const doc = editor.state.doc;
  const [snapshot, update] = useState(() => ({ doc, markdown: currentMarkdown(), blocks }));
  useEffect(() => {
    if (snapshot.doc === doc) return;
    const timer = setTimeout(() => {
      if (sync.id === id && editor.state.doc === doc) update({ doc, markdown: currentMarkdown(), blocks });
    }, 220);
    return () => clearTimeout(timer);
  }, [snapshot, doc, id, editor, blocks]);
  const model = useMemo(
    () =>
      sync.id === id
        ? course([
            { id, markdown: snapshot.markdown, links: desk?.links ?? [], order: desk?.order ?? 0 },
            ...(project && desk ? desk.members : []),
          ])
        : undefined,
    [desk, snapshot, id, project],
  );
  const local = model?.steps.filter((s) => s.chapter.id === id) ?? [];
  const [anchor] = useState(() => local.find((s) => s.heading === target.heading)?.key);
  const tasks = local.filter((s) => ["Lab", "Exercise"].includes(activityOf(s.classes, s.title) ?? ""));
  const readiness = target.mode === "readiness";
  const current = local.find((s) => s.key === (picked || anchor));
  const root = readiness ? tasks.find((t) => t === current) : target.scope === "Document" ? local[0] : current;
  const passage = target.mode === "writing" && ["Selection", "Paragraph"].includes(target.scope);
  const whole = target.scope === "Document" && !readiness;
  const pending = snapshot.doc !== doc;
  const report = useMemo(() => {
    if (!model || !root || desk === undefined) return;
    const { doc, blocks } = snapshot;
    if (passage && blocks.some((r) => r.from >= r.to || r.to > doc.content.size)) return;
    return analyze(model, root, target.mode, {
      text: passage ? blocks.map((r) => doc.textBetween(r.from, r.to, " ")).join("\n") : undefined,
      scope: whole ? model.steps.filter((s) => project || s.chapter.id === id) : undefined,
      before: target.mode === "dependencies" && desk?.checkpoint ? course(desk.checkpoint.chapters) : undefined,
    });
  }, [snapshot, desk, id, model, passage, project, root, target.mode, whole]);
  return (
    <section className="investigation desk-graph">
      <small>Local check · {project && desk ? "Project" : "This manuscript"}</small>
      <h2>{target.question}</h2>
      {desk === null && <p role="alert">Project and saved links unavailable. Only the open text was checked.</p>}
      {readiness && (
        <select
          aria-label="Task to check"
          className="input"
          value={root?.key ?? ""}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Choose a lab or exercise</option>
          {tasks.map((t) => (
            <option key={t.key} value={t.key}>
              {t.title}
            </option>
          ))}
        </select>
      )}
      {!!desk?.members.length && !passage && (
        <label>
          <input type="checkbox" checked={project} onChange={(e) => include(e.target.checked)} /> Include project
          chapters
        </label>
      )}
      {desk === undefined ? (
        <Spinner />
      ) : root && report ? (
        <div inert={pending} aria-busy={pending}>
          <Findings
            key={JSON.stringify([root.key, project])}
            {...props}
            blocks={blocks}
            root={root}
            report={report}
          />
        </div>
      ) : (
        <p>
          {readiness
            ? tasks.length
              ? "Choose the task whose preparation you want to check."
              : "Mark a heading as a lab or exercise to check its prerequisites."
            : "This passage is unavailable. Select the text again."}
        </p>
      )}
    </section>
  );
}

function Findings({
  id,
  editor,
  target,
  root,
  blocks,
  report,
  follow,
  applied,
}: Props & { root: Step; blocks: Range[]; report: Report }) {
  const [expanded, toggle] = useState(false);
  const { mode, question, scope } = target;
  const { gaps, findings, facts, practice } = report;
  const doc = editor.state.doc;
  const focus =
    mode === "readiness" ? root.title : scope === "Document" ? root.chapter.title : scope + " · " + root.title;
  const check = {
    capability: mode,
    origin: target.origin,
    heading: scope === "Document" ? undefined : root.heading,
    question,
    focus,
    facts,
    terms: report.terms,
    next: report.next,
    answer: report.answer,
  };
  function map(close?: () => void) {
    return (
      <ConceptMap
        compact={!close}
        term={focus}
        arcs={findings.map((f) => ({
          incoming: !f.outgoing,
          title: f.step.title,
          label: f.label,
          detail: f.detail,
          inferred: f.inferred,
          open: () => void visitStep(f.step, close),
        }))}
      />
    );
  }
  function preview() {
    if (sync.id !== id || editor.state.doc !== doc || app.get().proposal)
      return toast("Check the current passage again.");
    if (needsConfirmation(app.get().settings, "writer", undefined, access.get().trust)) return reviewAccess();
    const h = sections(doc)[root.heading];
    if (practice && !h) return;
    const label = practice ? "Practice before " + root.title : "Clarify " + focus;
    const ask = practice
      ? "Draft one brief, original warm-up exercise on " +
        practice +
        " before this task. Use a different example. Do not give away the task answer. Begin with a Markdown heading at level " +
        root.depth +
        " ending in {.exercise}, then a separate line Requires: " +
        practice +
        ". Return only the exercise."
      : "Revise this passage for clarity. Split long sentences when useful. Preserve meaning, voice, headings and attributes.";
    const ranges =
      practice || (!["Paragraph", "Selection"].includes(scope) && h) ? [{ from: h.pos, to: h.end }] : blocks;
    if (!ranges.length || ranges.some((r) => r.from >= r.to || r.to > doc.content.size))
      return toast("Select the passage again.");
    if (ranges.reduce((total, r) => total + r.to - r.from, 0) > 120000)
      return toast("Choose a shorter passage to preview.");
    if (!practice && ranges.length > 1) return toast("Choose one continuous passage to revise.");
    const inline = !practice && scope === "Selection" && doc.resolve(ranges[0].from).parent.inlineContent;
    void propose(ask, label, {
      ...(inline ? { range: ranges[0] } : { blocks: ranges }),
      replace: !practice,
      insertAt: practice ? h.pos : undefined,
      onApplied: applied(ask, label),
    });
  }
  return (
    <>
      {mode !== "readiness" && (
        <strong>
          <Cited text={focus} />
        </strong>
      )}
      <p>
        <Cited text={report.answer} />
      </p>
      <Recheck
        check={check}
        version={report}
        follow={follow}
        next={report.next}
        links={mode === "dependencies"}
        gaps={mode === "dependencies" ? findings.map((f) => f.step.section + " · " + f.detail) : gaps}
        why={
          mode === "writing"
            ? findings.length
              ? "I flagged sentences of 30 words or more. The longest has " +
                findings[0].label +
                ". " +
                findings[0].detail
              : "I checked sentence length using a threshold of 30 words. A short sentence can still be unclear."
            : mode === "readiness"
              ? facts
                  .filter((f) =>
                    ["findEarlierPractice", "checkOutcomeCoverage", "checkConceptLoad"].includes(f.tool),
                  )
                  .map((f) => f.result)
                  .join("\n")
              : mode === "dependencies"
                ? facts.find((f) => f.tool === "findAffectedPassages")?.result
                : undefined
        }
        items={
          mode === "dependencies"
            ? findings.map((f) => [f.step.chapter.title, f.step.section, f.label, f.detail].join(" · "))
            : gaps
        }
      />
      {!!gaps.length && (
        <details>
          <summary>What to check ({gaps.length})</summary>
          <ul>
            {gaps.map((g, i) => (
              <li key={i}>
                <Cited text={g} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {follow?.topic !== "next" && (
        <p>
          <Cited text={report.next} />
        </p>
      )}
      {report.inspect && (
        <button className="passage-link" onClick={() => trace(report.inspect!, root.heading)}>
          {report.inspect === "Outcomes" ? "Inspect outcome links" : "Inspect concept load"}
        </button>
      )}
      {(practice || (mode === "writing" && scope !== "Document" && blocks.length === 1)) && (
        <div>
          <small>
            Preview with {backendLabel("writer")} · passage, nearby text, document description and outline
          </small>
          <button
            className="btn btn-small"
            title={backendLabel("writer") + " · includes passage and nearby context"}
            onClick={preview}
          >
            {practice ? "Preview an exercise before this task" : "Preview a clearer version"}
          </button>
        </div>
      )}
      {mode === "readiness" && (
        <details>
          <summary>How did you check?</summary>
          <p>
            I looked for a Requires line in the task, terms in its wording and earlier teaching in this lesson. A
            mention in an earlier exercise is a possible practice match. It cannot show what a student has
            mastered. Four or more relevant terms still awaiting practice suggest splitting the task. I check for a
            confirmed practice link from the task to an outcome and teaching of that outcome before the task.
            Missing links can mean the record is incomplete.
          </p>
          {facts
            .filter((f) => f.tool === "findPrerequisites" || f.tool === "checkConceptLoad")
            .map((f) => (
              <p key={f.tool} style={{ whiteSpace: "pre-wrap" }}>
                {f.result}
              </p>
            ))}
          {report.inspect !== "Concept load" && (
            <button className="desk-back" onClick={() => trace("Concept load", root.heading)}>
              Inspect concept load
            </button>
          )}
        </details>
      )}
      {mode === "alignment" && (
        <button className="passage-link" onClick={() => trace("Outcomes", root.heading)}>
          Inspect outcome links
        </button>
      )}
      {mode === "dependencies" && (
        <button className="passage-link" onClick={() => trace("Changes", root.heading)}>
          Compare with checkpoint
        </button>
      )}
      {!!findings.length && (
        <>
          {mode !== "writing" && (
            <details open={expanded} onToggle={(e) => toggle(e.currentTarget.open)}>
              <summary>Show connections ({findings.length})</summary>
              {expanded && (
                <>
                  {map()}
                  <small>Dashed arrows show inferred connections.</small>
                  <button
                    className="desk-back"
                    onClick={() =>
                      void openDialog({
                        title: focus,
                        wide: true,
                        body: (close) => <div className="modal-body">{map(() => close(null))}</div>,
                      })
                    }
                  >
                    Expand graph ↗
                  </button>
                </>
              )}
            </details>
          )}
          <details>
            <summary>Supporting passages</summary>
            {findings.map((f, i) => (
              <button className="passage-link" key={i} onClick={() => void visitStep(f.step)}>
                <b>
                  <StepPill step={f.step} />
                  {f.step.title} · {f.label}
                  {f.inferred ? " · Inferred" : ""}
                </b>
                {f.detail}
              </button>
            ))}
          </details>
        </>
      )}
      {mode === "readiness" && (
        <button className="desk-back" onClick={() => trace("Try a lab", root.heading)}>
          Try as a beginner
        </button>
      )}
      <AskReader check={check} />
    </>
  );
}
