// Settings: the levels of curriculum material, from the whole program down to its smallest part.
import { DEFAULT_HIERARCHY, hierarchyProblem, MAX_LEVELS, newLevelId, type Hierarchy } from "../../shared/curriculum";
import { Icon } from "./common";

export function LevelsSection({ value, onChange }: { value: Hierarchy; onChange: (h: Hierarchy) => void }) {
  const { levels, outcomes } = value;
  const problem = hierarchyProblem(value);
  const set = (next: Hierarchy["levels"]) => {
    // The outcomes need a level below the first one.
    const fits = next.slice(1).some((l) => l.id === outcomes);
    const at = levels.findIndex((l) => l.id === outcomes);
    onChange({ levels: next, outcomes: fits ? outcomes : (next[Math.max(1, Math.min(at, next.length - 1))]?.id ?? "") });
  };
  const swap = (i: number, j: number) => {
    const next = [...levels];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const add = () => {
    const used = [...levels, ...DEFAULT_HIERARCHY.levels].map((l) => l.id);
    set([...levels, { id: newLevelId("level", used), name: "" }]);
  };

  return (
    <section>
      <h3>Curriculum levels</h3>
      <p className="muted small">How your curriculum is organized, from the whole down to its smallest part, in your own words. Every curriculum document and everything Amanuensis writes for one uses these.</p>
      <ol className="levels">
        {levels.map((l, i) => (
          <li key={i}>
            <input
              className="input"
              value={l.name}
              maxLength={30}
              placeholder="Name of the level"
              aria-label={`Level ${i + 1}`}
              onChange={(e) => onChange({ ...value, levels: levels.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })}
            />
            <button className="icon-btn" disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label={`Move ${l.name || "level"} up`} title="Move up">
              ↑
            </button>
            <button className="icon-btn" disabled={i === levels.length - 1} onClick={() => swap(i, i + 1)} aria-label={`Move ${l.name || "level"} down`} title="Move down">
              ↓
            </button>
            <button className="icon-btn" disabled={levels.length <= 2} onClick={() => set(levels.filter((_, k) => k !== i))} aria-label={`Remove ${l.name || "level"}`} title="Remove">
              <Icon name="x" size={14} />
            </button>
          </li>
        ))}
      </ol>
      <div className="row levels-foot">
        <button className="chip" disabled={levels.length >= MAX_LEVELS} onClick={add}>
          + Level
        </button>
        <label className="row">
          <span className="muted small">Learning outcomes belong to each</span>
          <select className="input input-small" value={outcomes} onChange={(e) => onChange({ ...value, outcomes: e.target.value })}>
            {levels.slice(1).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name || "(no name yet)"}
              </option>
            ))}
          </select>
        </label>
        {JSON.stringify(value) !== JSON.stringify(DEFAULT_HIERARCHY) && (
          <button className="btn btn-ghost btn-small" onClick={() => onChange(DEFAULT_HIERARCHY)}>
            Reset
          </button>
        )}
      </div>
      {problem && <p className="muted small" role="alert">{problem}</p>}
    </section>
  );
}
