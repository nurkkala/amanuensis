import { useEffect, useMemo, useState } from "react";
import type { Node } from "@tiptap/pm/model";
import type { Desk } from "../../shared/workshop";
import { changes, course, type Course, type Step } from "../lib/course";
import { assessmentCoverage, pathways } from "../lib/deskPaths";
import { currentMarkdown, sync } from "../lib/saving";
import { deskFor } from "../lib/workspace";
import { ConceptMap, type Arc } from "./ConceptMap";
import DeskOverview from "./DeskOverview";
import { Spinner } from "./common";
import { trace } from "./openTrace";
import "../styles/atlas.css";

type Props = {
  id: string;
  heading: number;
  doc: Node;
  kind: "path" | "coverage" | "impact" | "overview";
  visit: (step: Step) => void;
};
const title = {
  overview: "Learning outcomes",
  path: "Learning pathway",
  coverage: "Assessment coverage",
  impact: "Change impact",
};

export default function DeskPaths(props: Props) {
  const { id, doc, kind } = props;
  const [data, set] = useState<Desk>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let live = true,
      revision = 0;
    function refresh() {
      const serial = ++revision;
      deskFor(id, true)
        .then((d) => {
          if (live && serial === revision) {
            set(d);
            fail(false);
          }
        })
        .catch(() => {
          if (live && serial === revision) fail(true);
        });
    }
    refresh();
    window.addEventListener("am-trace-update", refresh);
    return () => {
      live = false;
      window.removeEventListener("am-trace-update", refresh);
    };
  }, [id]);
  const model = useMemo(
    () =>
      data && doc && sync.id === id
        ? course([
            {
              id,
              markdown: currentMarkdown(),
              order: data.order,
              links: data.links,
            },
            ...data.members,
          ])
        : undefined,
    [id, data, doc],
  );
  const before = useMemo(
    () => (kind === "impact" && data?.checkpoint ? course(data.checkpoint.chapters) : undefined),
    [kind, data],
  );
  return (
    <section className="desk-graph">
      <h2>{title[kind]}</h2>
      {failed ? (
        <p role="alert">Unable to load this project. Reopen this view to try again.</p>
      ) : !model ? (
        <Spinner />
      ) : kind === "overview" ? (
        <DeskOverview {...props} model={model} />
      ) : (
        <Explore {...props} model={model} before={before} />
      )}
    </section>
  );
}

