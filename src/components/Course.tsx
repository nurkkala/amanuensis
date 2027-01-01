import { leavingPassage } from "../lib/navigation";
import {Consequences} from "./Consequences";
import { FocusGraph, GraphDetails } from "./FocusGraph";
import { useEffect, useMemo, useState } from "react";
import type { WorkshopProps } from "./Workshop";
import { course, simulate, changes, type Step } from "../lib/course";
import { app, editorRef, toast, documentSignal } from "../lib/app";
import { currentMarkdown, sync, saveNow } from "../lib/saving";
import { sections } from "../lib/outline";
import { call } from "../lib/api";
import { uid } from "../lib/store";
import type { DocReview } from "../../shared/schemas";
import type { Desk } from "../../shared/workshop";
import { DiffView } from "./DiffView";

const name = (p: Step) => p.chapter.title + " · " + (p.role ? p.role + " · " : "") + p.section;
const material = (p?: Step) => (p ? [...p.outcomes, p.text].filter(Boolean).join("\n\n") : "");
function Passage({ step, id, close, text }: Pick<WorkshopProps, "id" | "close" | "text"> & { step: Step }) {
  function jump() {
    const editor = editorRef.current;
    if (!editor || id !== sync.id || text !== currentMarkdown()) return toast("Reopen Trace to refresh the manuscript.");
    const h = sections(editor.state.doc)[step.heading];
    leavingPassage();
    close();
    editor
      .chain()
      .focus()
      .setTextSelection((h?.pos ?? 0) + 1)
      .scrollIntoView()
      .run();
  }
  return (
    <details className="out-source">
      <summary>{step.role && <span className="kind-chip" data-section-tone={step.tone}>{step.role}</span>} {step.chapter.title} · {step.section}</summary>
      <pre>{material(step) || "Outline heading only"}</pre>
      {step.chapter.id === id && (
        <button className="btn btn-small" onClick={jump}>
          Go to section
        </button>
      )}
    </details>
  );
}

