import { deskMode } from "../lib/deskMode";
import { Replay, Contradictions } from "./ReviewHistory";
import { Heatmap, Quality, LabTrial } from "./CurriculumReview";
import { conventions } from "../lib/continuity";
import { ProjectEdits } from "./ProjectEdits";
import { useEffect, useMemo, useState } from "react";
import type { WorkshopProps } from "./Workshop";
import { type Entry, type Records, type Scope, type Plan, planSchema } from "../../shared/production";
import { app, docContext, documentSignal, toast } from "../lib/app";
import { call } from "../lib/api";
import { uid } from "../lib/store";
import { course, changes } from "../lib/course";
import { partition, stamp, validatePlan, revised, type Book } from "../lib/production";
import { DiffView } from "./DiffView";
import { ModelPicker } from "./ModelPicker";
import { Atlas } from "./Atlas";
import { Canvas, Debug } from "./Design";
import { Materials, Editions, Experiment } from "./PublishTools";
import { Profiles, Debate } from "./Readers";
import "../styles/production.css";

export const tools = [
  "Replay",
  "Contradictions",
  "Revisions",
  "Memory",
  "Concept load",
  "Try a lab",
  "Assessment quality",
  "Debug",
  "Canvas",
  "Materials",
  "Editions",
  "Experiments",
  "Profiles",
  "Atlas",
  "Debate",
] as const;
export type Tool = (typeof tools)[number];
export type Studio = WorkshopProps & {
  book: Book;
  items: Entry[];
  records: Records;
  save: (item: Entry, scope?: Scope, remove?: boolean) => Promise<void>;
  draft: (
    instruction: string,
    source: string,
    operation?: "attempt" | "debate" | "draft",
    model?: string,
  ) => Promise<string>;
  plan: (ask: string) => void;
  backend: string;
  prompt: string;
};
export function create(kind: Entry["kind"], name: string, body: string, source?: string, basis?: string): Entry {
  return {
    id: uid() + uid(),
    at: Date.now(),
    kind,
    name: name.slice(0, 290),
    body,
    source,
    stamp: basis !== undefined ? stamp(basis) : undefined,
  };
}
export function download(name: string, data: string | Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type: "text/markdown" }) : data);
  a.download = name.replace(/[/\\]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Production(props: WorkshopProps & { tool: Tool }) {
  const [records, set] = useState<Records>();
  const [failure, fail] = useState("");
  const [backend, choose] = useState("");
  const [task, prepare] = useState("");
  const { id, text, tool } = props;
  const url = "/api/records/" + id;
  useEffect(() => {
    const ctl = new AbortController();
    void call<Records>("GET", url, undefined, ctl.signal)
      .then(set)
      .catch((e) => {
        if (!ctl.signal.aborted) fail(String(e));
      });
    return () => ctl.abort();
  }, [url]);
  const parsed = useMemo(() => {
    try {
      return partition(text);
    } catch {
      return null;
    }
  }, [text]);
  if (!parsed) return <p>Cannot read manuscript headings. Check the Markdown.</p>;
  if (!records) return <p>{failure || "Loading saved work…"}</p>;
  async function save(item: Entry, scope: Scope = "Document", remove = false) {
    const result = await call<Records>(
      "POST",
      url,
      { item, scope, remove, rev: records?.[scope]?.rev ?? null },
      documentSignal(),
    );
    set(result);
    props.guard.dirty = false;
    toast(remove ? "Removed" : "Saved locally");
  }
  async function draft(
    instruction: string,
    source: string,
    operation: "attempt" | "debate" | "draft" = "draft",
    model = backend,
  ) {
    const context = operation === "attempt" ? undefined : docContext();
    return (
      await call<{ markdown: string }>(
        "POST",
        "/api/compose",
        { context, operation, source, instruction, backend: model },
        documentSignal(),
      )
    ).markdown;
  }
  const Body = task
    ? Revisions
    : {
        Replay,
        Contradictions,
        "Concept load": Heatmap,
        "Try a lab": LabTrial,
        "Assessment quality": Quality,
        Revisions,
        Memory,
        Debug,
        Canvas,
        Materials,
        Editions,
        Experiments: Experiment,
        Profiles,
        Atlas,
        Debate,
      }[tool];
  const controls = (
    <div className="wkrow">
      {(!deskMode || task) && <h3>{task ? "Repair plan" : tool}</h3>}
      {task && (
        <button className="btn" onClick={() => prepare("")}>
          Back to {tool}
        </button>
      )}
      <span className="grow" />
      <button
        className="btn btn-small"
        title="Includes saved resources, private answers and editorial rules"
        onClick={() =>
          download(
            id + "-author-records.json",
            JSON.stringify(
              records,
              (_key, v) => (Array.isArray(v) ? v.filter((x) => x?.kind !== "Private unit") : v),
              2,
            ),
          )
        }
      >
        Download records
      </button>
      {(task || (tool !== "Experiments" && tool !== "Replay" && tool !== "Concept load")) && (
        <ModelPicker
          role="writer"
          value={backend}
          onChange={choose}
          until="you leave this tool"
          sends="the source described below and manuscript context, except for isolated learner attempts"
          compact
        />
      )}
    </div>
  );
  const localMap = deskMode && tool === "Concept load" && !task;
  return (
    <div className="production">
      {!localMap && controls}
      <Body
        {...props}
        {...{
          book: parsed,
          items: records.Document?.items ?? [],
          records,
          save,
          draft,
          backend,
          prompt: task || props.brief || "",
          plan: prepare,
        }}
      />
      {localMap && controls}
    </div>
  );
}
export function Preview({ studio, next }: { studio: Studio; next: string }) {
  const { text, desk, id, run, apply } = studio;
  const impact = useMemo(() => {
    const model = (markdown: string) =>
      course([{ id, markdown, order: desk.order, links: desk.links }, ...desk.members]);
    try {
      return changes(model(text), model(next));
    } catch {
      return null;
    }
  }, [next, text, desk, id]);
  if (text === next) return <p>No changes selected.</p>;
  return (
    <section className="prod-box">
      <h4>Review before applying</h4>
      {impact ? (
        <details>
          <summary>
            {impact.length} changed sections · {new Set(impact.flatMap((e) => e.impacts.map((i) => i.step.key))).size}{" "}
            related sections
          </summary>
          {impact.map((e) => (
            <p key={(e.after ?? e.before)!.key}>
              {(e.after ?? e.before)!.title} · {e.reasons.join(", ")}{" "}
              {e.impacts.map((hit) => " → " + hit.step.title + " (" + hit.reason + ")").join("")}
            </p>
          ))}
        </details>
      ) : (
        <p>Check the proposed Markdown.</p>
      )}
      <DiffView before={text} after={next} />
      <button className="btn btn-primary" disabled={!impact || !next.trim()} onClick={() => run(() => apply(next))}>
        Apply selected changes
      </button>{" "}
      <small>Saves the previous version in History.</small>
    </section>
  );
}
function Revisions(s: Studio) {
  const [instruction, ask] = useState(s.prompt);
  const [plan, set] = useState<Plan>();
  const [follow, refine] = useState("");
  const [keep, select] = useState<number[]>([]);
  const { book, text, items, run, save, backend } = s;
  const load = (p: Plan) => {
    set(validatePlan(p, book));
    select([]);
  };
  async function generate(reconsider = false) {
    const instructionText =
      "Plan coordinated revisions to this manuscript. Each numbered section owns just its own text. Return only changed indices, a rationale for each, and the complete replacement Markdown for each, retaining heading depth, attributes, notes, equations and citations. Include related practice and assessment changes if relevant. Empty replacement deletes the section. Do not duplicate subsections. Author request: " +
      instruction +
      (reconsider
        ? "\nRevise the previous proposal included with the source. Return a complete new plan against the original text. Author follow-up: " +
          follow
        : "");
    const sections = book.parts.map(({ index, path, text }) => ({ index, path, text }));
    const source = JSON.stringify(reconsider ? { sections, previousPlan: plan } : sections);
    const p = validatePlan(
      planSchema.parse(
        await call(
          "POST",
          "/api/compose",
          { operation: "plan", source, instruction: instructionText, backend, context: docContext() },
          documentSignal(),
        ),
      ),
      book,
    );
    load(p);
    refine("");
    await save(create("Plan", reconsider ? follow : instruction, JSON.stringify(p), undefined, text));
  }
  return (
    <>
      <p>
        Describe a coordinated change. The writer reads this manuscript and returns a plan. Select individual edits to
        preview their combined effect.
      </p>
      {s.desk.project && <ProjectEdits s={s} instruction={instruction} />}
      <textarea
        aria-label="Revision request"
        rows={3}
        value={instruction}
        onChange={(e) => ask(e.target.value)}
        placeholder="Move the explanation of threads into Lesson 2 and update affected activities."
      />
      <button className="btn btn-primary" disabled={!instruction.trim()} onClick={() => run(generate)}>
        Generate plan
      </button>
      <details>
        <summary>Saved plans</summary>
        {items
          .filter((i) => i.kind === "Plan")
          .map((i) => (
            <p key={i.id}>
              <button
                className="btn"
                disabled={i.stamp !== stamp(text)}
                onClick={() => {
                  ask(i.name);
                  load(JSON.parse(i.body));
                }}
              >
                {i.name}
              </button>
              {i.stamp !== stamp(text) && " · Source changed"}{" "}
              <button className="btn" onClick={() => download("plan.json", i.body)}>
                Download
              </button>
            </p>
          ))}
      </details>
      {plan && (
        <>
          <p>{plan.summary}</p>
          <details>
            <summary>Refine this plan</summary>
            <textarea
              aria-label="Plan follow-up"
              value={follow}
              onChange={(e) => refine(e.target.value)}
              placeholder="Keep the original examples and revise the lab instead."
            />
            <button className="btn" disabled={!follow.trim()} onClick={() => run(() => generate(true))}>
              Request another preview
            </button>
            <p>
              The writer receives the original manuscript and previous plan. Review the new choices before applying.
            </p>
          </details>
          {plan.edits.map((e) => (
            <article key={e.index}>
              <label>
                <input
                  type="checkbox"
                  checked={keep.includes(e.index)}
                  onChange={(ev) => select(ev.target.checked ? [...keep, e.index] : keep.filter((n) => n !== e.index))}
                />{" "}
                {book.parts[e.index].title}
              </label>
              <p>{e.reason}</p>
              <DiffView before={book.parts[e.index].text} after={e.replacement} />
            </article>
          ))}
          <Preview studio={s} next={revised(book, plan, keep)} />
        </>
      )}
    </>
  );
}
function Memory({ records, save, run, draft, prompt }: Studio) {
  const [body, set] = useState(prompt),
    [scope, choose] = useState<Scope>("Document");
  const [editing, edit] = useState<Entry>();
  const suggestions = conventions(app.get().accepted, app.get().chat).filter(
    (item) =>
      !Object.values(records).some((r) => r.items.some((saved) => saved.kind === "Rule" && saved.body === item.rule)),
  );
  return (
    <>
      <p>
        Active rules accompany writing requests. Document instructions take precedence over project and global rules.
        Review a suggestion before saving it.
      </p>
      {suggestions.map(({ rule, evidence }) => (
        <article key={rule}>
          <strong>{rule}</strong>
          <details>
            <summary>Based on {evidence.length} choices</summary>
            {evidence.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </details>
          <button
            className="btn btn-small"
            onClick={() => {
              set(rule);
              edit(undefined);
              choose("Document");
            }}
          >
            Review convention
          </button>
        </article>
      ))}
      <div className="desk-actions">
        {["Use learning outcome instead of objective.", "Teach with an example before the abstraction."].map((rule) => (
          <button key={rule} onClick={() => set(rule)}>
            {rule}
          </button>
        ))}
      </div>
      <details>
        <summary>Supporting editorial decisions · {app.get().accepted.length}</summary>
        {app.get().accepted.map((a, i) => (
          <p key={i}>
            {a.before}
            <del>{a.was}</del> → <ins>{a.now}</ins>
            {a.after}
          </p>
        ))}
        <button
          className="btn"
          disabled={app.get().accepted.length < 2}
          onClick={() =>
            run(async () =>
              set(
                (
                  await draft(
                    "Suggest one concise, reusable teaching convention supported by at least two of these accepted edits. Identify the supporting edit numbers. If none recur, say so. Return a proposed rule only.",
                    JSON.stringify(app.get().accepted.slice(0, 100)),
                    "attempt",
                  )
                ).slice(0, 1000),
              ),
            )
          }
        >
          Infer teaching convention
        </button>
      </details>
      <textarea aria-label="Editorial rule" value={body} maxLength={1000} onChange={(e) => set(e.target.value)} />
      <select
        aria-label="Rule scope"
        disabled={!!editing}
        value={scope}
        onChange={(e) => choose(e.target.value as Scope)}
      >
        {Object.keys(records).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <button
        className="btn btn-primary"
        disabled={!body.trim()}
        onClick={() =>
          run(async () => {
            await save({ ...(editing ?? create("Rule", "Rule", "")), body }, scope);
            set("");
            edit(undefined);
          })
        }
      >
        Save rule
      </button>
      {editing && (
        <button
          className="btn"
          onClick={() => {
            edit(undefined);
            set("");
          }}
        >
          Cancel edit
        </button>
      )}
      {(Object.keys(records) as Scope[]).map((k) =>
        records[k]?.items
          .filter((i) => i.kind === "Rule")
          .map((i) => (
            <article key={i.id}>
              <strong>{k}</strong> · {i.body}
              <div className="wkrow">
                <button
                  className="btn"
                  onClick={() => {
                    choose(k);
                    edit(i);
                    set(i.body);
                  }}
                >
                  Edit
                </button>
                <button className="btn" onClick={() => run(() => save({ ...i, disabled: !i.disabled }, k))}>
                  {i.disabled ? "Enable" : "Disable"}
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    if (confirm("Remove this rule?")) run(() => save(i, k, true));
                  }}
                >
                  Remove
                </button>
              </div>
            </article>
          )),
      )}
    </>
  );
}