function Explore({ model, before, kind, id, heading, visit }: Props & { model: Course; before?: Course }) {
  const [chosen, choose] = useState("");
  const [focus, inspect] = useState("");
  const impact = kind === "impact";
  const coverage = useMemo(() => (kind === "coverage" ? assessmentCoverage(model) : undefined), [kind, model]);
  const edits = useMemo(() => (before ? changes(before, model) : []), [model, before]);
  const list = useMemo(
    () => (coverage ? coverage.tests : impact ? edits.map((e) => e.after ?? e.before!) : model.steps),
    [coverage, impact, edits, model],
  );
  const here = list.find((s) => s.chapter.id === id && s.heading === heading);
  const root =
    list.find((s) => s.key === chosen) ??
    here ??
    list.find((s) => s.chapter.id === id && (coverage || impact || s.requires.length)) ??
    list[0];
  const graph = useMemo(
    () => (root && !coverage ? pathways(model, root, before) : undefined),
    [model, before, root, coverage],
  );
  const center = graph?.steps.find((s) => s.key === focus) ?? root;
  const [detail, read] = useState<{ step: Step; outcome?: string }>();
  function preview(step: Step, outcome?: string) {
    choose(root.key);
    read({ step, outcome });
    if (step.chapter.id === id && step.heading >= 0 && model.steps.includes(step)) visit(step);
  }
  const targets = coverage && root ? coverage.forTest(root) : [];
  const arcs: Arc[] = coverage
    ? targets.map((r) => ({
        title: r.text,
        label: "Assesses",
        detail: r.step.lesson,
        incoming: false,
        open: () => preview(r.step, r.text),
      }))
    : (graph?.routes.flatMap((r) => {
        if (r.from !== center && r.to !== center) return [];
        const other = r.from === center ? r.to : r.from;
        return [
          {
            title: other.title,
            label: r.label.split(" · ")[0],
            detail: r.label,
            inferred: r.inferred,
            incoming: r.to === center,
            open: () => {
              inspect(other.key);
              preview(other);
            },
          },
        ];
      }) ?? []);
  function select(key: string) {
    choose(key);
    inspect("");
    read(undefined);
  }
  const entries = graph?.steps.filter((s) => s !== root && graph.current.has(s.key)) ?? [];
  return (
    <>
      {root && (
        <>
          <div className="atlas-bar">
            <select
              aria-label={coverage ? "Assessment" : impact ? "Changed section" : "Destination"}
              value={root.key}
              onChange={(e) => select(e.target.value)}
            >
              {list.map((s) => (
                <option value={s.key} key={s.key}>
                  {s.chapter.title} · {s.section}
                </option>
              ))}
            </select>
          </div>
          {impact && (
            <small>
              {edits[list.indexOf(root)].reasons.join(" · ")} · {entries.length} potentially affected
            </small>
          )}
          {coverage && <small>{targets.length} learning outcomes with confirmed assessment links</small>}
          {arcs.length ? (
            <ConceptMap key={center.key} term={center.title} arcs={arcs} compact />
          ) : (
            <p>
              {coverage
                ? "No confirmed assessment links here."
                : impact
                  ? "No dependent passages found."
                  : "No prerequisite connections found here."}
            </p>
          )}
          {!!graph && (
            <>
              <small>
                {impact
                  ? "Arrows lead to passages that may need review. Each appears once in the list."
                  : "Arrows lead from definitions to passages that use them. Dashed lines indicate mentions."}
              </small>
              {center !== root && (
                <button className="passage-link" onClick={() => select(root.key)}>
                  Return to {root.title}
                </button>
              )}
              {!!graph.missing.length && <p>No definition found for {graph.missing.join(", ")}.</p>}
            </>
          )}
        </>
      )}
      {detail && (
        <div className="atlas-snippet">
          <b>
            {detail.step.chapter.title} · {detail.step.section}
          </b>
          {!model.steps.includes(detail.step) && <small> · Earlier version</small>}
          <p>{detail.outcome ?? detail.step.text}</p>
        </div>
      )}
      {coverage ? (
        <>
          {root?.chapter.id===id&&<button className="btn btn-small" onClick={()=>trace("Assessment quality",root.heading)}>Check assessment quality</button>}
          {!root && <p>No assessments found. Mark a heading as Form or Sum to get started.</p>}
          {targets.map((r) => (
            <button className="passage-link" key={r.step.key + r.text} onClick={() => preview(r.step, r.text)}>
              {r.text}
            </button>
          ))}
          <details>
            <summary>
              Without confirmed assessment · {coverage.missing.length} of {coverage.rows.length}
            </summary>
            {coverage.missing.map((r) => (
              <button className="passage-link" key={r.step.key + r.text} onClick={() => preview(r.step, r.text)}>
                <b>{r.step.title}</b>
                {r.text}
              </button>
            ))}
          </details>
          <button className="btn btn-small" onClick={() => trace("Outcomes", heading)}>
            Review links
          </button>
        </>
      ) : (
        <>
          {!root && (
            <p>
              {impact
                ? before
                  ? "No changes since the checkpoint."
                  : "Save a checkpoint to track changes."
                : "Add headings to explore prerequisites."}
            </p>
          )}
          {graph?.steps.map((s) => (
            <button
              key={s.key}
              className="passage-link"
              aria-current={s === center}
              onClick={() => {
                inspect(s.key);
                preview(s);
              }}
            >
              <b>
                {s.chapter.title} · {s.title}
              </b>
              {s === root
                ? impact
                  ? "Changed passage"
                  : "Destination"
                : graph.routes
                    .filter((r) => (impact ? r.to === s : r.from === s))
                    .map((r) => (impact ? r.from.title + " → " + r.label : r.label + " → " + r.to.title))
                    .join(" · ")}
              {!graph.current.has(s.key) && " (removed)"}
            </button>
          ))}
          {impact && (
            <button className="btn btn-small" onClick={() => trace("Changes")}>
              Manage checkpoint
            </button>
          )}
        </>
      )}
    </>
  );
}
