import { liveDocument } from "../lib/liveDocument";
import { Bank } from "./Bank";
import { starterFences, starters } from "../lib/resources";
import { answersLeft } from "../lib/studentText";
import { CodeLab } from "./CodeLab";
import { DiffView } from "./DiffView";
import { useEffect, useMemo, useState } from "react";
import { stringify, parse } from "yaml";
import { variablesOf, computeDocument } from "../../shared/quantities";
import { edition, editions, publishedEdition, stamp } from "../lib/production";
import { type Studio, create, download, Preview } from "./Production";

import { lmsPackage } from "../lib/editions";
import type { Entry } from "../../shared/production";
import { Markdown } from "./common";
const formats = {
  Lab: "Provide runnable starter files as code fences like javascript file=starter.js (simple file names, no paths), setup, ordered instructions, hints, checkpoints and a separate instructor solution.",
  Formative: "Write a formative assessment, feedback prompts, an answer key and rationale.",
  Summative: "Write a summative performance assessment, scoring guide, answer key and rationale.",
  Rubric: "Create a Markdown rubric table with criteria, performance levels and explicit links to learning outcomes.",
  Slides: "Create a Markdown slide deck separated by horizontal rules. Include demonstrations and speaker notes.",
  "Instructor guide": "Include timing, facilitation, prompts, misconceptions and interventions.",
  "Student handout": "Provide exercises, key terms and a reference sheet without solutions.",
  "Question bank":
    "Give varied questions tagged by difficulty, cognitive level and learning outcome. Separate the answer key.",
};
export function Materials(s: Studio) {
  const choices = s.book.lessons.length ? s.book.lessons : s.book.parts;
  const [index, set] = useState(() =>
    Math.max(
      0,
      choices.findLastIndex((p) => p.index <= (s.heading ?? 0)),
    ),
  );
  const [format, choose] = useState<keyof typeof formats>("Lab");
  const [request, ask] = useState("");
  const [refresh, review] = useState<{ old: Entry; next: Entry }>();
  const [active, open] = useState<Entry>();
  const part = choices[index];
  const source = s.book.slice(part);
  async function generate() {
    const value = await s.draft(
      "Create a " +
        format +
        " for " +
        part.title +
        ". " +
        formats[format] +
        " Map activities to the lesson's learning outcomes. Mark every private section with {.instructor} on its heading. Use only supplied facts. " +
        request,
      source,
    );
    const item = create("Material", format + " · " + part.title, value, part.path, source);
    await s.save(item);
    open(item);
  }
  return (
    <>
      <Bank s={s} source={source} />
      <p>Generate a separate resource from one lesson. Its source is tracked when the lesson changes.</p>
      <div className="wkrow">
        <select aria-label="Source lesson" value={index} onChange={(e) => set(+e.target.value)}>
          {choices.map((p, i) => (
            <option key={p.index} value={i}>
              {p.title}
            </option>
          ))}
        </select>
        <select
          aria-label="Material type"
          value={format}
          onChange={(e) => choose(e.target.value as keyof typeof formats)}
        >
          {Object.keys(formats).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <textarea
        aria-label="Material instructions"
        rows={2}
        placeholder="Optional constraints, time or format"
        value={request}
        onChange={(e) => ask(e.target.value)}
      />
      <button className="btn btn-primary" disabled={s.guard.dirty} onClick={() => s.run(generate)}>
        Generate and save
      </button>
      {s.items
        .filter((i) => i.kind === "Material")
        .map((i) => {
          const owner = choices.find((p) => p.path === i.source);
          const stale = !!i.source && (!owner || stamp(s.book.slice(owner)) !== i.stamp);
          return (
            <article key={i.id}>
              <button
                className="btn"
                onClick={() => {
                  if (!s.guard.dirty || window.confirm("Discard unsaved material edits?")) {
                    s.guard.dirty = false;
                    open(i);
                  }
                }}
              >
                {i.name}
              </button>
              {stale && owner && (
                <button
                  className="btn"
                  disabled={s.guard.dirty}
                  onClick={() =>
                    s.run(async () => {
                      const basis = s.book.slice(owner);
                      const body = await s.draft(
                        "Refresh this existing resource only where the source changed. Recheck all answers, citations and examples. Preserve format and private markings. " +
                          i.name,
                        JSON.stringify({ currentLesson: basis, resource: i.body }),
                      );
                      review({ old: i, next: create("Material", i.name, body, owner.path, basis) });
                    })
                  }
                >
                  Preview refresh
                </button>
              )}
              {stale ? "Source changed · review" : i.source ? "Linked" : "Library"} · {new Date(i.at).toLocaleString()}{" "}
              <button className="btn" onClick={() => download(i.name + ".md", i.body)}>
                Download
              </button>
            </article>
          );
        })}
      {refresh && (
        <article>
          <DiffView before={refresh.old.body} after={refresh.next.body} />
          <button
            className="btn"
            onClick={() =>
              s.run(async () => {
                await s.save(refresh.next);
                open(refresh.next);
                review(undefined);
              })
            }
          >
            Save refreshed copy
          </button>
          <button className="btn" onClick={() => review(undefined)}>
            Discard
          </button>
        </article>
      )}
      {active && (
        <>
          <h4>{active.name}</h4>
          <button
            className="btn"
            onClick={() =>
              s.run(async () => {
                const res = await fetch("/api/slides", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ markdown: active.body }),
                });
                if (!res.ok) throw Error((await res.json()).error);
                download(active.name + ".pptx", await res.blob());
              })
            }
          >
            Download PowerPoint
          </button>
          <button
            className="btn"
            onClick={() => s.run(async () => downloadStarters(active))}
          >
            Download starter files
          </button>
          <Markdown text={active.body} />
          <textarea
            aria-label="Edit resource"
            rows={8}
            value={active.body}
            onChange={(e) => {
              s.guard.dirty = true;
              open({ ...active, body: e.target.value });
            }}
          />
          <button className="btn" onClick={() => s.run(() => s.save(active))}>
            Save edits
          </button>
        </>
      )}
    </>
  );
}
/** Ask before sharing a student copy that may hold answers. */
const mayShare = (passages: string[]) =>
  !passages.length ||
  window.confirm(
    "This student copy may contain answers:\n\n" +
      passages.slice(0, 5).join("\n") +
      (passages.length > 5 ? `\nand ${passages.length - 5} more` : "") +
      "\n\nDownload it anyway?",
  );
