import { useMemo, useState } from "react";
import type { WorkshopProps } from "./Workshop";
import type { CourseChapter } from "../../shared/workshop";
import { numericalChanges } from "../lib/numerical";
import { figureMemory } from "../lib/studio/memory";
import { editFigure } from "../lib/studio/open";
import { basisName } from "../lib/studio/basis";
import { editorRef } from "../lib/app";
import { DiffView } from "./DiffView";
export function Consequences({ s, before, now }: { s: WorkshopProps; before: CourseChapter[]; now: CourseChapter[] }) {
  const [next, set] = useState("");
  const figures = figureMemory.relationships().filter((f) => f.state !== "fresh");
  const changes = useMemo(() => {
    try {
      return numericalChanges(before, now);
    } catch {
      return null;
    }
  }, [before, now]);
  return (
    <>
      {!!figures.length && (
        <details open>
          <summary>Figure refresh queue · {figures.length}</summary>
          {figures.map((f) => (
            <article key={f.pos}>
              {basisName(f.basis)} · {f.state}{" "}
              <button
                className="btn"
                onClick={() => {
                  const editor = editorRef.current;
                  if (editor) {
                    s.close();
                    editFigure(editor, f.pos, true);
                  }
                }}
              >
                Review in Figure Studio
              </button>
            </article>
          ))}
        </details>
      )}
      {changes === null ? (
        <p>Table comparison unavailable. Check formulas.</p>
      ) : (
        !!changes.length && (
          <details open>
            <summary>Changed table cells · {changes.length}</summary>
            <p>Exact matches can be coincidental. Check the argument, units and any derived values before replacing.</p>
            {changes.map((c, i) => (
              <article key={i}>
                <strong>
                  {c.id} · {c.label} · {c.from} → {c.to}
                </strong>
                {c.hits.map((h, j) => (
                  <p key={j}>
                    {h.id} · {h.passage}{" "}
                    {h.id === s.id && s.text.slice(h.start, h.end) === c.from && (
                      <button className="btn" onClick={() => set(s.text.slice(0, h.start) + c.to + s.text.slice(h.end))}>
                        Preview correction
                      </button>
                    )}
                  </p>
                ))}
              </article>
            ))}
            {next && (
              <>
                <DiffView before={s.text} after={next} />
                <button className="btn" onClick={() => s.run(() => s.apply(next))}>
                  Apply correction
                </button>
                <button className="btn" onClick={() => set("")}>
                  Discard
                </button>
              </>
            )}
          </details>
        )
      )}
    </>
  );
}
