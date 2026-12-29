import { useState } from "react";
import type { BackendConfig, BackendStatus } from "../../shared/schemas";

const OTHER = "\u0000other";

/** Choose from the models a backend has, or type the name of another. */
export function ModelField({ backend: b, status, onChange }: { backend: BackendConfig; status?: BackendStatus; onChange: (model: string) => void }) {
  const models = status?.models ?? [];
  const [typing, setTyping] = useState(false);
  const cli = b.kind === "claude-cli" || b.kind === "codex-cli";
  const listed = !b.model || models.includes(b.model);
  const none = cli ? `Its own default${status?.defaultModel ? ` (${status.defaultModel})` : ""}` : "Choose a model…";
  const about = status?.about?.[b.model];
  return (
    <div>
      <label>
        <span className="field-label">Model{models.length > 0 && ` (${models.length} available)`}</span>
        <select className="input" value={typing ? OTHER : b.model} onChange={(e) => (e.target.value === OTHER ? setTyping(true) : (setTyping(false), onChange(e.target.value)))}>
          <option value="">{none}</option>
          {!listed && <option value={b.model}>{b.model}</option>}
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          <option value={OTHER}>Another, by name…</option>
        </select>
      </label>
      {typing && <input className="input model-other" aria-label="Model name" autoFocus value={b.model} placeholder="Model name" onChange={(e) => onChange(e.target.value)} />}
      {about && !typing && <div className="muted small">{about}</div>}
      {!models.length && status && b.kind !== "demo" && <div className="muted small">{cli ? "Its list of models couldn't be read. You can type a name." : status.ok ? "It has no models yet." : "Its models are listed once it can be reached. Start it, then click Test."}</div>}
    </div>
  );
}
