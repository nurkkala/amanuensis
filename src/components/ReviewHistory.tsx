import { useMemo, useState, useEffect } from "react";
import type { Studio } from "./Production";
import { passageAt, verifiedClaims } from "../lib/replay";
import { course } from "../lib/course";
import { conflicts } from "../lib/continuity";
import { call } from "../lib/api";
import { docContext, documentSignal } from "../lib/app";
import { safetyApi } from "../lib/safety-api";
import { DiffView } from "./DiffView";

export function Contradictions(s: Studio) {
  const local = useMemo(
    () => conflicts(course([{ id: s.id, markdown: s.text, links: [], order: 0 }]).steps),
    [s.text, s.id],
  );
  const [comparison, set] = useState<ReturnType<typeof verifiedClaims>>();
  async function compare() {
    const response = await call(
      "POST",
      "/api/compose",
      {
        operation: "claims",
        backend: s.backend,
        context: docContext(),
        instruction:
          "Find incompatible factual claims even when they use different terminology. Check scope, time, exceptions, negatives and units before flagging a pair. Return pairs only where a contradiction is plausible. Use section indices for first and second. Copy a complete unique verbatim excerpt from each section, preserving Markdown, into left and right respectively. Explain the tension and what to verify in reason. Return an empty pairs array for none.",
        source: JSON.stringify(s.book.parts.map(({ index, text }) => ({ index, text }))),
      },
      documentSignal(),
    );
    set(verifiedClaims(s.book.parts, response));
  }
  const pairs = [
    ...local.map((c) => ({
      first: c.earlier.step.section,
      second: c.step.section,
      left: c.earlier.quote,
      right: c.quote,
      reason: "Local match · check the values, conditions and wording.",
    })),
    ...(comparison?.accepted ?? []),
  ];
  return (
    <>
      <p>
        Local comparison found {local.length} possible conflicts in numbers or opposing statements. A second reading
        sends the whole manuscript and its context to the selected model to look for different wording.
      </p>
      <button className="btn" onClick={() => s.run(compare)}>
        Compare meanings
      </button>
      {comparison && (
        <p>
          {comparison.accepted.length} model suggestions with matching quotations · {comparison.skipped} unverified or
          repeated pairs hidden. Verify each interpretation.
        </p>
      )}
      {pairs.map((p, i) => (
        <article key={i}>
          <h4>{p.first}</h4>
          <blockquote>{p.left}</blockquote>
          <h4>{p.second}</h4>
          <blockquote>{p.right}</blockquote>
          <p>{p.reason}</p>
          <button
            className="btn"
            onClick={() =>
              s.plan(
                "Check whether these passages disagree. Preserve meaningful differences in scope. Propose minimal changes only where supported.\n" +
                  JSON.stringify(p),
              )
            }
          >
            Plan clarification
          </button>
        </article>
      ))}
    </>
  );
}

type Frame = { name: string; body: string };
export function Replay(s: Studio) {
  const { id, text, book } = s;
  const [at, choose] = useState(() => Math.max(0, (s.heading ?? 0) + (book.parts[0]?.depth ? 0 : 1)));
  const [term, find] = useState("");
  const [frames, set] = useState<Frame[]>([]);
  const [index, go] = useState(0);
  const [play, start] = useState(false);
  const [status, tell] = useState("");
  const [limit, more] = useState(30);
  const [older, show] = useState(false);
  useEffect(() => {
    let live = true;
    const section = book.parts[at];
    async function load() {
      const versions = (await safetyApi.versions(id)).sort((a, b) => b.at - a.at);
      const list: Frame[] = [{ name: "Current manuscript", body: passageAt(text, section, term) }];
      for (const v of versions.slice(0, limit)) {
        if (!live) return;
        const content = await safetyApi.version(id, v.id);
        if (!live) return;
        const body = passageAt(content, section, term);
        if (body !== list.at(-1)?.body)
          list.push({ name: (v.name || v.kind) + " · " + new Date(v.at).toLocaleString(), body });
      }
      if (live) {
        show(versions.length > limit);
        set(list.reverse());
        go(list.length - 1);
        tell("");
      }
    }
    const timer = setTimeout(() => {
      void load().catch((e) => {
        if (live) tell(String(e));
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      live = false;
    };
  }, [id, book, text, term, at, limit]);
  useEffect(() => {
    if (!play) return;
    const timer = setTimeout(() => {
      if (index >= frames.length - 1) start(false);
      else go(index + 1);
    }, 2200);
    return () => clearTimeout(timer);
  }, [play, index, frames]);
  function reset() {
    start(false);
    tell("Reading local history…");
    show(false);
    set([]);
    more(30);
  }
  function seek(n: number) {
    start(false);
    go(n);
  }
  const frame = frames[index],
    prev = frames[index - 1];
  return (
    <>
      <p>
        Follow a heading and its children, or trace a phrase across the manuscript. This read-only view groups
        consecutive identical passages. Stable heading IDs follow renames and moves.
      </p>
      <label>
        Follow section{" "}
        <select
          disabled={!!term.trim()}
          value={at}
          onChange={(e) => {
            reset();
            choose(+e.target.value);
          }}
        >
          {book.parts.map((p) => (
            <option key={p.index} value={p.index}>
              {p.path}
            </option>
          ))}
        </select>
      </label>
      <p>
        <label>
          Find phrase{" "}
          <input
            type="search"
            value={term}
            onChange={(e) => {
              reset();
              find(e.target.value);
            }}
            placeholder="e.g. primary key"
          />
        </label>
      </p>
      {status && <p role="status">{status}</p>}
      {frame && (
        <>
          <div className="wkrow">
            <button
              className="btn"
              disabled={frames.length < 2}
              onClick={() => {
                if (!play && index === frames.length - 1) go(0);
                start(!play);
              }}
            >
              {play ? "Pause" : "Play history"}
            </button>
            <button className="btn" disabled={!index} onClick={() => seek(index - 1)}>
              Earlier
            </button>
            <input
              aria-label="Passage version"
              type="range"
              value={index}
              min={0}
              max={frames.length - 1}
              onChange={(e) => seek(+e.target.value)}
            />
            <button className="btn" disabled={index === frames.length - 1} onClick={() => seek(index + 1)}>
              Later
            </button>
            {index + 1} of {frames.length}
          </div>
          <article>
            <h4>{frame.name}</h4>
            <pre>{frame.body || "No matching passage in this version."}</pre>
          </article>
          {prev && (
            <>
              <h4>Changes since {prev.name}</h4>
              <DiffView before={prev.body} after={frame.body} />
            </>
          )}
          {older && (
            <button
              className="btn"
              onClick={() => {
                start(false);
                more(limit + 30);
                tell("Reading older versions…");
              }}
            >
              Include 30 older versions
            </button>
          )}
        </>
      )}
    </>
  );
}
