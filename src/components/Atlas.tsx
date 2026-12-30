import { useMemo, useRef, useState } from "react";
import { levelName, levelsAboveOutcomes, outcomesLevel } from "../../shared/curriculum";
import { buildAtlas, normalizeTerm, subtree, type AtlasIndex, type Hit } from "../lib/atlas";
import { course, type Step } from "../lib/course";
import { app, documentSignal, editorRef, toast } from "../lib/app";
import { api } from "../lib/api";
import { readyToLeave, sync } from "../lib/saving";
import { jumpToSection, jumpWhenOpened, sections } from "../lib/outline";
import { parseAttrs } from "../lib/pandoc";
import { hideMarkdown } from "./MarkdownView";
import { ConceptMap, type Arc } from "./ConceptMap";
import { create, type Studio } from "./Production";
import { trace } from "./openTrace";
import "../styles/atlas.css";

const locationOf = (p: Step) => p.chapter.title + " · " + p.section;
async function go(step: Step, close?: () => void) {
  const id = step.chapter.id;
  const changing = id !== sync.id;
  if (changing && !(await readyToLeave())) return;
  function reveal() {
    if (sync.id !== id || !editorRef.current) return;
    const editor = editorRef.current;
    if (step.heading < 0) {
      editor.chain().focus().setTextSelection(1).scrollIntoView().run();
      return;
    }
    const doc = editor.state.doc,
      list = sections(doc);
    const found = step.sectionId
      ? list.find((h) => parseAttrs(doc.nodeAt(h.pos)?.attrs.pandocAttrs).id === step.sectionId)
      : list[step.heading];
    if (!found || (!step.sectionId && found.title !== step.title))
      return toast("This section changed. Reopen the graph to refresh it.");
    jumpToSection(found.pos);
  }
  close?.();
  hideMarkdown();
  app.set({ preview: false });
  if (!changing) {
    requestAnimationFrame(reveal);
    return;
  }
  jumpWhenOpened(id, reveal);
  localStorage.setItem("am-doc", id);
  app.set({ docId: id });
}

export function Atlas(s: Studio) {
  const lastTerm = useRef(s.concept);
  const [library, setLibrary] = useState<Step[]>();
  const [scope, select] = useState("document");
  const here = useMemo(
    () => course([{ id: s.id, order: s.desk.order, links: [], markdown: s.text }]).steps,
    [s.id, s.text, s.desk.order],
  );
  const documentIndex = useMemo(() => buildAtlas(here), [here]);
  const headings = here.filter((p) => p.depth);
  const editor = editorRef.current;
  const at =
    s.heading ?? (editor ? sections(editor.state.doc).filter((h) => h.pos < editor.state.selection.from).length - 1 : -1);
  const groups = [levelsAboveOutcomes()[0], outcomesLevel()].map((kind) => ({
    kind,
    items: headings.filter((p) => p.kind === kind),
  }));
  const index = useMemo(() => {
    if (scope === "library" && library) return buildAtlas(library, true);
    if (scope === "project")
      return buildAtlas(course([{ id: s.id, order: s.desk.order, links: [], markdown: s.text }, ...s.desk.members]).steps);
    const parent = here.find((p) => p.key === scope);
    return parent ? buildAtlas(subtree(here, parent), false, documentIndex.terms) : documentIndex;
  }, [here, documentIndex, s.id, s.text, s.desk, scope, library]);
  async function load() {
    const signal = documentSignal();
    const chapters = [];
    for (const [order, d] of (await api.docs()).entries()) {
      signal.throwIfAborted();
      chapters.push({ id: d.id, order, links: [], markdown: d.id === s.id ? s.text : (await api.doc(d.id)).markdown });
    }
    signal.throwIfAborted();
    setLibrary(course(chapters).steps);
    select("library");
  }
  return (
    <>
      <div className="atlas-bar">
        <label>
          Scope{" "}
          <select aria-label="Concept scope" value={scope} onChange={(e) => select(e.target.value)}>
            <option value="document">This document</option>
            {s.desk.project && <option value="project">Project · {s.desk.project}</option>}
            {library && <option value="library">Entire library</option>}
            {groups.map(
              (g) =>
                g.items.length > 0 && (
                  <optgroup key={g.kind} label={levelName(g.kind)}>
                    {g.items.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.title}
                      </option>
                    ))}
                  </optgroup>
                ),
            )}
            <optgroup label="Sections">
              {headings
                .filter((p) => !groups.some((g) => g.kind === p.kind))
                .map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.title}
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
        <button className="btn btn-small" onClick={() => s.run(load)}>
          Index library
        </button>
        <small>Local index · no model call</small>
      </div>
      <Explorer
        key={scope}
        index={index}
        studio={s}
        heading={at}
        initial={lastTerm.current}
        retain={(t) => {
          lastTerm.current = t;
        }}
        scope={scope}
      />
    </>
  );
}

export function SidebarAtlas({ steps, id, heading }: { steps: Step[]; id: string; heading: number }) {
  const index = useMemo(() => buildAtlas(steps.filter((p) => p.chapter.id === id)), [steps, id]);
  return <Explorer index={index} heading={heading} scope="document" />;
}

