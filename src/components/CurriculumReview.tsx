import { useMemo, useState } from "react";
import type { Studio } from "./Production";
import { course } from "../lib/course";
import { assessmentCoverage } from "../lib/deskPaths";
import { initialLoad, workload, assessmentFit, trialText } from "../lib/curriculumReview";

function useCourse({ id, text, desk }: Studio) {
  return useMemo(
    () => course([{ id, markdown: text, order: desk.order, links: desk.links }, ...desk.members]),
    [id, text, desk],
  );
}

export function Heatmap(s: Studio) {
  const model = useCourse(s);
  const rows = useMemo(() => workload(model), [model]);
  const [initial] = useState(() => initialLoad(rows, s.id, s.heading));
  const [at, choose] = useState(initial.index);
  const row = rows[at];
  if (!row) return <p>Add headings and define terms to see the reading sequence.</p>;
  const peak = Math.max(1, ...rows.map((r) => r.load));
  return (
    <>
      <p>
        Read left to right in course order. Darker tiles mark more terms awaiting practice, denser introductions or
        deeper prerequisites. These are estimates of demand, not measurements of learners.
      </p>
      {initial.within && at === initial.index && (
        <p>Selected the highest estimated load for a teaching passage in “{initial.within}”.</p>
      )}
      <div className="load-map" aria-label="Concept load by section">
        {rows.map((r, i) => {
          const label = i + 1 + " · " + r.step.section + " · " + r.load + " load · " + r.pending.length + " waiting";
          return (
            <button
              key={r.step.key}
              aria-pressed={at === i}
              aria-label={label}
              title={label}
              onClick={() => choose(i)}
              data-level={Math.ceil((4 * r.load) / peak)}
            >
              {r.load}
            </button>
          );
        })}
      </div>
      <article aria-live="polite">
        <small>
          {at + 1} of {rows.length} · {row.step.chapter.title}
        </small>
        <h4>{row.step.section}</h4>
        <p>
          Load {row.load} = {row.pending.length} waiting + {row.depth} prerequisite depth + {row.density} term density.
        </p>
        <p>First encountered · {row.fresh.join(", ") || "None"}</p>
        <p>Practiced here · {row.relieved.join(", ") || "None"}</p>
        <p>Still waiting · {row.pending.join(", ") || "None"}</p>
        {row.pending.length > 0 && row.step.chapter.id === s.id && (
          <button
            className="btn"
            onClick={() =>
              s.plan(
                "Add a short practice opportunity near " +
                  row.step.section +
                  " for " +
                  row.pending.slice(0, 3).join(", ") +
                  ". Keep the explanation brief.",
              )
            }
          >
            Plan practice here
          </button>
        )}
      </article>
      <details>
        <summary>How the estimate works</summary>Terms enter on first mention, definition or requirement. An exercise or
        lab using the term, or confirmed practice for the same learning outcome as its definition, clears it. Density
        counts unfamiliar terms per hundred words with a 25-word floor. Depth follows earlier definitions. Unmarked
        practice can be missed.
      </details>
    </>
  );
}

export function LabTrial(s: Studio) {
  const labs = s.book.parts.filter((p) => p.classes.includes("lab") || p.classes.includes("exercise"));
  const [which, select] = useState(() =>
    Math.max(
      0,
      labs.findIndex((p) => p.index === (s.heading ?? -1) + (s.book.parts[0]?.depth ? 0 : 1)),
    ),
  );
  const [profile, set] = useState("A careful beginner who takes each instruction literally.");
  const [report, show] = useState("");
  const target = labs[which];
  const packet = useMemo(() => {
    try {
      return target ? { text: trialText(s.book, target, s.desk.members, s.desk.order) } : {};
    } catch (e) {
      return { error: String(e) };
    }
  }, [s.book, target, s.desk]);
  if (!target) return <p>Mark a heading as a lab or exercise first.</p>;
  return (
    <>
      <label>
        Attempt through{" "}
        <select
          value={which}
          onChange={(e) => {
            select(+e.target.value);
            show("");
          }}
        >
          {labs.map((l, i) => (
            <option key={l.index} value={i}>
              {l.path}
            </option>
          ))}
        </select>
      </label>
      <p>
        Include earlier chapters and the student edition through this task. Later sections, marked solutions and
        manuscript context are withheld. Check for unmarked answers or sensitive content before sending.
      </p>
      <label>
        Learner profile
        <textarea
          rows={2}
          value={profile}
          onChange={(e) => {
            set(e.target.value);
            show("");
          }}
        />
      </label>
      {packet.error && <p role="alert">{packet.error}</p>}
      <details>
        <summary>Inspect student reading · {packet.text?.length ?? 0} characters</summary>
        <pre>{packet.text}</pre>
      </details>
      <button
        className="btn btn-primary"
        disabled={!packet.text}
        onClick={() =>
          s.run(async () => {
            show(
              await s.draft(
                "Profile: " +
                  profile +
                  "\nAttempt the final task “" +
                  target.title +
                  "” step by step using only the supplied reading. Do not supply outside knowledge. Quote each instruction and point to the prior passage that enables it. Try a plausible wrong interpretation. At the first blocker, quote the exact instruction, explain the missing information and state the smallest hint needed. If there is none, show your completed work.",
                packet.text!,
                "attempt",
              ),
            );
          })
        }
      >
        Try lab
      </button>
      {report && (
        <article>
          <h4>Simulated attempt</h4>
          <pre>{report}</pre>
          <button
            className="btn"
            onClick={() =>
              s.plan(
                "Review this simulated attempt and address only supported gaps in " +
                  target.path +
                  ". Keep answers private.\n" +
                  report,
              )
            }
          >
            Plan a clarification
          </button>
        </article>
      )}
    </>
  );
}

