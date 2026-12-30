import { useMemo, useState } from "react";
import type { WorkshopProps } from "./Workshop";
import type { CourseChapter } from "../../shared/workshop";
import { numericalChanges } from "../lib/numerical";
import { figureMemory } from "../lib/studio/memory";
import { editFigure } from "../lib/studio/open";
import { basisName } from "../lib/studio/basis";
import { editorRef } from "../lib/app";
import { FocusGraph } from "./FocusGraph";
import { DiffView } from "./DiffView";
export function Consequences({ s, before, now }: { s: WorkshopProps; before: CourseChapter[]; now: CourseChapter[] }) {
  const [next, set] = useState("");
  const [picked, pick] = useState<string[]>([]);
  const figures = figureMemory.relationships().filter((f) => f.state !== "fresh");
  const changes = useMemo(() => {
    try {
      return numericalChanges(before, now);
    } catch {
      return null;
    }
  }, [before, now]);
  const choices =
    changes
      ?.flatMap((c, i) =>
        c.hits.flatMap((h, j) =>
          h.id === s.id && s.text.slice(h.start, h.end) === c.from && picked.includes(i + "-" + j)
            ? [{ ...h, to: c.to }]
            : [],
        ),
      )
      .sort((a, b) => b.start - a.start) ?? [];
  const overlap = choices.some((h, i) => i > 0 && h.end > choices[i - 1].start);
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
                <FocusGraph
                  label="Possible effects"
                  root={c.label + " · " + c.from + " → " + c.to}
                  links={[
                    ...c.hits.map((h) => ({ title: h.passage.slice(0, 70), relation: "Repeats", detail: h.id })),
                    ...c.leads.map((h) => ({
                      title: h.passage.slice(0, 70),
                      relation: "May affect",
                      detail: h.section,
                      warning: true,
                    })),
                  ]}
                />
                {c.leads.map((l, j) => (
                  <p key={"l" + j}>
                    <b>
                      {l.id} · {l.section}
                    </b>{" "}
                    · {l.reason}
                    <br />
                    {l.passage}
                  </p>
                ))}
                {c.hits.map((h, j) => (
                  <p key={j}>
                    {h.id} · {h.passage}{" "}
                    {h.id === s.id && s.text.slice(h.start, h.end) === c.from && (
                      <>
                        <label>
                          <input
                            type="checkbox"
                            checked={picked.includes(i + "-" + j)}
                            onChange={(e) => {
                              set("");
                              pick(
                                e.target.checked ? [...picked, i + "-" + j] : picked.filter((k) => k !== i + "-" + j),
                              );
                            }}
                          />{" "}
                          Include match {j + 1}
                        </label>
                        <button
                          className="btn"
                          onClick={() => set(s.text.slice(0, h.start) + c.to + s.text.slice(h.end))}
                        >
                          Preview correction
                        </button>
                      </>
                    )}
                  </p>
                ))}
              </article>
            ))}
            {overlap && <p>Choose just one correction for each occurrence.</p>}
            {!!choices.length && (
              <button
                className="btn"
                disabled={overlap}
                onClick={() =>
                  set(choices.reduce((text, h) => text.slice(0, h.start) + h.to + text.slice(h.end), s.text))
                }
              >
                Preview selected corrections · {choices.length}
              </button>
            )}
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