function downloadStarters(item: Entry) {
  const passages: string[] = [];
  const text = edition(item.body, "Student", (p) => /\bfile=/.test(p) && passages.push(p));
  const files = starters(text);
  if (mayShare([...passages, ...answersLeft(starterFences(text).join("\n"))])) download(item.name + ".zip", files);
}
export function Editions(s: Studio) {
  const [mode, set] = useState<string>("Student"),
    [selected, pick] = useState<string[]>([]);
  const [adapt, setAdapt] = useState<{ basis: string; body: string }>();
  const base = useMemo(() => {
    try {
      const notes: string[] = [];
      const unsure = (passage: string) => notes.push(passage);
      let result = publishedEdition(s.text, mode, unsure);
      for (const item of s.items.filter((i) => selected.includes(i.id)))
        result += "\n\n" + edition(item.body, mode, unsure);
      return { body: result, notes };
    } catch (e) {
      return { error: String(e), body: "", notes: [] };
    }
  }, [s.text, mode, selected, s.items]);
  const content = adapt?.basis === stamp(base.body + mode) ? adapt.body : base.body;
  const check = useMemo(
    () => (mode === "Instructor" ? [] : [...new Set([...base.notes, ...answersLeft(content)])]),
    [content, base, mode],
  );
  const publish = (body: string, name: string, passages: string[]) =>
    s.run(async () => {
      if (!mayShare(passages)) return;
      download(name + (mode === "LMS" ? ".zip" : ".md"), mode === "LMS" ? await lmsPackage(body) : body);
    });
  return (
    <>
      <p>
        Mark private sections with <code>{"{.instructor}"}</code> or <code>{"{.solution}"}</code>. Use{" "}
        <code>{"{.optional}"}</code> for topics to omit in accelerated delivery. Inspect every preview for unmarked
        answers and private notes before distribution.
      </p>
      <select aria-label="Edition" value={mode} onChange={(e) => set(e.target.value)}>
        {editions.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {s.items
        .filter((i) => i.kind === "Material")
        .map((i) => (
          <p key={i.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(i.id)}
                onChange={(e) => pick(e.target.checked ? [...selected, i.id] : selected.filter((x) => x !== i.id))}
              />{" "}
              Append {i.name}
            </label>
          </p>
        ))}
      {mode === "LMS" && (
        <p>IMS content package with local raster images. Import graded QTI items separately from Materials.</p>
      )}
      {base.error ? (
        <p role="alert">{base.error}</p>
      ) : (
        <>
          {check.length > 0 && (
            <div role="alert">
              <p>Check these passages for answers before sharing. Mark private ones in the manuscript.</p>
              <ul>
                {check.map((passage) => (
                  <li key={passage}>{passage}</li>
                ))}
              </ul>
            </div>
          )}
          {["Self-paced", "Accelerated", "Accessible"].includes(mode) && (
            <button
              className="btn"
              onClick={() =>
                s.run(async () => {
                  const body = await s.draft(
                    "Adapt this entire filtered manuscript for a " +
                      mode +
                      " edition. Preserve facts and learning outcomes. Use plain language, descriptive headings, screen-reader friendly text, and provide scaffolding appropriate to this edition. Do not add instructor answers.",
                    base.body,
                  );
                  setAdapt({ basis: stamp(base.body + mode), body });
                  await s.save(create("Edition", mode, body, undefined, s.text));
                })
              }
            >
              Adapt filtered text with AI
            </button>
          )}
          <button
            className="btn"
            onClick={() => s.run(() => s.save(create("Edition", mode, content, undefined, s.text)))}
          >
            Save edition
          </button>
          <button className="btn btn-primary" onClick={() => publish(content, mode, check)}>
            Download preview
          </button>
          <details>
            <summary>Saved copies</summary>
            {s.items
              .filter((i) => i.kind === "Edition" && i.name === mode)
              .map((i) => (
                <p key={i.id}>
                  <button className="btn" onClick={() => publish(i.body, i.name, mode === "Instructor" ? [] : answersLeft(i.body))}>
                    Download · {new Date(i.at).toLocaleString()}
                  </button>
                  {i.stamp !== stamp(s.text) && "Source changed"}
                </p>
              ))}
          </details>
          <div className="prod-box">
            <Markdown own text={content} />
          </div>
        </>
      )}
    </>
  );
}
function Timeline({ result }: { result: Result }) {
  const values = new Map(result.values.map(([key, value]) => [key, parseFloat(value)]));
  const cores = values.get("cores") ?? 0,
    tasks = values.get("photos") ?? values.get("tasks") ?? 0;
  const duration = values.get("resize") ?? 0,
    delay = values.get("dispatch") ?? 0;
  if (
    !Number.isInteger(cores) ||
    cores < 1 ||
    cores > 32 ||
    !Number.isInteger(tasks) ||
    tasks < 1 ||
    tasks > 256 ||
    duration <= 0 ||
    delay < 0
  )
    return null;
  const total = delay + duration * Math.ceil(tasks / cores);
  return (
    <>
      <h4>Execution timeline · {Number(total.toPrecision(5))} s</h4>
      <p>
        Equal-duration jobs in waves after one dispatch. The last wave can have idle cores. The formula for parallel
        time models perfectly divisible work.
      </p>
      {Array.from({ length: Math.min(cores, tasks) }, (_, lane) => (
        <div className="wkrow" key={lane}>
          <small>Core {lane + 1}</small>
          <div className="prod-lane">
            <div style={{ width: (100 * delay) / total + "%" }} title={"Dispatch · " + delay + " s"} />
            {Array.from({ length: Math.ceil((tasks - lane) / cores) }, (_, wave) => (
              <span
                key={wave}
                style={{ width: (100 * duration) / total + "%" }}
                title={"Starts at " + (delay + wave * duration) + " s"}
              >
                {lane + 1 + wave * cores}
              </span>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
type Result = {
  program?: string;
  error?: string;
  baseIndex:number;
  keys: string[];
  inputs: string[];
  input: string;
  output: string;
  unit: string;
  values: string[][];
  points: { x: number; y: number; label: string; values: string[][] }[];
  check: boolean | null;
};
const sample =
  "photos: 8\ncores: 4\nresize: 100 ms\ndispatch: 40 ms\nserial: photos * resize\nparallel: serial / cores + dispatch\nspeedup: serial / parallel";
export function Experiment(s: Studio) {
  const [program, code] = useState(() => {
    try {
      return stringify(variablesOf(s.text) ?? parse(sample));
    } catch {
      return sample;
    }
  });
  const [sweep, cursor] = useState<number | null>(null);
  const [input, x] = useState(""),
    [output, y] = useState(""),
    [expected, expect] = useState(""),
    [result, set] = useState<Result>(),
    [preview, show] = useState("");
  useEffect(() => {
    show("");
    const worker = new Worker(new URL("../lib/experiment.worker.ts", import.meta.url), { type: "module" });
    const timer = setTimeout(() => worker.postMessage({ program, input, output, expected }), 180);
    const timeout = setTimeout(() => {
      worker.terminate();
      set({ error: "Execution timed out." } as Result);
    }, 3500);
    worker.onmessage = (e) => {
      clearTimeout(timeout);
      set({ ...e.data, program });
    };
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      worker.terminate();
    };
  }, [program, input, output, expected]);
  const r = result?.error || result?.program !== program ? undefined : result;
  const max = Math.max(1e-12, ...(r?.points.map((p) => Math.abs(p.y)) ?? []));
  const index = sweep ?? r?.baseIndex ?? 0;
  const live = useMemo(() => {
    if (!r) return;
    const point = sweep === null ? undefined : r.points[sweep];
    const active = point ? stringify({ ...parse(program), [r.input]: point.x + r.unit }) : program;
    const values = point?.values ?? r.values;
    const check = expected.trim() ? values.find(([key]) => key === r.output)?.[1] === expected.trim() : null;
    try {
      return { active, values, check, ...liveDocument(s.text, parse(active)) };
    } catch (error) {
      return { active, values, check, error: String(error), next: undefined, uses: undefined };
    }
  }, [s.text, program, sweep, r, expected]);
  function change(text: string) {
    cursor(null);
    code(text);
    show("");
  }
  return (
    <>
      <CodeLab {...s} />
      <p>
        Run arithmetic and unit-aware YAML formulas in a dedicated worker. Sweep a parameter, then click a bar to try
        that value. The answer key follows the formulas.
      </p>
      <textarea aria-label="Experiment program" rows={7} value={program} onChange={(e) => change(e.target.value)} />
      <button className="btn" onClick={() => change(sample)}>
        Try processor example
      </button>
      {result?.error && <p role="alert">{result.error}</p>}
      {r && live && (
        <>
          <div className="wkrow">
            Vary{" "}
            <select
              aria-label="Input"
              value={r.input}
              onChange={(e) => {
                cursor(null);
                x(e.target.value);
              }}
            >
              {r.inputs.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            Measure{" "}
            <select aria-label="Output" value={r.output} onChange={(e) => y(e.target.value)}>
              {r.keys.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <div className="prod-bars">
            {r.points.map((p, i) => (
              <button
                key={i}
                title={p.x + " → " + p.label}
                aria-pressed={sweep === i}
                onClick={() => {
                  show("");
                  cursor(i);
                }}
              >
                <span>{p.label}</span>
                <i style={{ height: (110 * Math.abs(p.y)) / max }} />
                {p.x}
              </button>
            ))}
          </div>
          <label>
            Sweep {r.input}{" "}
            <input
              type="range"
              min={0}
              max={9}
              value={index}
              onChange={(e) => {
                show("");
                cursor(+e.target.value);
              }}
            />
          </label>
          <strong>
            {live.values.find(([k]) => k === r.input)?.[1]} → {live.values.find(([k]) => k === r.output)?.[1]}
          </strong>
          {sweep !== null && (
            <>
              <button className="btn" onClick={() => change(live.active)}>
                Use this value
              </button>
              <button
                className="btn"
                onClick={() => {
                  cursor(null);
                  show("");
                }}
              >
                Reset sweep
              </button>
            </>
          )}
          {live.error && <p role="alert">{live.error}</p>}
          {live.uses?.length ? (
            <article aria-live="polite">
              <h4>Live manuscript · {live.uses.length} lines</h4>
              {live.uses.map((u, i) => (
                <p key={i}>
                  <small>{u.section}</small>
                  <br />
                  {u.line}
                </p>
              ))}
            </article>
          ) : (
            <p>
              Use placeholders such as {"{{" + r.output + "}}"} in examples, charts and answer keys to see them here.
            </p>
          )}
          <Timeline result={{ ...r, values: live.values }} />
          <h4>Answer key</h4>
          <pre>{live.values.map(([k, v]) => k + " = " + v).join("\n")}</pre>
          <label>
            Expected {r.output} <input value={expected} onChange={(e) => expect(e.target.value)} />
          </label>{" "}
          {live.check === null ? "Use the displayed base units." : live.check ? "Matches" : "Does not match"}
          <p>
            <button
              className="btn"
              onClick={() =>
                s.run(() =>
                  s.save(
                    create("Experiment", r.output, JSON.stringify({ program: live.active, input, output, expected })),
                  ),
                )
              }
            >
              Save experiment
            </button>
            <button
              className="btn"
              onClick={() => download("answer-key.md", live.values.map(([k, v]) => "- " + k + " = " + v).join("\n"))}
            >
              Download key
            </button>
            <button className="btn btn-primary" disabled={!live.next} onClick={() => show(live.next!)}>
              Preview manuscript variables
            </button>
          </p>
          {preview && (
            <>
              <pre>{computeDocument(preview)}</pre>
              <Preview studio={s} next={preview} />
            </>
          )}
        </>
      )}
      {s.items
        .filter((i) => i.kind === "Experiment")
        .map((i) => (
          <button
            key={i.id}
            className="btn"
            onClick={() => {
              const v = JSON.parse(i.body);
              change(v.program);
              x(v.input);
              y(v.output);
              expect(v.expected);
            }}
          >
            Load {i.name} · {new Date(i.at).toLocaleString()}
          </button>
        ))}
    </>
  );
}