export function Quality(s: Studio) {
  const model = useCourse(s);
  const { tests, rows, forTest } = assessmentCoverage(model);
  const [which, choose] = useState(() =>
    Math.max(
      0,
      tests.findIndex((t) => t.heading === s.heading && t.chapter.id === s.id),
    ),
  );
  const [picked, select] = useState(-1);
  const [report, show] = useState("");
  const test = tests[which];
  if (!test || !rows.length) return <p>Add both a learning outcome and an assessment to compare their demands.</p>;
  const confirmed = forTest(test);
  const row =
    rows[picked] ??
    confirmed[0] ??
    rows.find((r) => r.step.chapter.id === test.chapter.id && r.step.lesson === test.lesson) ??
    rows[0];
  const fit = assessmentFit(row.text, test.text);
  return (
    <>
      <label>
        Assessment{" "}
        <select
          value={which}
          onChange={(e) => {
            choose(+e.target.value);
            select(-1);
            show("");
          }}
        >
          {tests.map((t, i) => (
            <option key={t.key} value={i}>
              {t.section}
            </option>
          ))}
        </select>
      </label>
      <p>
        <label>
          Learning outcome{" "}
          <select
            value={rows.indexOf(row)}
            onChange={(e) => {
              select(+e.target.value);
              show("");
            }}
          >
            {rows.map((r, i) => (
              <option key={i} value={i}>
                {confirmed.includes(r) ? "✓ " : ""}
                {r.text}
              </option>
            ))}
          </select>
        </label>
      </p>
      <small>{confirmed.includes(row) ? "Confirmed alignment" : "Exploratory comparison · no link created"}</small>
      <div className="prod-grid">
        <article>
          <strong>
            Expected · {fit.goal.level} {fit.goal.verb && "(" + fit.goal.verb + ")"}
          </strong>
          <p>{row.text}</p>
        </article>
        <article>
          <strong>
            Requested · {fit.actual.level} {fit.actual.verb && "(" + fit.actual.verb + ")"}
          </strong>
          <p>{test.text}</p>
        </article>
      </div>
      <p>Shared words · {fit.shared.join(", ") || "None"}</p>
      <ul>
        {fit.prompts.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p>These cues use English verbs and word overlap. Check what a learner could submit for full credit.</p>
      <button
        className="btn"
        onClick={() =>
          s.run(async () =>
            show(
              await s.draft(
                "Compare the stated learning outcome and assessment. Quote the action and content required by each. Show the weakest plausible full-credit response and what it fails to demonstrate. Evaluate reasoning, scoring criteria and alignment. Suggest one targeted change.",
                JSON.stringify({ outcome: row.text, assessment: test.text }),
              ),
            ),
          )
        }
      >
        Request a second reading
      </button>
      {report && (
        <article>
          <pre>{report}</pre>
        </article>
      )}
      {test.chapter.id === s.id && (
        <button
          className="btn"
          onClick={() =>
            s.plan(
              "Align " +
                test.section +
                " with the learning outcome “" +
                row.text +
                "”. Review these cues critically.\n" +
                fit.prompts.join(" ") +
                "\n" +
                report,
            )
          }
        >
          Plan assessment revision
        </button>
      )}
    </>
  );
}