export function Learner(props: WorkshopProps) {
  const { id, desk, text, run } = props;
  const model = useMemo(() => course([{ id, order: desk.order, markdown: text, links: desk.links }, ...desk.members]), [id, desk, text]);
  const [at, pick] = useState(() =>
    Math.max(
      0,
      model.steps.findIndex((p) => p.chapter.id === id && (props.heading===undefined || p.heading===props.heading)),
    ),
  );
  const [prior, assume] = useState("");
  const [profile, setProfile] = useState("First-time reader");
  const [report, setReport] = useState<DocReview>();
  const step = model.steps[at];
  const journey = useMemo(() => simulate(model, at, prior), [model, at, prior]);
  if (!step) return <p>Add a section to begin the walkthrough.</p>;
  function move(next: number) {
    pick(next);
    setReport(undefined);
  }
  async function ask() {
    const signal = documentSignal();
    const markdown = journey.path.map((p) => "## " + name(p) + "\n" + material(p)).join("\n\n");
    const context = {
      mode: "curriculum",
      title: step.chapter.title,
      audience: profile + ". Prior knowledge: " + (prior || "none specified"),
      purpose:
        "Read in order. At the last section, ask specific questions about missing prerequisites and misconceptions you could have carried forward. Cite the earlier passage that led to each question. Avoid assuming mastery.",
    };
    const result = await call<DocReview>("POST", "/api/docreview", { context, reviewer: "Novice", markdown }, signal);
    signal.throwIfAborted();
    setReport(result);
    app.set((s) => ({
      research: [
        { id: uid(), title: "Learner · " + step.title, passage: "", kind: "docreview", status: "done", anchor: null, review: result },
        ...s.research,
      ],
    }));
  }
  const gaps = journey.challenges.filter((g) => !g.later);
  return (
    <div className="course-view">
      <h3>Walk through the course as a learner</h3>
      <p>Choose a stopping point. The walkthrough counts exposure and linked activities through that section. It cannot establish mastery.</p>
      <div className="wkrow">
        <label>
          Reader{" "}
          <select
            value={profile}
            onChange={(e) => {
              setProfile(e.target.value);
              setReport(undefined);
            }}
          >
            {["First-time reader", "Returning student", "Experienced practitioner"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <input
          type="text"
          aria-label="Prior concepts"
          placeholder="Already knows, separated by commas"
          value={prior}
          onChange={(e) => {
            assume(e.target.value);
            setReport(undefined);
          }}
        />
      </div>
      <div className="wkrow">
        <button className="btn" disabled={!at} onClick={() => move(at - 1)}>
          Previous
        </button>
        <select aria-label="Stop after section" value={at} onChange={(e) => move(Number(e.target.value))}>
          {model.steps.map((p, i) => (
            <option key={p.key} value={i}>
              {i + 1}. {name(p)}
            </option>
          ))}
        </select>
        <button className="btn" disabled={at === model.steps.length - 1} onClick={() => move(at + 1)}>
          Next
        </button>
      </div>
      <input
        type="range"
        aria-label="Reading progress"
        min={0}
        max={model.steps.length - 1}
        value={at}
        onChange={(e) => move(Number(e.target.value))}
      />
      <div className="course-metrics">
        <strong>
          {at + 1} / {model.steps.length} sections
        </strong>
        <strong>{journey.seen.size} concepts introduced</strong>
        <strong>
          {gaps.length} open question{gaps.length === 1 ? "" : "s"}
        </strong>
      </div>
      <Passage {...props} step={step} />
      <FocusGraph
        key={step.key}
        label="Prerequisite map"
        root={step.title}
        links={[...new Set([...step.requires, ...step.mentions])].map((term) => {
          const definition = model.definitions.get(term)?.[0];
          const pos = definition ? model.steps.indexOf(definition) : -1;
          const known = journey.known.has(term);
          return {
            relation: known
              ? "Prior knowledge"
              : pos < 0
                ? "Missing"
                : pos > at
                  ? "Defined later"
                  : step.requires.includes(term)
                    ? "Requires"
                    : "Mentions",
            title: term + (definition && !known ? " · " + definition.title : ""),
            warning: !known && (pos < 0 || pos > at),
            open: definition && !known ? () => move(pos) : undefined,
          };
        })}
      />
      {journey.challenges.length > 0 && <h4>Where a learner may get stuck</h4>}
      {journey.challenges.map((g) => (
        <article key={g.term}>
          <strong>What does “{g.term}” mean here?</strong> {g.explicit ? "Required" : "Mentioned"} in {g.step.title}.{" "}
          {g.later
            ? "Explained later in the material already read."
            : g.definition
              ? "Introduced ahead in " + g.definition.title + ". Consider a refresher."
              : "No definition found. Check entry requirements."}
          <button className="btn btn-small" onClick={() => move(model.steps.indexOf(g.step))}>
            Trace first use
          </button>
        </article>
      ))}
      {journey.misconceptions.map(({ step, text }, i) => (
        <article key={i}>
          <b>Misconception to check · {step.title}</b>
          <p>{text}</p>What example would disprove this?
        </article>
      ))}
      <details>
        <summary>Concepts introduced so far · {journey.seen.size}</summary>
        {Array.from(journey.seen, ([term, p]) => (
          <p key={term}>
            <b>{term}</b> — {p.defines.get(term)}{" "}
            <button className="btn btn-small" onClick={() => move(model.steps.indexOf(p))}>
              {p.title}
            </button>
          </p>
        ))}
      </details>
      <h4>Learning outcomes reached in the text</h4>
      {!journey.progress.length && <p>No stated learning outcomes yet.</p>}
      {journey.progress.map(({ outcome, stages }, i) => (
        <p key={i}>
          {outcome}
          <br />
          <strong>{stages.join(" · ") || "No confirmed activity yet"}</strong>
        </p>
      ))}
      <article>
        <button className="btn" onClick={() => run(ask)}>
          Ask AI as this reader
        </button>
        <p>Sends the selected reader profile and project text through this point to the writer backend. Saves the response in Research.</p>
        {report && (
          <>
            <p>{report.overall}</p>
            {report.issues.map((issue, i) => (
              <p key={i}>
                <strong>{issue.issue}</strong> {issue.suggestion}
              </p>
            ))}
          </>
        )}
      </article>
    </div>
  );
}

export function Changes(props: WorkshopProps) {
  const { id } = props;
  const [state, set] = useState<Desk>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [preview, show] = useState<string>();
  const [confirm, ask] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = documentSignal(controller.signal);
    async function load() {
      if (sync.id !== id || !(await saveNow())) throw Error("Save the document or resolve the conflict to compare.");
      const result = await call<Desk>("POST", "/api/workshop/" + id, { op: "inspect" }, signal);
      if (!signal.aborted) set(result);
    }
    void load().catch((e) => {
      if (!signal.aborted) fail(String(e));
    });
    return () => controller.abort();
  }, [id]);
  const result = useMemo(() => {
    if (!state) return;
    const model = course([{ id, order: state.order, markdown: state.savedText!, links: state.links }, ...state.members]);
    return { model, edits: state.checkpoint ? changes(course(state.checkpoint.chapters), model) : [] };
  }, [state, id]);
  if (!state || !result) return <p>{error || "Comparing saved chapters…"}</p>;
  const { model, edits } = result;
  const { courseVersion: version, checkpointRev: base, checkpoint } = state;
  async function save() {
    wait(true);
    fail("");
    try {
      if (id !== sync.id || currentMarkdown() !== props.text) throw Error("The editor changed. Reopen Trace.");
      set(await call<Desk>("POST", "/api/workshop/" + id, { op: "checkpoint", version, base }, documentSignal()));
      ask(false);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="course-view">
      <h3>Course changes · {state.project || "Current manuscript"}</h3>
      <p>
        Compare saved chapters with a checkpoint kept alongside this manuscript. A connection suggests what to review. It does not mean the
        linked material is wrong.
      </p>
      <div className="course-metrics">
        <strong>{state.members.length + 1} chapters</strong>
        <strong>{model.steps.length} sections</strong>
        {checkpoint && (
          <strong>
            {edits.length} direct change{edits.length === 1 ? "" : "s"}
          </strong>
        )}
      </div>
      {checkpoint && <p>Checkpoint saved {new Date(checkpoint.at).toLocaleString()}</p>}
      {error && <p role="alert">{error}</p>}
      {!confirm ? (
        <button disabled={busy} className="btn" onClick={() => (checkpoint ? ask(true) : void save())}>
          {checkpoint ? "Update checkpoint" : "Save checkpoint"}
        </button>
      ) : (
        <div className="wkrow">
          Replace the previous comparison with this version?
          <button className="btn" disabled={busy} onClick={() => void save()}>
            Replace checkpoint
          </button>
          <button className="btn" onClick={() => ask(false)}>
            Cancel
          </button>
        </div>
      )}
      <Consequences s={props} before={checkpoint?.chapters??[]} now={[{id,order:state.order,markdown:state.savedText!,links:state.links},...state.members]}/>
      {checkpoint && !edits.length && <p>No tracked changes since the checkpoint.</p>}
      {edits.map(({ before, after, reasons, impacts }) => (
        <article key={(after ?? before)!.key}>
          <strong>{name((after ?? before)!)}</strong>
          <p>{reasons.join(" · ")}</p>
          <details>
            <summary>Compare versions</summary>
            <DiffView before={material(before)} after={material(after)} empty="No wording change. Review the structure or links." />
          </details>
          {after && <Passage {...props} step={after} />}
          {!!impacts.length && (
            <details open>
              <summary>Review related sections · {impacts.length}</summary>
              <GraphDetails label="Show impact graph">
                <FocusGraph
                  label="Change impact"
                  root={(after ?? before)!.title}
                  links={impacts.map((hit) => ({
                    title: hit.step.title,
                    detail: hit.reason + " · via " + hit.via.title,
                    relation:
                      hit.via.key !== (after ?? before)!.key
                        ? "Indirect"
                        : /^(Mentions|Requires) /.test(hit.reason)
                          ? hit.reason.split(" ")[0]
                          : "Outcome link",
                    open: () => show(hit.step.key),
                  }))}
                />
                {impacts
                  .filter((hit) => hit.step.key === preview)
                  .map((hit) => (
                    <div key={hit.step.key}>
                      <strong>
                        {hit.reason} · via {hit.via.title}
                      </strong>
                      <pre>{material(hit.step)}</pre>
                    </div>
                  ))}
              </GraphDetails>
              {impacts.map((hit) => (
                <div key={hit.step.key} className="out-choice">
                  <small>
                    {hit.reason} · via {hit.via.title}
                  </small>
                  <Passage {...props} step={hit.step} />
                </div>
              ))}
            </details>
          )}
        </article>
      ))}
    </div>
  );
}
