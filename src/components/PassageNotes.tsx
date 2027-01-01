import { useState } from "react";
import type { Annotation } from "../editor/annotations";
import { ClaimCard, SuggestionCard } from "./cards";

// Keep the chosen note stable as the Watcher inserts more notes around it.
export function PassageNotes({ notes, scope }: { notes: Annotation[]; scope: string }) {
  const [chosen, choose] = useState(notes[0]?.id);
  const [collapsed, collapse] = useState(false);
  if (!notes.length) return null;
  const index = Math.max(
    0,
    notes.findIndex((n) => n.id === chosen),
  );
  const note = notes[index];
  const name =
    scope === "Document"
      ? "the manuscript"
      : scope === "Selection"
        ? "the selection"
        : "this " + scope.toLowerCase();
  return (
    <section className="passage-notes" aria-label="Notes for this scope">
      <div className="passage-notes-head">
        <button type="button" aria-expanded={!collapsed} onClick={() => collapse(!collapsed)}>
          <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
          {notes.length === 1 ? "1 note" : `Note ${index + 1} of ${notes.length}`} in {name}
        </button>
        {notes.length > 1 && !collapsed && (
          <>
            <button aria-label="Previous note" disabled={!index} onClick={() => choose(notes[index - 1].id)}>
              ←
            </button>
            <button
              aria-label="Next note"
              disabled={index === notes.length - 1}
              onClick={() => choose(notes[index + 1].id)}
            >
              →
            </button>
          </>
        )}
      </div>
      {!collapsed && (
        <div key={note.id}>
          {note.type === "claim" ? <ClaimCard anno={note} /> : <SuggestionCard anno={note} />}
        </div>
      )}
    </section>
  );
}
