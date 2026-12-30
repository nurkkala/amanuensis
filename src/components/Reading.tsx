import { useEffect, useState } from "react";
import { FocusGraph } from "./FocusGraph";
import type { Desk } from "../../shared/workshop";
import type { analyze } from "../lib/reading";
import { app } from "../lib/app";
import { readFrontMatter } from "../lib/frontmatter";
export function Reading({ desk, text,id,heading }: { desk: Desk; text: string;id:string;heading?:number }) {
  const [rows, set] = useState<ReturnType<typeof analyze>>([]);
  const [selected, select] = useState(0);
  const [error, fail] = useState("");
  useEffect(() => {
    const worker = new Worker(new URL("../lib/reading.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<ReturnType<typeof analyze>>) => {
      set(e.data);
      const at=heading===undefined?-1:e.data.findIndex(r=>r.id===id&&r.heading===heading);
      select(at>=0?at:Math.max(0, e.data.findIndex((r) => r.links.length > 0)));
    };
    worker.onerror = () => fail("Reading analysis unavailable.");
    worker.postMessage(
      [{ id,title: app.get().meta.title, order: desk.order, markdown: text }, ...desk.members].map(({ id,title, order, markdown }) => ({ id,
        title,
        order,
        body: readFrontMatter(markdown).body,
      })),
    );
    return () => worker.terminate();
  }, [desk, text,id,heading]);
  const row = rows[selected];
  const links = [
    ...(row?.links ?? []).map((l) => ({ ...l, relation: l.to > selected ? "Defined later" : "Builds on", warning: l.to > selected })),
    ...rows.flatMap((r, i) =>
      r.links
        .filter((l) => l.to === selected)
        .map((l) => ({ term: l.term, to: i, relation: i < selected ? "Used earlier" : "Used in", warning: i < selected })),
    ),
  ];
  const connected = rows.findIndex((r) => r.links.length > 0);
  const alignment = app.get().research.find((r) => r.alignment)?.alignment;
  return (
    <>
      <h3>Reading path · {desk.project || "This document"}</h3>
      <p>
        Define concepts with “Term: definition” on its own line. List prerequisites with “Requires: term, term”. Select a section to see where
        terms were introduced. Shading estimates sentence length, not comprehension.
      </p>
      {error}
      {row && (
        <>
          {links.length ? (
            <FocusGraph
              key={selected}
              label="Reading graph"
              root={row.title}
              links={links.map((l) => ({
                ...l,
                title: l.term + " · " + rows[l.to].title,
                detail: rows[l.to].chapter + " · " + rows[l.to].title,
                open: () => select(l.to),
              }))}
            />
          ) : (
            <p>
              {connected < 0 ? (
                "No concept links yet. Define a term in one section and use it in another."
              ) : (
                <>
                  No concept links for this section.{" "}
                  <button className="btn btn-small" onClick={() => select(connected)}>
                    Show connected section
                  </button>
                </>
              )}
            </p>
          )}
          <div className="wkrow">
            {rows.map((r, i) => (
              <button
                className="btn btn-small"
                key={i}
                style={{
                  backgroundColor: "rgba(202,116,42," + Math.min(0.65, r.mean / 65) + ")",
                  outline: i === selected ? "2px solid var(--accent)" : "",
                }}
                onClick={() => select(i)}
              >
                {r.title} · {r.mean}
                {r.notes.length ? " ⚑" : ""}
              </button>
            ))}
          </div>
          <h4>
            {row.chapter} / {row.title}
          </h4>
          <p>
            {row.words} words · {row.mean} words per sentence
          </p>
          {row.notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
          <details>
            <summary>Read section</summary>
            <pre>{row.text}</pre>
          </details>
          {rows.map(
            (r, i) =>
              r.notes.length > 0 && (
                <article key={i}>
                  <button className="btn" onClick={() => select(i)}>
                    {r.chapter} · {r.title}
                  </button>{" "}
                  {r.notes.join(" ")}
                </article>
              ),
          )}
        </>
      )}
      <h4>Latest saved alignment · current manuscript</h4>
      {!alignment ? (
        "Run the curriculum alignment review to check teaching and assessment coverage."
      ) : (
        <>
          {alignment.outcomes.map((o, i) => (
            <p key={i}>
              {o.outcome} — {o.taught ? "taught" : "no teaching found"} · {o.formative || o.summative ? "assessed" : "no assessment found"}{" "}
              {o.gap}
            </p>
          ))}
          {alignment.orphans.map((o, i) => (
            <p key={i}>
              {o.quote} — {o.problem}
            </p>
          ))}
        </>
      )}
    </>
  );
}
