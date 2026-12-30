import { useMemo, useState } from "react";
import { revisionChoices } from "../lib/diff";
import { editProposal } from "../lib/amanuensis";
import { DiffView } from "./DiffView";

export function RevisionChoices({ before, after }: { before: string; after: string }) {
  const [source, setSource] = useState(after);
  const parts = useMemo(() => revisionChoices(before, source), [before, source]);
  const [skip, set] = useState<number[]>([]);
  const result = (omit: number[]) =>
    parts
      .map((part, i) => (omit.includes(i) ? part.before : part.after))
      .filter(Boolean)
      .join("\n\n");
  if (source !== after && (!skip.length || result(skip) !== after)) {
    setSource(after);
    set([]);
  }
  const count = parts.filter((part) => part.before !== part.after).length;
  if (count < 2) return null;
  return (
    <details>
      <summary>
        Choose individual changes ({count - skip.length} of {count})
      </summary>
      {parts.map((part, i) =>
        part.before === part.after ? null : (
          <div className="desk-choice" key={i}>
            <label>
              <input
                type="checkbox"
                checked={!skip.includes(i)}
                onChange={(e) => {
                  const next = e.target.checked ? skip.filter((x) => x !== i) : [...skip, i];
                  set(next);
                  editProposal(result(next));
                }}
              />{" "}
              Include this change
            </label>
            <DiffView before={part.before} after={part.after} />
          </div>
        ),
      )}
    </details>
  );
}
