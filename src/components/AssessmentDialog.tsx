import { useState } from "react";
import { counted } from "../../shared/counts";
import { ASSESSMENT_TYPES, levelWord, outcomesLevel, PURPOSES, usualPurpose, type AssessmentPurpose } from "../../shared/curriculum";
import { presetHandlers } from "../lib/amanuensis";
import { assessableParts, draftAssessment, type AssessmentSpec } from "../lib/curriculum";
import { openDialog } from "./common";

const ABOUT: Record<AssessmentPurpose, string> = {
  formative: "During learning, to give feedback. Not graded.",
  summative: "At the end, to judge whether outcomes were met.",
};

function AssessmentForm({ close }: { close: (v: unknown) => void }) {
  const [parts] = useState(assessableParts);
  const [part, setPart] = useState(parts[0].pos);
  const [purpose, setPurpose] = useState<AssessmentPurpose>("formative");
  const [chosen, setChosen] = useState(false); // the author picked a purpose, so a type doesn't change it
  const [type, setType] = useState("quiz");
  const [other, setOther] = useState("");
  const [notes, setNotes] = useState("");
  const { outcomes } = parts.find((p) => p.pos === part)!;
  const spec: AssessmentSpec = { purpose, type: ASSESSMENT_TYPES.find((t) => t.id === type) ?? null, other, notes, part };
  return (
    <form
      className="modal-body assess"
      onSubmit={(e) => {
        e.preventDefault();
        close(spec);
      }}
    >
      <label className="assess-field">
        <span className="field-label">For</span>
        <select className="input" value={part} onChange={(e) => setPart(Number(e.target.value))}>
          {parts.map((p) => (
            <option key={p.pos} value={p.pos}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="muted small">{outcomes.length ? `It will assess the ${outcomes.length === 1 ? "outcome" : counted(outcomes.length, "outcome")} stated here.` : `No outcomes are stated here yet, so they'll be worked out from the text. For a better fit, write the ${levelWord(outcomesLevel())}'s outcomes first.`}</span>
      </label>
      <div className="mode-grid" role="radiogroup" aria-label="Purpose">
        {PURPOSES.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={purpose === p} className={`mode-card ${purpose === p ? "on" : ""}`} onClick={() => (setPurpose(p), setChosen(true))}>
            <span className="mode-name">{p === "formative" ? "Formative" : "Summative"}</span>
            <span className="muted small">{ABOUT[p]}</span>
          </button>
        ))}
      </div>
      <div className="assess-types" role="radiogroup" aria-label="Type">
        {[...ASSESSMENT_TYPES, { id: "other", label: "Other…", hint: "Say what kind", usual: "either" as const, how: "" }].map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={type === t.id}
            className={`mode-card ${type === t.id ? "on" : ""}`}
            onClick={() => {
              setType(t.id);
              if (!chosen && t.usual !== "either") setPurpose(usualPurpose(t));
            }}
          >
            <span className="mode-name">{t.label}</span>
            <span className="muted small">{t.hint}</span>
          </button>
        ))}
      </div>
      {type === "other" && <input className="input" autoFocus value={other} placeholder="e.g. Oral exam, concept map, simulation" aria-label="Kind of assessment" onChange={(e) => setOther(e.target.value)} />}
      <label className="assess-field">
        <span className="field-label">Anything else? (optional)</span>
        <input className="input" value={notes} placeholder="e.g. 20 minutes, done in pairs, no internet" onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={type === "other" && !other.trim()}>
          Draft it
        </button>
      </div>
    </form>
  );
}

export async function openAssessment() {
  const spec = await openDialog<AssessmentSpec>({ title: "Assessment", body: (close) => <AssessmentForm close={close} />, wide: true });
  if (spec) return draftAssessment(spec);
}

presetHandlers.assessment = openAssessment;
