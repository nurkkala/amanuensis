import { useState } from "react";
import type { Plan } from "../../shared/production";
import { DiffView } from "./DiffView";

type Props = {
  plan: Plan;
  source: (index: number) => { title: string; text: string };
  update: (plan: Plan, approved: number[]) => void;
};

// Coordinated edits are staged. Saving several files still needs a single
// checked transaction so the author can reverse the whole batch.
export function PlanChoices({ plan, source, update }: Props) {
  const [at, select] = useState(0);
  const [choices, set] = useState<Record<number, string | null>>({});
  const [draft, edit] = useState<string>();
  const current = plan.edits[at];
  if (!current) return <p>No edits proposed.</p>;
  const { index, reason, replacement } = current;
  const { title, text } = source(index);
  const value = draft ?? choices[index] ?? replacement;
  const status = (i: number) =>
    choices[i] === undefined ? "" : choices[i] === null ? "Ignored · " : "In preview · ";
  function decide(keep: boolean) {
    const next = { ...choices, [index]: keep ? value : null };
    set(next);
    const remaining = plan.edits.findIndex((e) => next[e.index] === undefined);
    if (remaining >= 0) select(remaining);
    edit(undefined);
    const edits = plan.edits.map((e) => ({ ...e, replacement: next[e.index] ?? e.replacement }));
    update(
      { ...plan, edits },
      edits.filter((e) => typeof next[e.index] === "string").map((e) => e.index),
    );
  }
  return (
    <article className="plan-choice">
      <small role="status">
        Change {at + 1} of {plan.edits.length} · {Object.keys(choices).length} reviewed
      </small>
      <div>
        <select
          aria-label="Proposed change"
          value={at}
          onChange={(e) => {
            select(+e.target.value);
            edit(undefined);
          }}
        >
          {plan.edits.map((e, i) => (
            <option key={e.index} value={i}>
              {status(e.index)}
              {source(e.index).title}
            </option>
          ))}
        </select>
      </div>
      <strong>{title}</strong>
      <p>{reason}</p>
      <DiffView before={text} after={value} />
      {draft !== undefined && (
        <textarea
          rows={8}
          aria-label="Edit proposed change"
          value={draft}
          onChange={(e) => edit(e.target.value)}
        />
      )}
      {!value.trim() && <p>This removes the section.</p>}
      <button
        className="btn btn-primary"
        disabled={text.trim() === value.trim() || choices[index] === value}
        onClick={() => decide(true)}
      >
        Apply
      </button>
      <button className="btn" onClick={() => edit(draft === undefined ? value : undefined)}>
        {draft === undefined ? "Edit" : "Cancel edit"}
      </button>
      <button className="btn" disabled={choices[index] === null} onClick={() => decide(false)}>
        Ignore
      </button>
      <p>Apply adds this change to the combined preview. Save below when you’re ready.</p>
    </article>
  );
}
