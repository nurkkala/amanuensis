import type { Role } from "../../shared/schemas";
import { app } from "../lib/app";
import { modelChoices } from "../lib/models";
import { useStore } from "../lib/store";

/** The model for the next requests here. An empty value is the one chosen in Settings. */
export function ModelPicker({ role, value, onChange, until = "you close the studio", sends = "what the figure is drawn from, the text around it, and the document's description and outline", compact }: {
  role: Role;
  value: string;
  onChange: (id: string) => void;
  /** How long the choice lasts. */
  until?: string;
  /** What goes to an outside service with each request. */
  sends?: string;
  /** Leaves out where the text goes unless another model is picked. */
  compact?: boolean;
}) {
  const settings = useStore(app, (s) => s.settings);
  const statuses = useStore(app, (s) => s.statuses);
  if (!settings) return null;
  const choices = modelChoices(settings, statuses, role);
  const chosen = choices.find((c) => c.id === value) ?? choices[0];
  return (
    <div className="model-picker">
      <select className={`input ${chosen?.id ? "other" : ""}`} aria-label="Model" title={`Used until ${until}. Settings stay as they are.`} value={chosen?.id ?? ""} onChange={(e) => onChange(e.target.value)}>
        {choices.map((c) => (
          <option key={c.id} value={c.id} disabled={!c.available && c.id !== ""}>
            {c.name} ({c.id ? c.detail : `usual, ${c.detail}`})
          </option>
        ))}
      </select>
      {chosen?.service && (!compact || chosen.id) && (
        <p className="muted small">
          {compact ? "Requests go" : "The request goes"} to {chosen.service}, with {sends}.
        </p>
      )}
    </div>
  );
}
