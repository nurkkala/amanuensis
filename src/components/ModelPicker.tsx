import type { Role } from "../../shared/schemas";
import { app } from "../lib/app";
import { modelChoices } from "../lib/models";
import { useStore } from "../lib/store";

/** The model for the next requests here. An empty value is the one chosen in Settings. */
export function ModelPicker({ role, value, onChange }: { role: Role; value: string; onChange: (id: string) => void }) {
  const settings = useStore(app, (s) => s.settings);
  const statuses = useStore(app, (s) => s.statuses);
  if (!settings) return null;
  const choices = modelChoices(settings, statuses, role);
  const chosen = choices.find((c) => c.id === value) ?? choices[0];
  return (
    <div className="model-picker">
      <select className={`input ${chosen?.id ? "other" : ""}`} aria-label="Model" title="Used until you close the studio. Settings stay as they are." value={chosen?.id ?? ""} onChange={(e) => onChange(e.target.value)}>
        {choices.map((c) => (
          <option key={c.id} value={c.id} disabled={!c.available && c.id !== ""}>
            {c.name} ({c.id ? c.detail : `usual, ${c.detail}`})
          </option>
        ))}
      </select>
      {chosen?.service && <p className="muted small">The request goes to {chosen.service}, with what the figure is drawn from, the text around it, and the document's description and outline.</p>}
    </div>
  );
}
