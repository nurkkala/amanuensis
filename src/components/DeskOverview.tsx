import { NavigationArrows, useMapTrail } from "./NavigationArrows";
import { useState } from "react";
import { levelName, outcomesLevel } from "../../shared/curriculum";
import { stages, type Stage } from "../../shared/workshop";
import { subtree } from "../lib/atlas";
import type { Course, Step } from "../lib/course";
import { ConceptMap, type Arc } from "./ConceptMap";
import { openDialog } from "./common";
import { trace } from "./openTrace";

const short = { Teaching: "Teaching", Practice: "Practice", Formative: "Form", Summative: "Sum" };
const action = { Teaching: "Teaches", Practice: "Practices", Formative: "Assessed by", Summative: "Assessed by" };
type Props = { model: Course; id: string; heading: number; visit: (step: Step) => void };

export default function DeskOverview({ model, id, heading, visit }: Props) {
  const [choice, choose] = useState("");
  const [selected, select] = useState("");
  const [open, expand] = useState<Stage | "all">();
  const [excerpt, read] = useState<Step>();
  const level = outcomesLevel();
  const lessons = model.steps.filter((s) => s.chapter.id === id && s.kind === level);
  const current = lessons.findLast((s) => s.heading <= heading);
  const lesson =
    lessons.find((s) => s.key === choice) ??
    (current && subtree(model.steps, current).some((s) => s.heading === heading) ? current : lessons[0]);
  const navigation = useMapTrail(
    JSON.stringify([choice, selected, open, excerpt?.key]),
    {label: lesson?.title || "Learning outcomes", choice: lesson?.key ?? choice, selected, open, excerpt},
    place => {
      choose(place.choice);
      select(place.selected);
      expand(place.open);
      read(place.excerpt);
    },
  );
  if (!lesson) return <p>Mark a heading as {levelName(level)} to see its learning outcomes here.</p>;
  const outcomes = subtree(model.steps, lesson).flatMap((s) =>
    s.outcomes.map((text, i) => ({ text, heading: s.heading, key: s.key + "-" + i })),
  );
  const active = outcomes.find((o) => o.key === selected) ?? outcomes[0];
  const linked = active
    ? model.checkedLinks.filter(
        (c) => c.outcome?.chapter.id === id && c.outcome.heading === active.heading && c.outcome.text === active.text,
      )
    : [];
  const stale = linked.filter((c) => c.changes.length);
  const groups = stages.map((stage) => ({
    stage,
    items: linked.flatMap((c) => {
      if (c.changes.length || !c.source || c.link.stage !== stage) return [];
      const source = model.steps.find((s) => s.heading === c.source?.heading && s.chapter.id === c.source.chapter.id);
      return source ? [source] : [];
    }),
  }));
  const gaps = groups.filter((g) => !g.items.length);
  const confirmed = groups.filter((g) => g.items.length);
  function show(step: Step) {
    choose(lesson.key);
    if (step.chapter.id === id && step.heading >= 0) {
      read(undefined);
      visit(step);
    } else read(step);
  }
  function arc(stage: Stage, title: string, detail: string, go: () => void): Arc {
    return { incoming: stage === "Teaching" || stage === "Practice", label: action[stage], title, detail, open: go };
  }
  const summary = confirmed.map(({ stage, items }) =>
    arc(stage, short[stage] + " · " + items.length, items.map((s) => s.title).join("\n"), () => {
      choose(lesson.key);
      if (items.length === 1) show(items[0]);
      expand(open === stage ? undefined : stage);
    }),
  );
  const name = "Outcome " + (outcomes.indexOf(active) + 1);
  function full() {
    void openDialog({
      title: "Learning outcome",
      wide: true,
      body: (close) => {
        const arcs = confirmed.flatMap(({ stage, items }) =>
          items.map((step) =>
            arc(stage, short[stage] + " · " + step.title, step.chapter.title + " · " + step.section, () => {
              close(null);
              show(step);
            }),
          ),
        );
        return (
          <div className="modal-body">
            <p>{active.text}</p>
            <ConceptMap term={name} arcs={arcs} compact={false} pageSize={6} />
            <small>Select a passage to read it. Only confirmed links are shown.</small>
          </div>
        );
      },
    });
  }
  function reset() {
    read(undefined);
    expand(undefined);
  }
  return (
    <>
      <div className="atlas-bar">
        <NavigationArrows name="Learning outcomes" state={navigation} />
        <select
          aria-label={levelName(level) + " for learning outcomes"}
          value={lesson.key}
          onChange={(e) => {
            choose(e.target.value);
            select("");
            reset();
          }}
        >
          {lessons.map((s) => (
            <option key={s.key} value={s.key}>
              {lessons.some((other) => other !== s && other.title === s.title) ? s.section : s.title}
            </option>
          ))}
        </select>
      </div>
      {!active ? (
        <p>No learning outcomes yet. Add a list under “Learning outcomes” in this {levelName(level).toLowerCase()}.</p>
      ) : (
        <>
          {outcomes.map((o, i) => (
            <button
              className="desk-outcome"
              aria-pressed={active === o}
              key={o.key}
              onClick={() => {
                select(o.key);
                choose(lesson.key);
                reset();
              }}
            >
              {outcomes.length > 1 && i + 1 + ". "}
              {o.text}
            </button>
          ))}
          {gaps.length > 0 && <p>Missing confirmed links for {gaps.map((g) => short[g.stage]).join(", ")}.</p>}
          {!!stale.length && <small>{stale.length} awaiting review after edits.</small>}
          {!!confirmed.length && (
            <>
              <ConceptMap key={active.key} term={name} arcs={summary} compact pageSize={4} />
              <div className="atlas-bar">
                <button className="btn btn-small" onClick={full}>
                  Expand graph ↗
                </button>
                <button
                  className="btn btn-small"
                  aria-expanded={!!open}
                  onClick={() => expand(open ? undefined : "all")}
                >
                  {open ? "Hide passages" : "List passages"}
                </button>
              </div>
              {open &&
                confirmed
                  .filter((g) => open === "all" || open === g.stage)
                  .map(({ stage, items }) => (
                    <div key={stage}>
                      <small>{short[stage]}</small>
                      {items.map((s) => (
                        <button className="passage-link" key={s.key} onClick={() => show(s)}>
                          {s.title}
                        </button>
                      ))}
                    </div>
                  ))}
              {excerpt && (
                <div className="atlas-snippet">
                  <b>
                    {excerpt.chapter.title} · {excerpt.section}
                  </b>
                  <p>{excerpt.text}</p>
                </div>
              )}
            </>
          )}
        </>
      )}
      <button
        className="desk-back"
        onClick={() => trace("Outcomes", active?.heading ?? lesson.heading, undefined, active?.text)}
      >
        Review links and gaps →
      </button>
    </>
  );
}
