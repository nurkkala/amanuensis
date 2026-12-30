import { useState } from "react";
import { Preview, type Studio } from "./Production";
import { demand, confirmTerm, partFor } from "../lib/teaching";
import { type Course } from "../lib/course";
import { Markdown } from "./common";
export function Teaching({ s, model }: { s: Studio; model: Course }) {
  const [next, set] = useState("");
  const [outline, show] = useState("");
  const [alternatives, compare] = useState("");
  const rows = demand(model).filter((r) => r.step.chapter.id === s.id);
  return (
    <>
      <details>
        <summary>Concept load and inferred prerequisites</summary>
        <p>
          New concepts per 100 words, with a 25-word minimum. Depth counts earlier explicit prerequisite chains. A jump of five
          combined points flags a possible spike.
        </p>
        {rows.map(({ step, density, depth, spike, newTerms, score }) => (
          <article key={step.key}>
            {step.role && <span className="kind-chip" data-section-tone={step.tone}>{step.role}</span>} <strong>{step.title}</strong> · {spike ? "▲ Check jump · " : ""}
            {density} new / 100 · depth {depth}
            <p>
              <meter min="0" max={Math.max(15, score)} low={4} high={8} optimum={0} value={score} /> {newTerms.join(", ")}
            </p>
            {step.mentions.map((term) => (
              <button className="btn" key={term} onClick={() => set(confirmTerm(s.book, step, term))}>
                Preview requirement · {term}
              </button>
            ))}
            {newTerms
              .filter((t) => !step.defines.has(t))
              .map((t) => (
                <button
                  className="btn"
                  key={t}
                  onClick={() =>
                    s.plan(
                      "Draft a short prerequisite refresher on " +
                        t +
                        " before its first use in " +
                        step.section +
                        ". Include a worked example and a check for understanding.",
                    )
                  }
                >
                  Draft refresher · {t}
                </button>
              ))}
          </article>
        ))}
        {next && (
          <>
            <button className="btn" onClick={() => set("")}>
              Discard preview
            </button>
            <Preview studio={s} next={next} />
          </>
        )}
      </details>
      <details>
        <summary>Reverse outline · intention and instruction</summary>
        <div className="prod-grid">
          {rows.map(({ step }) => {
            const part = partFor(s.book, step);
            const intent = part?.text.match(/<!--\s*intent:\s*([\s\S]*?)-->/)?.[1];
            const outcomes = rows.filter((r) => r.step.lesson === step.lesson).flatMap((r) => r.step.outcomes);
            return (
              <article key={step.key}>
                {step.role && <span className="kind-chip" data-section-tone={step.tone}>{step.role}</span>} <strong>{step.title}</strong>
                <div className="prod-grid">
                  <section>
                    <b>Planned</b>
                    <p>{intent || "No intent note"}</p>
                    {outcomes.map((o, i) => (
                      <p key={i}>{o}</p>
                    ))}
                  </section>
                  <section>
                    <b>{step.stage || "Instruction"}</b>
                    {step.text.split(/\n\n+/).map((p, i) => (
                      <p key={i}>
                        {p.slice(0, 160)}
                        {p.length > 160 ? "…" : ""}
                      </p>
                    ))}
                  </section>
                </div>
              </article>
            );
          })}
        </div>
        <button
          className="btn"
          onClick={() =>
            s.run(async () =>
              show(
                await s.draft(
                  "Reverse-outline each paragraph by instructional function. Make a table of intended learning outcome, actual instruction, unaddressed skill and evidence, citing section titles. Treat intent comments as author goals.",
                  s.text,
                ),
              ),
            )
          }
        >
          Compare actual instruction
        </button>
        {outline && <Markdown text={outline} />}
      </details>
      <button
        className="btn"
        onClick={() =>
          s.run(async () =>
            compare(
              await s.draft(
                "Compare two competing repairs for the most serious teaching gap. In a table contrast an in-place explanation with reordering. Explain consequences for each affected lesson, timing, labs, learning outcomes and assessments.",
                s.text,
              ),
            ),
          )
        }
      >
        Compare repair strategies
      </button>
      {alternatives && (
        <>
          <Markdown text={alternatives} />
          {["in-place", "reordering"].map((m) => (
            <button className="btn" key={m} onClick={() => s.plan("Implement the " + m + " option. " + alternatives)}>
              Preview {m} plan
            </button>
          ))}
        </>
      )}
    </>
  );
}
