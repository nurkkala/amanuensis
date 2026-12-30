import {PrivateUnit} from "./PrivateUnit";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import type { Desk } from "../../shared/workshop";
import { placeholder, quantities, variablesOf } from "../../shared/quantities";
import { annoState } from "../editor/annotations";
import { app, type Tab } from "../lib/app";
import { useStore } from "../lib/store";
import { currentMarkdown, sync } from "../lib/saving";
import { manuscript, contextAt, deskFor } from "../lib/workspace";
import { course, changes, type Course } from "../lib/course";
import { coverage, chapterFromMarkdown } from "../lib/coverage";
import { checkStore } from "../lib/checkup";
import { evidenceMap } from "../lib/evidenceMap";
import { reviewQueue } from "../lib/reviewQueue";
import { Composer, type Plan } from "./Composer";
import { ReviewQueue, decisions } from "./ReviewQueue";
import { trace, evidence, publish } from "./openTrace";
import { openHistory } from "./HistoryDialog";
import { Markdown } from "./common";
import "../styles/workspace.css";

const Graph = lazy(() => import("./FocusGraph").then((m) => ({ default: m.FocusGraph })));
const prompts = {
  curriculum: "Where might learners get stuck? Check prerequisites and suggest a worked example.",
  technical: "What steps or assumptions would a first-time reader miss?",
  engineering: "Which requirements lack a clear verification procedure?",
  scientific: "Which conclusions need stronger evidence or clearer limitations?",
  creative: "Where does the pacing drag or the point of view shift?",
  general: "Which ideas need more context or a clearer connection?",
};
const initial: Plan = { action: "Ask", scope: "", prompt: "" };
function analyze(id: string, desk: Desk, markdown: string, before?: Course) {
  const docs = [{ id, markdown, order: desk.order, links: desk.links }, ...desk.members];
  const model = course(docs);
  const map = coverage(docs.map(chapterFromMarkdown), model.links);
  return { model, map, markdown, edits: before ? changes(before, model) : [] };
}
export function Workspace({
  id,
  editor,
  tab,
  ask,
  answer,
}: {
  id: string;
  editor: Editor;
  tab: Tab;
  ask: (prompt: string, markdown: string, backend: string) => Promise<void>;
  answer: ReactNode;
}) {
  const meta = useStore(app, (s) => s.meta);
  const reports = useStore(app, (s) => s.research);
  const checks = useStore(checkStore, (s) => s.findings);
  const doc = editor.state.doc;
  const [desk, setDesk] = useState<Desk>();
  const baseline = useMemo(() => (desk?.checkpoint ? course(desk.checkpoint.chapters) : undefined), [desk]);
  const [error, fail] = useState("");
  const [data, setData] = useState<ReturnType<typeof analyze>>();
  const [plan, setPlan] = useState<Plan>(initial);
  const [target, targetFinding] = useState("");
  const [states, update] = useState(() => decisions(id));
  const pane = useRef<HTMLDivElement>(null);
  const [showAnswer, show] = useState(false);
  useEffect(() => {
    if (tab !== "review") targetFinding("");
  }, [tab]);
  useEffect(() => {
    let live = true;
    let generation = 0;
    const load = () => {
      const ticket = ++generation;
      void deskFor(id, true)
        .then((d) => {
          if (live && ticket === generation) setDesk(d);
        })
        .catch((e) => {
          if (live && ticket === generation && e.name !== "AbortError") fail(String(e));
        });
    };
    load();
    window.addEventListener("am-trace-update", load);
    return () => {
      live = false;
      window.removeEventListener("am-trace-update", load);
    };
  }, [id]);
  useEffect(() => {
    if (!desk) return;
    const t = setTimeout(() => {
      if (sync.id !== id) return;
      try {
        setData(analyze(id, desk, currentMarkdown(), baseline));
        fail("");
      } catch (e) {
        setData(undefined);
        fail(String(e));
      }
    }, 350);
    return () => clearTimeout(t);
  }, [doc, desk, meta, id, baseline]);
  useEffect(() => {
    const focus = () => {
      requestAnimationFrame(() => document.getElementById("workspace-ask")?.focus());
    };
    window.addEventListener("am-ask", focus);
    return () => window.removeEventListener("am-ask", focus);
  }, []);
  const model = useMemo(() => manuscript(doc), [doc]);
  const ctx = contextAt(editor, model);
  const annos = annoState(editor).annos;
  const passages = useMemo(() => evidenceMap(doc, meta.references, reports, annos), [doc, meta.references, reports, annos]);
  const queue = useMemo(
    () => reviewQueue(id, model.headings, checks, annos, reports, data?.map, data?.model, passages),
    [id, model, checks, annos, reports, data, passages],
  );
  const open = queue.filter((f) => !states[f.key] || states[f.key] === "Open");
  const { heading, current, path, paragraph, ranges } = ctx;
  const step = data?.model.steps.find((p) => p.chapter.id === id && p.heading === heading);
  const edited = step && data?.edits.find((e) => e.after === step);
  const impacted = step && data?.edits.filter((e) => e.impacts.some((hit) => hit.step === step));
  const nearby = passages.filter((p) =>
    paragraph
      ? p.pos >= paragraph.from && p.pos < paragraph.to
      : p.pos >= (current?.pos ?? 0) && p.pos < (current?.bodyEnd ?? doc.content.size),
  );
  const related =
    data?.map.rows.filter(
      (r) =>
        (r.outcome.chapter.id === id && r.outcome.lesson === step?.lesson) ||
        r.linked.some((l) => l.source?.chapter.id === id && l.source.heading === heading),
    ) ?? [];
  const terms = step ? [...new Set([...step.requires, ...step.mentions, ...step.defines.keys()])] : [];
  const links = terms.flatMap((term) => {
    const defined = step?.defines.has(term);
    const other = defined
      ? data?.model.steps.filter((p) => p.mentions.includes(term) || p.requires.includes(term))
      : data?.model.definitions.get(term);
    return (other ?? []).map((p) => ({
      title: term + " · " + p.title,
      relation: defined ? "Used in" : "Defined in",
      detail: p.chapter.title + " · " + p.section,
      open: () => (p.chapter.id === id ? jump((model.headings[p.heading]?.pos ?? 0) + 1) : trace("Reading")),
    }));
  });
  const local = open.filter(
    (f) =>
      f.pos !== undefined && f.pos >= (current?.pos ?? 0) && f.pos < (current?.bodyEnd ?? model.headings[0]?.pos ?? doc.content.size),
  );
  const latest = reports.find((r) => r.kind === "docreview");
  const variables = useMemo(() => {
    try {
      const q = quantities(variablesOf(data?.markdown ?? "") ?? {});
      return new Map(q.keys.map((k) => [k, q.format(k)]));
    } catch {
      return new Map<string, string>();
    }
  }, [data]);
  const here = paragraph ?? (current && { from: current.pos, to: current.bodyEnd });
  const values = here
    ? [
        ...new Set(
          Array.from(
            doc.textBetween(here.from, here.to, " ", (n) => n.textContent || String(n.attrs.name ?? "")).matchAll(placeholder),
            (m) => m[1],
          ),
        ),
      ]
    : [];
  function jump(pos: number) {
    if (pos <= editor.state.doc.content.size) editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
  }
  function prepare(action: string, scope = "", prompt = "") {
    show(false);
    setPlan({ action, scope, prompt: prompt.slice(0, 3800) });
    requestAnimationFrame(() => document.getElementById("workspace-ask")?.focus());
  }
  function assist(prompt: string, revise: boolean, pos?: number) {
    if (pos !== undefined) jump(pos);
    const paragraph = pos !== undefined && model.paragraphs.some((p) => p.from <= pos && p.to > pos);
    prepare(revise && pos !== undefined ? "Revise" : "Ask", pos === undefined ? "Document" : paragraph ? "Paragraph" : "Section", prompt);
  }
  const tool = (tab: Tab) => app.set({ tab });
  const title = current?.title || meta.title || "Untitled";
  const curriculum = meta.mode === "curriculum";
  return (
    <>
      <div className="desk-content" ref={pane} key={tab}>
        <header>
          <small>
            {ranges.Selection
              ? "Selection"
              : path
                  .slice(0, -1)
                  .map((h) => h.title)
                  .join(" / ") || meta.mode}
          </small>
          <h2>{title}</h2>
          {current?.intent && <p>{current.intent}</p>}
          <div className="desk-actions">
            <button onClick={() => tool("outline")}>Outline</button>
            <button onClick={() => tool("review")}>{open.length} open</button>
            {tab !== "explore" && <button onClick={() => tool("explore")}>Trace this ↗</button>}
          </div>
        </header>
        <div className="desk-actions">
          {(tab === "write"
            ? (["Revisions", "Materials", "Memory"] as const)
            : tab === "explore"
              ? (["Canvas", "Atlas", "Experiments"] as const)
              : tab === "review"
                ? (["Debug", "Profiles", "Debate"] as const)
                : (["Editions", "Materials"] as const)
          ).map((tool) => (
            <button key={tool} onClick={() => trace(tool, heading)}>
              {tool}
            </button>
          ))}
        </div>
        {tab==="write"&&<PrivateUnit key={id} id={id}/>}
        {error && <p role="alert">{error}</p>}
        {edited && (
          <button className="desk-link" onClick={() => trace("Changes")}>
            Changed since checkpoint
            <small>
              {edited.reasons.join(" · ")} · {edited.impacts.length} related sections
            </small>
          </button>
        )}
        {!!impacted?.length && (
          <button className="desk-link" onClick={() => trace("Changes")}>
            Review dependencies<small>{impacted.map((e) => (e.after ?? e.before)?.title).join(", ")} changed</small>
          </button>
        )}
        {showAnswer && answer && (
          <article className="desk-card">
            <button className="btn btn-small" onClick={() => show(false)}>
              Hide reply
            </button>
            {answer}
          </article>
        )}
        {tab === "explore" && links.length > 0 && (
          <Suspense fallback="Drawing…">
            <Graph key={heading} label="Trace this section" root={title} links={links} />
          </Suspense>
        )}
        {tab === "write" && (
          <>
            <h3>Work on the text</h3>
            <div className="desk-actions">
              <button onClick={() => prepare("Revise", "", "Clarify this passage while preserving the author's voice and meaning.")}>
                Revise {ranges.Selection ? "selection" : paragraph ? "paragraph" : current ? "section" : "document"}
              </button>
              <button onClick={() => prepare("Draft")}>Draft here</button>
              <button onClick={() => prepare("Combine", "Paragraphs")}>Combine paragraphs</button>
              {model.lessons.length >= 2 && <button onClick={() => prepare("Combine", "Lessons")}>Combine lessons</button>}
              <button
                onClick={() =>
                  prepare(
                    "Review",
                    "Document",
                    "Suggest the three most valuable improvements to the manuscript. Explain why and point to specific passages.",
                  )
                }
              >
                Manuscript suggestions
              </button>
            </div>
            <button
              className="desk-prompt"
              onClick={() =>
                prepare(
                  "Ask",
                  ranges.Selection ? "Selection" : ranges.Lesson ? "Lesson" : ranges.Section ? "Section" : "Document",
                  prompts[meta.mode],
                )
              }
            >
              {prompts[meta.mode]} ↗
            </button>
            {!!local.length && (
              <>
                <h3>In this section</h3>
                {local.slice(0, 3).map((f) => (
                  <button
                    key={f.key}
                    className="desk-link"
                    onClick={() => {
                      jump(f.pos!);
                      targetFinding(f.key);
                      tool("review");
                    }}
                  >
                    {f.title}
                    <small>{f.source}</small>
                  </button>
                ))}
              </>
            )}
          </>
        )}
        {(tab === "write" || tab === "explore") && (
          <>
            {nearby.length > 0 && (
              <>
                <h3>Evidence here</h3>
                {nearby.map((p, i) => (
                  <button key={i} className="desk-link" onClick={() => evidence("All", p.pos)}>
                    {p.title}
                    <small>{p.links.map((l) => l.name + " · " + l.status).join(", ")}</small>
                  </button>
                ))}
              </>
            )}
            {related.length > 0 && (
              <>
                <h3>Learning outcomes</h3>
                {related.map((r, i) => (
                  <button className="desk-link" key={i} onClick={() => trace("Outcomes", r.outcome.heading, undefined, r.outcome.text)}>
                    {r.outcome.text}
                    <small>{r.gaps.length ? "Needs review · " + r.gaps.join(", ") : "All four stages linked"}</small>
                  </button>
                ))}
              </>
            )}
            {values.map((k) => (
              <button key={k} className="desk-link" onClick={() => trace("Variables", heading, k)}>
                {k} · {variables.get(k) ?? "Check formula"}
              </button>
            ))}
            {links.length > 0 && (
              <button className="desk-link" onClick={() => trace("Reading", heading)}>
                Concept connections · {links.length}
                <small>{terms.join(", ")}</small>
              </button>
            )}
          </>
        )}
        {tab === "explore" && (
          <>
            <h3>Relationships</h3>
            <div className="desk-actions">
              <button onClick={() => evidence("All", ctx.from)}>Evidence here</button>
              <button onClick={() => evidence("Argument", ctx.from)}>Argument</button>
              <button onClick={() => evidence("Structure", ctx.from)}>Structure</button>
              <button onClick={() => trace("Reading", heading)}>Reading graph</button>
              <button onClick={() => trace("Variables", heading, values[0])}>Variables</button>
              <button onClick={() => tool("sources")}>Sources</button>
            </div>
            <h3>{desk?.project || "Across drafts"}</h3>
            <div className="desk-actions">
              <button onClick={() => trace("Changes")}>Changes</button>
              <button onClick={() => trace("Branches")}>Branches</button>
              <button onClick={openHistory}>History</button>
              <button onClick={() => trace("Project")}>Project</button>
              <button onClick={() => trace("Notes")}>Notes</button>
            </div>
          </>
        )}
        {(tab === "review" || tab === "explore" || (curriculum && tab === "write")) && (
          <div className="desk-actions">
            {curriculum && <button onClick={() => trace("Outcomes", heading)}>Outcomes</button>}
            <button onClick={() => trace("Learner", heading)}>{curriculum ? "Learner" : "Reader"} walkthrough</button>
            <button onClick={() => trace("Reviewers")}>Reviewer panel</button>
          </div>
        )}
        {tab === "review" && (
          <>
            <div className="desk-actions">
              <button onClick={() => prepare("Review", "Document")}>Review manuscript</button>
              <button onClick={() => tool("checks")}>Checks</button>
              <button onClick={() => tool("margin")}>Annotations</button>
              <button onClick={() => tool("research")}>Reports</button>
            </div>
            {latest && (
              <article className="desk-card">
                <small>{latest.title}</small>
                {latest.review ? <Markdown text={latest.review.overall} /> : latest.error || "Reading…"}
              </article>
            )}
            <h3>Findings in manuscript order</h3>
            <ReviewQueue {...{ id, rows: queue, states, update, jump, assist, target }} />
          </>
        )}
        {tab === "publish" && (
          <>
            <h3>Publication checks</h3>
            <p>
              {open.length} open findings · {queue.filter((f) => states[f.key] === "Deferred").length} deferred
            </p>
            <button className="desk-link" onClick={() => tool("review")}>
              Review outstanding findings
            </button>
            <button className="desk-link" onClick={() => evidence("Preflight")}>
              Preflight<small>Captions, evidence, formulas and export tools</small>
            </button>
            <button className="desk-link" onClick={openHistory}>
              Compare earlier versions
            </button>
            <button className="btn btn-primary" onClick={publish}>
              Export manuscript
            </button>
          </>
        )}
      </div>
      <Composer
        {...{
          editor,
          model,
          context: ctx,
          plan,
          setPlan,
          insight: related
            .filter((r) => r.outcome.chapter.id === id)
            .map((r) => r.outcome.text + " [" + r.linked.map((l) => l.link.stage).join(", ") + "]")
            .join("\n")
            .slice(0, 1600),
          project: desk?.members.length ? desk.project : undefined,
        }}
        ask={async (...args) => {
          show(true);
          pane.current?.scrollTo({ top: 0 });
          await ask(...args);
        }}
      />
    </>
  );
}
