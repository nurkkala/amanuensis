import { useState } from "react";
import { backendLabel } from "../lib/app";
import { combineRanges, type Target } from "../lib/workspace";

export default function DeskCombine({
  unit,
  items,
  submit,
}: {
  unit: string;
  items: Target[];
  submit: (items: Target[]) => void;
}) {
  const [selected, set] = useState<Target[]>([]);
  const [query, search] = useState("");
  const list = items.filter((i) => selected.includes(i));
  return (
    <>
      <h2>Combine {unit}</h2>
      <p>
        Choose at least two. Applying the merge replaces the first passage and removes the others. Text between them
        stays in place.
      </p>
      <input
        className="input"
        type="search"
        placeholder={"Find " + unit}
        aria-label={"Find " + unit}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {items.map(
        (item, i) =>
          item.title.toLowerCase().includes(query.toLowerCase()) && (
            <label className="desk-choice" key={item.from}>
              <input
                type="checkbox"
                checked={selected.includes(item)}
                onChange={(e) => set(e.target.checked ? [...selected, item] : selected.filter((x) => x !== item))}
              />
              {i + 1}. {item.title.slice(0, 140)}
              {item.title.length > 140 ? "…" : ""}
            </label>
          ),
      )}
      {!items.length && <p>No {unit} found in this manuscript.</p>}
      <div className="desk-merge">
        <small>
          Preview with {backendLabel("writer")} · selected text, nearby text, document description and outline
        </small>
        {list.length >= 2 && !combineRanges(list).length && <p>Choose separate passages without nesting.</p>}
        <button className="btn btn-primary" disabled={!combineRanges(list).length} onClick={() => submit(list)}>
          Preview merge ({list.length})
        </button>
      </div>
    </>
  );
}
