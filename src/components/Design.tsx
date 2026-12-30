import { Teaching } from "./Teaching";
import { useMemo, useState } from "react";
import { type Studio, create, Preview } from "./Production";
import { anchorHeadings, minutes, moveLesson, partition, stamp, type Part } from "../lib/production";
import { chapterFromMarkdown, coverage } from "../lib/coverage";
import { course, simulate, type Course } from "../lib/course";
import { FocusGraph } from "./FocusGraph";
import { api } from "../lib/api";
import { documentSignal, toast } from "../lib/app";

function graph(s: Studio, text: string) {
  const docs = [{ id: s.id, order: s.desk.order, links: s.desk.links, markdown: text }, ...s.desk.members];
  const model = course(docs);
  return { model, map: coverage(docs.map(chapterFromMarkdown), model.links) };
}
function gaps(model: Course) {
  return simulate(model, model.steps.length - 1, "").challenges.map(
    (g) => g.step.title + " uses “" + g.term + "” " + (g.definition ? "before " + g.definition.title : "without a definition"),
  );
}
export function Canvas(s: Studio) {
  const [text, set] = useState(s.text),
    [picked, pick] = useState(-1),
    [request, ask] = useState("");
  const book = useMemo(() => partition(text), [text]);
  const { model } = useMemo(() => graph(s, text), [s, text]);
  const [budget, limit] = useState(60);
  const [drag, grab] = useState(-1);
  const selected = book.parts[picked];
  const issues = gaps(model);
  function move(dest: Part, before?: Part) {
    try {
      const active = book.parts[drag >= 0 ? drag : picked];
      if (!active) return;
      const moved = moveLesson(book, active, dest, before);
      s.guard.dirty = moved !== s.text;
      set(moved);
      pick(-1);
      grab(-1);
    } catch (e) {
      toast(String(e));
    }
  }
  const children = (u: Part) => book.lessons.filter((l) => l.index > u.index && l.index < u.end);
  const heading = s.book.units[0]?.depth ?? 2;
  async function add() {
    const outline = book.parts.map((p) => p.path).join("\n");
    const block = await s.draft(
      "Write one complete Markdown unit from this brief. Start with " +
        "#".repeat(heading) +
        " Title {.unit}. Nest lessons one heading deeper with {.lesson}. Include learning outcomes, teaching, practice, formative and summative tasks. Return only new material. " +
        request,
      outline,
    );
    const next = text.trimEnd() + "\n\n" + block + "\n";
    set(next);
    await s.save(create("Layout", request, next, undefined, s.text));
  }
  const selectedSteps = selected
    ? model.steps.filter(
        (p) =>
          p.chapter.id === s.id &&
          p.heading + (book.parts[0].depth ? 0 : 1) >= picked &&
          p.heading + (book.parts[0].depth ? 0 : 1) < selected.end,
      )
    : [];
  return (
    <>
      <p>
        Drag a lesson onto another to place it before that lesson, or select it and use Move here. Estimates use 175 words/minute
        plus activity time. Set explicit limits with a line such as “Duration: 45 min”.
      </p>
      <div className="wkrow">
        <label>
          Lesson budget <input type="number" min="1" value={budget} onChange={(e) => limit(Math.max(1, +e.target.value))} /> min
        </label>
        <strong>
          {book.lessons.length} lessons · {book.lessons.reduce((n, p) => n + minutes(book, p).all, 0)} min
        </strong>
      </div>
      <button
        className="btn"
        onClick={() => {
          const next = anchorHeadings(book);
          s.guard.dirty = next !== s.text;
          set(next);
        }}
      >
        Preview persistent heading IDs
      </button>
      <p>Apply IDs before confirming outcome links so they can follow renamed and moved sections.</p>
      <div className="prod-grid">
        {book.units.map((u) => (
          <section
            className="prod-box"
            key={u.index}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              move(u);
            }}
          >
            <strong>{u.title}</strong> · {children(u).reduce((n, l) => n + minutes(book, l).all, 0)} min
            {children(u).map((l) => {
              const timing = minutes(book, l);
              const hasOutcomes = /learning outcomes|able to/i.test(book.slice(l));
              return (
                <div
                  className="prod-tile"
                  key={l.index}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", l.title);
                    grab(l.index);
                  }}
                  onDragEnd={() => grab(-1)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    move(u, l);
                  }}
                >
                  <button className={"btn " + (picked === l.index ? "btn-primary" : "")} onClick={() => pick(l.index)}>
                    {l.title}
                  </button>
                  <small>
                    {timing.all} min{" "}
                    {timing.estimate > (timing.explicit ? timing.all : budget) || timing.all > budget ? " · Over budget" : ""}
                    {!hasOutcomes ? " · Missing outcomes" : ""}
                  </small>
                  {selected && selected !== l && (
                    <button className="btn btn-small" onClick={() => move(u, l)}>
                      Place before
                    </button>
                  )}
                </div>
              );
            })}
            <button className="btn btn-small" disabled={!selected} onClick={() => move(u)}>
              Move here · end
            </button>
            <button
              className="btn btn-small"
              disabled={s.guard.dirty}
              onClick={() => s.plan("Revise the unit “" + u.title + "” and affected lessons. " + request)}
            >
              Revise unit
            </button>
          </section>
        ))}
      </div>
      {selected && (
        <FocusGraph
          label="Prerequisite connections"
          root={selected.title}
          links={selectedSteps.flatMap((p) =>
            [...p.mentions, ...p.requires].map((term) => {
              const def = model.definitions.get(term)?.[0];
              return {
                title: term + " · " + (def?.title ?? "Missing"),
                relation: "Uses",
                warning: !def || model.steps.indexOf(def) > model.steps.indexOf(p),
              };
            }),
          )}
        />
      )}
      <details open={!!issues.length}>
        <summary>Prerequisite warnings · {issues.length}</summary>
        {issues.map((i) => (
          <p key={i}>{i}</p>
        ))}
      </details>
      <textarea
        rows={2}
        aria-label="Unit brief"
        placeholder="Brief for a new unit or revision"
        value={request}
        onChange={(e) => ask(e.target.value)}
      />
      <button className="btn" disabled={!request.trim()} onClick={() => s.run(add)}>
        Generate unit from outline
      </button>
      <button
        className="btn"
        disabled={text === s.text}
        onClick={() => s.run(() => s.save(create("Layout", "Course layout", text, undefined, s.text)))}
      >
        Save layout
      </button>
      <button
        className="btn"
        onClick={() => {
          s.guard.dirty = false;
          set(s.text);
          pick(-1);
        }}
      >
        Reset layout
      </button>
      {s.items
        .filter((i) => i.kind === "Layout" && i.stamp === stamp(s.text))
        .map((i) => (
          <button
            key={i.id}
            className="btn"
            onClick={() => {
              s.guard.dirty = false;
              set(i.body);
              pick(-1);
            }}
          >
            Load {i.name} · {new Date(i.at).toLocaleString()}
          </button>
        ))}
      {text !== s.text && <Preview studio={s} next={text} />}
    </>
  );
}
export function Debug(s: Studio) {
  const { model, map } = useMemo(() => graph(s, s.text), [s]);
  const rows = map.rows.filter((r) => r.outcome.chapter.id === s.id);
  const diagnostics = [
    ...gaps(model),
    ...rows.flatMap((r) =>
      [...r.warnings, ...(r.gaps.length ? ["No confirmed " + r.gaps.join(", ")] : [])].map(
        (w) => r.outcome.lesson + " · " + r.outcome.text + " — " + w,
      ),
    ),
    ...map.unmapped.filter((p) => p.chapter.id === s.id).map((p) => p.section + " · No confirmed learning outcome"),
    ...map.changes.map((c) => c.link.section + " · " + c.changes.join(", ")),
    ...map.empty.map((e) => e.title + " · No stated outcomes"),
    ...s.book.lessons.flatMap((p) => {
      const m = minutes(s.book, p);
      return m.estimate > (m.explicit ? m.all : 60)
        ? [p.title + " · Estimated " + m.estimate + " min exceeds " + (m.explicit ? m.all : 60) + " min"]
        : [];
    }),
  ];
  const problem = chapterFromMarkdown({ id: s.id, markdown: s.text, order: 0 }).problem;
  return (
    <>
      <p>
        These are review leads. Choose a repair strategy to open an editable plan request. The plan shows affected passages before
        you apply it.
      </p>
      <Teaching s={s} model={model} />
      {problem && (
        <article>
          {problem}
          <p>Correct the expression or define the missing input in Variables.</p>
        </article>
      )}
      <strong>{diagnostics.length} checks need attention</strong>
      {diagnostics.map((msg, i) => (
        <article key={i}>
          {msg}
          <div className="wkrow">
            <button
              className="btn"
              onClick={() => s.plan("Address this issue in place with the smallest local clarification or activity. " + msg)}
            >
              Local repair
            </button>
            <button
              className="btn"
              onClick={() =>
                s.plan(
                  "Resolve this issue by changing teaching order or redistributing tasks. Update downstream references. " + msg,
                )
              }
            >
              Restructure
            </button>
          </div>
        </article>
      ))}
    </>
  );
}
export function Atlas(s: Studio) {
  const [report, review] = useState("");
  const [model, set] = useState<Course>(),
    [query, search] = useState(""),
    [term, choose] = useState(""),
    [sample, show] = useState("");
  async function load() {
    const docs = await api.docs();
    const signal = documentSignal(),
      chapters = [];
    for (const [order, d] of docs.entries()) {
      signal.throwIfAborted();
      chapters.push({ id: d.id, order, links: [], markdown: d.id === s.id ? s.text : (await api.doc(d.id)).markdown });
    }
    signal.throwIfAborted();
    review("");
    set(course(chapters));
    choose("");
    show("");
  }
  const terms = [...(model?.definitions.keys() ?? [])].filter((t) => t.includes(query.toLowerCase())).sort();
  const key = terms.includes(term) ? term : terms[0];
  const hits = key
    ? (model?.steps.filter((p) => p.defines.has(key) || p.mentions.includes(key) || p.requires.includes(key)) ?? [])
    : [];
  const definitions = new Set(hits.map((p) => p.defines.get(key)).filter(Boolean));
  return (
    <>
      <p>
        Index the local manuscript library, including unsaved text here. The index stays in this window. Compare different
        definitions before assuming they disagree.
      </p>
      <button className="btn btn-primary" onClick={() => s.run(load)}>
        Index library
      </button>
      {model && (
        <>
          <input
            aria-label="Find concept"
            placeholder="Find concept"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              review("");
              show("");
            }}
          />
          <select
            aria-label="Concept"
            value={key ?? ""}
            onChange={(e) => {
              choose(e.target.value);
              review("");
              show("");
            }}
          >
            {terms.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <p>
            {terms.length} concepts · {hits.length} passages · {definitions.size} distinct definitions
          </p>
          {key && (
            <FocusGraph
              key={key}
              label="Library connections"
              root={key}
              links={hits.map((p) => ({
                relation: p.defines.has(key) ? "Defines" : "Uses",
                title: p.chapter.title + " · " + p.title,
                warning: definitions.size > 1 && p.defines.has(key),
                open: () => show(p.text),
              }))}
            />
          )}
          {definitions.size > 1 && (
            <>
              <p>Compare sends these definitions and their document titles to the selected writer.</p>
              <button
                className="btn"
                onClick={() =>
                  s.run(async () => {
                    const result = await s.draft(
                      "Compare the supplied definitions of " +
                        key +
                        ". Separate contradictions from different levels of detail. Suggest a canonical definition and identify impacted passages.",
                      hits
                        .filter((h) => h.defines.has(key))
                        .map((h) => h.chapter.title + " · " + h.title + " — " + h.defines.get(key))
                        .join("\n"),
                    );
                    review(result);
                    await s.save(create("Material", "Definition comparison · " + key, result));
                  })
                }
              >
                Compare definitions
              </button>
              {report && <pre>{report}</pre>}
            </>
          )}
          {sample && (
            <>
              <pre>{sample}</pre>
              <button className="btn" onClick={() => void navigator.clipboard.writeText(sample)}>
                Copy passage
              </button>
            </>
          )}
          {hits.map((p) => (
            <details key={p.key}>
              <summary>
                {p.chapter.title} · {p.title}
              </summary>
              <pre>{p.text}</pre>
            </details>
          ))}
        </>
      )}
    </>
  );
}