function Explorer({
  index,
  studio,
  heading,
  initial,
  retain,
  scope,
}: {
  index: AtlasIndex;
  studio?: Studio;
  heading: number;
  initial?: string;
  retain?: (value: string) => void;
  scope: string;
}) {
  const compact = !studio;
  const [query, search] = useState(initial ?? "");
  const [picked, choose] = useState(initial ?? "");
  const [mode, display] = useState("Concepts");
  const [filter, filterBy] = useState("All");
  const [trail, visit] = useState<string[]>([]);
  const [preview, show] = useState<Hit>();
  const [report, review] = useState("");
  const q = normalizeTerm(query);
  const nearby = index.terms.filter((t) =>
    index.hits.get(t)?.some((h) => h.step.heading === heading && (!studio || h.step.chapter.id === studio.id)),
  );
  const matches = index.terms.filter((t) => t.includes(q) || t + "s" === q);
  const term = matches.includes(picked) ? picked : matches.includes(q) ? q : (!q && nearby[0]) || matches[0];
  const hits = index.hits.get(term) ?? [];
  const defs = index.definitions.get(term);
  const meanings = new Set(defs?.values());
  const related = index.relations.filter((r) => r.to === term || r.from === term);
  const impact = useMemo(() => index.impact(term), [index, term]);
  const gaps = index.terms.filter((t) => !index.definitions.has(t) || index.hits.get(t)?.some((h) => h.early));
  const selected = hits.filter((h) => filter === "All" || filter === h.type || (filter === "Early" && h.early));
  const sorted = [...selected].sort((a, b) => Number(b.relation === "Defines") - Number(a.relation === "Defines"));
  function reset() {
    show(undefined);
    review("");
    filterBy("All");
    display("Concepts");
  }
  function focus(next: string, back = false) {
    visit(back ? trail.slice(0, -1) : [...trail, term].filter(Boolean));
    search("");
    choose(next);
    retain?.(next);
    reset();
  }
  const open = (p: Step) => void go(p, studio?.close);
  const arcs: Arc[] = related.map((r) => {
    const incoming = r.to === term,
      other = incoming ? r.from : r.to;
    return {
      incoming,
      title: other,
      detail: locationOf(r.evidence),
      label: r.label,
      inferred: r.label !== "Requires",
      open: () => focus(other),
    };
  });
  const passages: Arc[] = sorted.map((h) => ({
    incoming: true,
    title: h.step.title,
    detail: locationOf(h.step),
    label: h.relation,
    open: () => {
      show(h);
      requestAnimationFrame(() => snippetRef.current?.scrollIntoView({ block: "nearest" }));
    },
  }));
  const showing = mode === "Concepts" && arcs.length ? arcs : passages;
  const snippetRef = useRef<HTMLDivElement>(null);
  const summary = preview && hits.includes(preview) ? preview : sorted[0];
  const section = (h: Hit) => (
    <div className="atlas-snippet">
      <small>
        {h.type} · {locationOf(h.step)}
      </small>
      <p>{h.snippet}</p>
      <div className="atlas-bar">
        <button className="btn btn-small" onClick={() => open(h.step)}>
          Open in Write
        </button>
        <button className="btn btn-small" onClick={() => void navigator.clipboard.writeText(h.step.text || h.snippet)}>
          Copy passage
        </button>
      </div>
      <details>
        <summary>Read passage</summary>
        <pre>{[...h.step.outcomes, h.step.text].join("\n\n")}</pre>
      </details>
    </div>
  );
  return (
    <section className={"atlas" + (compact ? " atlas-small" : "")} aria-label="Concept explorer">
      <div className="atlas-bar">
        <strong>{scope === "library" ? "Library connections" : "Concept map"}</strong>
        {compact && (
          <button className="btn btn-small" onClick={() => trace("Atlas", heading, undefined, undefined, term)}>
            Expand in Atlas ↗
          </button>
        )}
      </div>
      <div className="atlas-bar">
        <input
          type="search"
          placeholder="Find concept"
          aria-label="Find concept"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            retain?.(e.target.value);
            choose("");
            visit([]);
            reset();
          }}
        />
        <select aria-label="Concept" value={term ?? ""} onChange={(e) => focus(e.target.value)}>
          {matches.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {!!trail.length && (
          <button className="btn btn-small" onClick={() => focus(trail.at(-1)!, true)}>
            ← {trail.at(-1)}
          </button>
        )}
      </div>
      {!q && nearby.length > 0 && (
        <div className="atlas-bar">
          <small>Here</small>
          {nearby.map((t) => (
            <button className="btn btn-small" key={t} onClick={() => focus(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {!term ? (
        <p>
          {q ? "No matching concepts. " : "No concepts in this scope. "}Try a broader scope or write “Term means …” or “Requires:
          term” on its own line.
        </p>
      ) : (
        <>
          <div className="atlas-bar atlas-title">
            <strong>{term}</strong>
            <small>
              {defs?.size ?? 0} {defs?.size === 1 ? "definition" : "definitions"} · {hits.length}{" "}
              {hits.length === 1 ? "passage" : "passages"}
            </small>
          </div>
          {hits.some((h) => h.early) && (
            <button
              className="atlas-link"
              onClick={() => {
                display("Passages");
                filterBy("Early");
                show(undefined);
              }}
            >
              Mentioned before definition · Show early passages
            </button>
          )}
          {!defs && <div className="atlas-warning">No standalone definition found for “{term}” in this scope.</div>}
          <div className="atlas-bar">
            {["Concepts", "Passages", "Impact"].map((t) => (
              <button
                key={t}
                className="btn btn-small"
                aria-pressed={mode === t}
                onClick={() => {
                  display(t);
                  show(undefined);
                  filterBy("All");
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {mode === "Impact" ? (
            <>
              <p>
                {impact.steps.length} passages · {impact.terms.length} dependent concepts. Follow requirements and definition
                mentions back to the selected concept. Shared words alone do not imply a dependency.
              </p>
              {impact.paths.length > 0 && (
                <>
                  <ConceptMap key={term} term={term} compact={compact} arcs={[]} impact={impact} focus={focus} />
                  <small>
                    Shortest paths back to {term}. Solid arrows show a section requirement. Dashed arrows show a mention in a
                    definition.{impact.terms.length > 16 ? " Graph limited to the first 16 related concepts." : ""}
                  </small>
                </>
              )}
              <div className="atlas-bar">
                {impact.terms.map((t) => (
                  <button className="btn btn-small" key={t} onClick={() => focus(t)}>
                    {t}
                  </button>
                ))}
              </div>
              {impact.steps.map((p) => (
                <button className="atlas-link" key={p.key} onClick={() => open(p)}>
                  {locationOf(p)} ↗
                </button>
              ))}
            </>
          ) : (
            <>
              {(mode === "Passages" || !arcs.length) && (
                <div className="atlas-bar">
                  <label>
                    Show{" "}
                    <select
                      aria-label="Passage type"
                      value={filter}
                      onChange={(e) => {
                        filterBy(e.target.value);
                        show(undefined);
                      }}
                    >
                      {["All", ...new Set(hits.map((h) => h.type)), "Early"].map((t) => (
                        <option key={t} value={t}>
                          {t === "Early" ? "Before definition" : t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>{sorted.length} sections</small>
                </div>
              )}
              {showing.length > 0 ? (
                <ConceptMap key={[scope, term, mode, filter].join("|")} term={term} arcs={showing} compact={compact} />
              ) : (
                <p>No matching passages.</p>
              )}
              <small>
                {mode === "Concepts" && arcs.length
                  ? "Follow the arrow from subject to object. Dashed lines show wording in a definition or a shared term. Select a concept to explore it."
                  : "Sections point to the concept they define, require or use. Select a section to inspect it."}
              </small>
              {summary && <div ref={snippetRef}>{section(summary)}</div>}
              {mode === "Concepts" && related.length > 0 && (
                <details>
                  <summary>Why these connections? · {related.length}</summary>
                  {related.map((r, i) => (
                    <button key={i} className="atlas-link" onClick={() => open(r.evidence)}>
                      {r.from} → {r.label.toLowerCase()} → {r.to}
                      <small>
                        {r.label === "Requires"
                          ? "The defining section lists this prerequisite."
                          : r.label === "Shares term"
                            ? "The concept name ends in this word."
                            : "The definition mentions this concept."}{" "}
                        {r.evidence.title} ↗
                      </small>
                    </button>
                  ))}
                </details>
              )}
              <details>
                <summary>All matching passages · {sorted.length}</summary>
                {sorted.map((h) => (
                  <details key={h.step.key}>
                    <summary>
                      {h.relation} · {h.step.title}
                      {h.early ? " · Before definition" : ""}
                    </summary>
                    {section(h)}
                  </details>
                ))}
              </details>
            </>
          )}
          {studio && meanings.size > 1 && defs && (
            <>
              <p>Compare sends these definitions and document titles to the selected writer.</p>
              <button
                className="btn"
                onClick={() =>
                  studio.run(async () => {
                    const result = await studio.draft(
                      "Compare definitions of " + term + ". Identify differences and affected passages.",
                      [...defs].map(([p, text]) => p.chapter.title + " · " + p.title + " — " + text).join("\n"),
                    );
                    review(result);
                    await studio.save(create("Material", "Definition comparison · " + term, result));
                  })
                }
              >
                Compare definitions
              </button>
              {report && <pre>{report}</pre>}
            </>
          )}
        </>
      )}
      <details>
        <summary>Check introduction order · {gaps.length}</summary>
        {gaps.map((t) => (
          <button
            className="atlas-link"
            key={t}
            onClick={() => {
              focus(t);
              display("Passages");
              if (index.definitions.has(t)) filterBy("Early");
            }}
          >
            {t} · {index.definitions.has(t) ? "Mentioned before definition" : "No definition here"}
          </button>
        ))}
      </details>
    </section>
  );
}
