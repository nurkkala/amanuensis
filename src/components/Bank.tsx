import { useMemo, useState } from "react";
import { bank, qti } from "../lib/resources";
import { create, download, type Studio } from "./Production";
const example = `- outcome: Calculate ideal speedup
  difficulty: introductory
  question: "Serial time is {{serial}} and parallel time is {{parallel}}. What is the speedup?"
  choices: ["{{speedup}}", "{{inverse}}", "1"]
  correct: 1
  variants:
    - {serial: 18 s, parallel: 6 s, speedup: serial/parallel, inverse: parallel/serial}
    - {serial: 40 s, parallel: 5 s, speedup: serial/parallel, inverse: parallel/serial}`;
export function Bank({ s, source }: { s: Studio; source: string }) {
  const [text, edit] = useState(example);
  const [level, filter] = useState("");
  const [answers, set] = useState<Record<number, number>>({});
  const change = (t: string) => {
    edit(t);
    set({});
  };
  const result = useMemo(() => {
    try {
      return { rows: bank(text).filter((r) => !level || r.difficulty === level) };
    } catch (e) {
      return { rows: [], error: String(e) };
    }
  }, [text, level]);
  return (
    <details>
      <summary>Graded question bank · QTI</summary>
      <p>
        Use one-based correct choice numbers and optional formula variants. Review every key. QTI packages contain instructor
        answers.
      </p>
      <textarea aria-label="Question YAML" rows={11} value={text} onChange={(e) => change(e.target.value)} />
      <button
        className="btn"
        onClick={() =>
          s.run(async () => {
            const value = await s.draft(
              "Create three single-answer questions from the supplied lesson. Return only YAML matching this example. Use introductory, intermediate or advanced difficulty. Quote all choices. Omit variants if unnecessary. Example:\n" +
                example,
              source,
            );
            change(value.replace(/^```(?:ya?ml)?\s*|\s*```$/g, ""));
          })
        }
      >
        Draft bank from lesson
      </button>
      <button
        className="btn"
        disabled={!result.rows.length}
        onClick={() => s.run(() => s.save(create("Bank", result.rows[0].outcome, text)))}
      >
        Save bank
      </button>
      {s.items
        .filter((i) => i.kind === "Bank")
        .map((i) => (
          <button className="btn" key={i.id} onClick={() => change(i.body)}>
            Load {i.name}
          </button>
        ))}
      <select
        aria-label="Difficulty"
        value={level}
        onChange={(e) => {
          filter(e.target.value);
          set({});
        }}
      >
        <option value="">All difficulties</option>
        {["introductory", "intermediate", "advanced"].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      {result.error && <p role="alert">{result.error}</p>}
      {result.rows.map((r, i) => (
        <article key={i}>
          <small>
            {r.outcome} · {r.difficulty}
          </small>
          <p>{r.question}</p>
          {r.choices.map((c, j) => (
            <button className="btn" key={j} onClick={() => set({ ...answers, [i]: j + 1 })}>
              {c}
            </button>
          ))}
          {answers[i] && (answers[i] === r.correct ? "Correct" : "Try again")}
        </article>
      ))}
      <button className="btn" disabled={!result.rows.length} onClick={() => download("assessment-items.zip", qti(result.rows))}>
        Download {result.rows.length} QTI items
      </button>
    </details>
  );
}
