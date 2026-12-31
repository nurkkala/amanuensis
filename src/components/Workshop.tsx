import { ToolIntro } from "./ToolIntro";
import { deskMode } from "../lib/deskMode";
import { FocusGraph, type Connection } from "./FocusGraph";
import { useEffect, useMemo, useState } from "react";
import { parse, stringify } from "yaml";
import type { z } from "zod";
import { type actionSchema, type Desk } from "../../shared/workshop";
import { quantities, computeDocument } from "../../shared/quantities";
import { effectiveGuide } from "../../shared/checks";
import { call } from "../lib/api";
import { app, documentSignal, toast } from "../lib/app";
import { applyManuscript, combineNotes, currentMarkdown, sync } from "../lib/saving";
import { compare } from "../lib/branches";
import { readFrontMatter, writeFrontMatter } from "../lib/frontmatter";
import type { LibraryPassage } from "../../shared/library";
import { refreshLibrary } from "../lib/library";
import { saveDocStyle } from "../lib/checkup";
import { DiffView } from "./DiffView";
import { ReviewPanel } from "./ReviewPanel";
import { Reading } from "./Reading";
import "../styles/workshop.css";

import { Learner, Changes } from "./Course";
import { Outcomes } from "./Outcomes";
export type WorkshopProps = Props;
type Action = z.infer<typeof actionSchema>;
type Guard = { dirty: boolean };
type Props = {
  brief?:string;
  concept?: string;
  heading?: number;
  variable?: string;
  outcome?: string;
  guard: Guard;
  desk: Desk;
  send: (action: Action) => Promise<void>;
  run: (fn: () => Promise<void>) => void;
  apply: (text: string) => Promise<void>;
  text: string;
  id: string;
  close: () => void;
};
import { Production, type Tool } from "./Production";
const groups = {
  Write: ["Revisions", "Materials", "Memory", "Branches"],
  Explore: ["Replay","Canvas", "Atlas", "Experiments", "Variables", "Reading"],
  Review: ["Contradictions","Concept load","Try a lab","Assessment quality","Debug", "Outcomes", "Profiles", "Learner", "Debate", "Reviewers", "Changes"],
  Publish: ["Editions", "Project", "Notes"],
} as const;
const tabs = Object.values(groups).flat();
export type TraceTab = (typeof tabs)[number];
export default function TracePanel({
  close,
  guard,
  initial,
  brief,
  concept,
  heading,
  variable,
  outcome,
}: {
  close: () => void;
  guard: Guard;
  initial?: TraceTab;
  brief?:string;
  concept?: string;
  heading?: number;
  variable?: string;
  outcome?: string;
}) {
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (guard.dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [guard]);
  const [tab, select] = useState<(typeof tabs)[number]>(
    () => initial ?? (app.get().meta.mode === "curriculum" ? "Outcomes" : "Branches"),
  );
  const [desk, set] = useState<Desk>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [{ text, id, signal }] = useState(() => ({ text: currentMarkdown(), id: sync.id ?? "", signal: documentSignal() }));
  async function send(a: Action) {
    signal.throwIfAborted();
    set(await call<Desk>("POST", "/api/workshop/" + id, a, signal));
  }
  useEffect(() => {
    const ctl = new AbortController();
    if (id)
      void call<Desk>("POST", "/api/workshop/" + id, { op: "list" }, ctl.signal)
        .then(set)
        .catch((e) => {
          if (!ctl.signal.aborted) fail(String(e));
        });
    else fail("Open a document first.");
    return () => ctl.abort();
  }, [id]);
  function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    void Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return fn();
      })
      .catch((e) => fail(String(e)))
      .finally(() => wait(false));
  }
  async function apply(next: string) {
    if (readFrontMatter(next).source.error) throw Error("Invalid front matter. Check your YAML.");
    await applyManuscript(id, text, next);
    toast("Saved. The previous manuscript is in History.");
    close();
  }
  const standard = { Outcomes, Learner, Changes, Branches, Variables, Reviewers: ReviewPanel, Project, Reading, Notes };
  const props = desk && { desk, text, id, apply, send, run, close, guard, brief, heading, variable, outcome, concept };
  const Body = standard[tab as keyof typeof standard];
  return (
    <div className="workshop">
      {!deskMode && <nav aria-label="Trace tools">
        {Object.entries(groups).map(([group, links]) => (
          <section key={group}>
            <strong>{group}</strong>
            {links.map((t) => (
              <button
                key={t}
                className={"btn btn-small " + (tab === t ? "btn-primary" : "btn-ghost")}
                aria-current={tab === t ? "page" : undefined}
                disabled={busy}
                onClick={() => {
                  if (t === tab) return;
                  if (guard.dirty && !window.confirm("Discard unsaved Trace edits?")) return;
                  guard.dirty = false;
                  select(t);
                  fail("");
                }}
              >
                {t}
                {t === "Notes" && desk?.conflicts.length ? " · " + desk.conflicts.length : ""}
              </button>
            ))}
          </section>
        ))}
      </nav>}
      {error && <p role="alert">{error}</p>}
      {busy && <small role="status">Working…</small>}
      <fieldset key={tab} disabled={busy}>
        <ToolIntro id={tab}/>
        {props ? Body ? <Body {...props} /> : <Production key={tab} tool={tab as Tool} {...props} /> : !error && "Opening…"}
      </fieldset>
    </div>
  );
}
function Variables({ text, apply, run, guard, variable }: Props) {
  const { source, data, body } = readFrontMatter(text);
  const [yaml, set] = useState(() => (data.variables === undefined ? "" : stringify(data.variables)));
  const [chosen, choose] = useState(variable ?? "");
  const [example, inspect] = useState("");
  const links: Connection[] = [];
  let keys: string[] = [],
    root = "";
  function trace(key: string) {
    choose(key);
    inspect("");
  }
  let next = "",
    error = "",
    results: string[] = [];
  try {
    const vars = yaml.trim() ? parse(yaml) : undefined;
    const q = quantities(vars === undefined ? {} : vars);
    results = q.keys.map((k) => "{{" + k + "}} → " + q.format(k));
    next = writeFrontMatter(source, new Map([["variables", vars]]), body);
    keys = q.keys;
    root = keys.includes(chosen) ? chosen : keys[0];
    const variable = (key: string, relation: string) =>
      links.push({ title: key + " · " + q.format(key), relation, open: () => trace(key) });
    for (const key of q.dependencies.get(root) ?? []) variable(key, "Uses");
    for (const [key, inputs] of q.dependencies) if (inputs.has(root)) variable(key, "Feeds");
    const lines = new Set<string>();
    computeDocument(next, (key, section, line) => {
      if (key !== root || lines.has(section + "\n" + line)) return;
      lines.add(section + "\n" + line);
      links.push({ title: section, relation: "Appears in", detail: line, open: () => inspect(line) });
    });
  } catch (e) {
    error = String(e);
  }
  return (
    <>
      <h3>Document variables</h3>
      <p>
        Define one quantity per line. Use <code>{"{{speedup:3}}×"}</code> for three significant digits or <code>{"{{time|number}}"}</code>{" "}
        for a chart value in base units. Preview and exports resolve formulas. Markdown keeps them editable.
      </p>
      <textarea
        aria-label="Variable definitions"
        value={yaml}
        onChange={(e) => {
          guard.dirty = true;
          inspect("");
          set(e.target.value);
        }}
        rows={7}
        placeholder="time: 35 ms"
      />
      {!yaml && (
        <button
          className="btn"
          onClick={() => {
            guard.dirty = true;
            set("serial: 120 ms\ntime: 35 ms\nspeedup: serial / time");
          }}
        >
          Try example
        </button>
      )}
      <pre>{source.error || error || results.join("\n")}</pre>
      <button className="btn btn-primary" disabled={!!source.error || !!error || next === text} onClick={() => run(() => apply(next))}>
        Save variables
      </button>
      {!error && !source.error && root && (
        <>
          <p>
            <label>
              Trace variable{" "}
              <select value={root} onChange={(e) => trace(e.target.value)}>
                {keys.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </select>
            </label>
          </p>
          {links.length ? (
            <FocusGraph key={root} label="Formula dependencies" root={results[keys.indexOf(root)]} links={links} />
          ) : (
            <p>This variable has no connections yet.</p>
          )}
          {example && <pre>{example}</pre>}
        </>
      )}
    </>
  );
}
function Branches({ desk, text, send, run, apply, guard }: Props) {
  const [name, set] = useState(""),
    [draft, edit] = useState(text),
    [chosen, choose] = useState<number[]>([]);
  const [opened, open] = useState("");
  const branch = desk.branches.find((b) => b.name === opened);
  const parts = useMemo(() => compare(branch?.base ?? text, text, draft), [branch, text, draft]);
  function change(s: string) {
    edit(s);
    choose([]);
  }
  const saveSection = (section: string) =>
    choose([
      ...new Set([...chosen, ...parts.flatMap((p, i) => (p.section === section && !p.conflict && p.before !== p.after ? [i] : []))]),
    ]);
  return (
    <>
      <h3>Alternative drafts</h3>
      <p>Save your branch before leaving this tab. Merging changes the manuscript and keeps the branch.</p>
      <div className="wkrow">
        <select
          aria-label="Open branch"
          value={branch?.name ?? ""}
          onChange={(e) => {
            if (guard.dirty && !window.confirm("Discard unsaved branch edits?")) return;
            guard.dirty = false;
            open(e.target.value);
            set(e.target.value);
            change(desk.branches.find((b) => b.name === e.target.value)?.text ?? text);
          }}
        >
          <option value="">New branch</option>
          {desk.branches.map((b) => (
            <option key={b.name}>{b.name}</option>
          ))}
        </select>
        {!branch && <input placeholder="Branch name" maxLength={100} value={name} onChange={(e) => set(e.target.value)} />}
        <button
          className="btn"
          disabled={!name.trim() || (!branch && desk.branches.some((b) => b.name === name.trim()))}
          onClick={() =>
            run(async () => {
              await send({ op: "branch", name: name.trim(), base: branch?.base ?? text, text: draft, rev: branch?.rev ?? null });
              guard.dirty = false;
              open(name.trim());
              set(name.trim());
              toast("Branch saved.");
            })
          }
        >
          Save branch
        </button>
      </div>
      <textarea
        rows={10}
        aria-label="Branch Markdown"
        value={draft}
        onChange={(e) => {
          guard.dirty = e.target.value !== (branch?.text ?? text);
          change(e.target.value);
        }}
      />
      {parts.map(({ before, after, section, conflict }, i) =>
        before === after ? null : (
          <article key={i}>
            <label>
              <input
                type="checkbox"
                checked={chosen.includes(i)}
                onChange={(e) => choose(e.target.checked ? [...chosen, i] : chosen.filter((n) => n !== i))}
              />{" "}
              {section} {conflict && <strong> · Overlap — replace current passage</strong>}
            </label>
            {!conflict && (
              <button className="btn btn-small" onClick={() => saveSection(section)}>
                Select non-overlapping changes in section
              </button>
            )}
            <DiffView before={before} after={after} />
            <details>
              <summary>Exact lines</summary>
              <pre>{before}</pre>↓<pre>{after}</pre>
            </details>
          </article>
        ),
      )}
      <button
        className="btn btn-primary"
        disabled={!chosen.length || branch?.text !== draft}
        onClick={() => run(() => apply(parts.map((p, i) => (chosen.includes(i) ? p.after : p.before)).join("")))}
      >
        Merge selected changes
      </button>
    </>
  );
}
function Project({ desk, text, send, run, apply, id }: Props) {
  const [query, ask] = useState("");
  const [hits, show] = useState<(LibraryPassage & { chapter: string })[]>();
  async function search() {
    const signal = documentSignal();
    const results = await Promise.all(
      [{ id, title: "This document" }, ...desk.members].map(async (m) => {
        const items = await call<LibraryPassage[]>(
          "GET",
          "/api/library/" + m.id + "/search?q=" + encodeURIComponent(query),
          undefined,
          signal,
        );
        return items.slice(0, 5).map((hit) => ({ ...hit, chapter: m.title }));
      }),
    );
    show(results.flat());
  }
  const [project, set] = useState(desk.project),
    [order, rank] = useState(desk.order);
  return (
    <>
      <h3>Shared reading list</h3>
      <p>
        Use the same project name in related manuscripts. Lower chapter numbers come first. Imports are independent copies. Leave the name
        blank to leave a project.
      </p>
      <div className="wkrow">
        <input placeholder="Project name" value={project} onChange={(e) => set(e.target.value)} />
        <label>
          Chapter <input type="number" min={0} max={9999} value={order} onChange={(e) => rank(Number(e.target.value))} />
        </label>
        <button className="btn" onClick={() => run(() => send({ op: "join", project: project.trim(), order }))}>
          Save membership
        </button>
      </div>
      {desk.project && (
        <>
          <div className="wkrow">
            <input
              type="search"
              placeholder="Search project sources"
              value={query}
              onChange={(e) => {
                ask(e.target.value);
                show(undefined);
              }}
            />
            <button className="btn" disabled={!query.trim()} onClick={() => run(search)}>
              Search libraries
            </button>
          </div>
          {hits?.length === 0 && <p>No matching passages in indexed files.</p>}
          {hits?.map((h, i) => (
            <details key={i}>
              <summary>
                {h.chapter} · {h.title} · {h.where}
              </summary>
              <pre>{h.text}</pre>
            </details>
          ))}
        </>
      )}
      {desk.members.map((m) => {
        const { data, source, body } = readFrontMatter(text),
          other = readFrontMatter(m.markdown).data;
        const refs = Array.isArray(data.references) ? data.references : [];
        const extra = Array.isArray(other.references) ? other.references.filter((r) => r?.id && !refs.some((x) => x?.id === r.id)) : [];
        return (
          <article key={m.id}>
            <h4>
              {m.order} · {m.title}
            </h4>
            <button
              className="btn"
              disabled={!extra.length || (!!data.references && !Array.isArray(data.references))}
              onClick={() => run(() => apply(writeFrontMatter(source, new Map([["references", [...refs, ...extra]]]), body)))}
            >
              Import {extra.length} new references
            </button>
            <button
              className="btn"
              onClick={() =>
                run(async () => {
                  await saveDocStyle({ ...desk.style, ...effectiveGuide(m.style, desk.style) });
                  await send({ op: "list" });
                  toast("Merged guide. Local rules take priority.");
                })
              }
            >
              Merge style & terminology
            </button>
            {m.files.map((f) => (
              <p key={f.id}>
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      await send({ op: "import", member: m.id, file: f.id });
                      await refreshLibrary();
                      toast("Source in library.");
                    })
                  }
                >
                  Copy to Sources
                </button>{" "}
                {f.title || f.name}
              </p>
            ))}
          </article>
        );
      })}
    </>
  );
}
function Notes({ desk, id, run, send }: Props) {
  return (
    <>
      <h3>Conflicting copies</h3>
      {!desk.conflicts.length ? (
        "No pending copies."
      ) : (
        <p>
          Merge adds missing notes, research, chat and learning history. Existing entries with matching IDs win. Detached annotations stay
          in the archived file.
        </p>
      )}
      {desk.conflicts.map((c) => (
        <article key={c.file}>
          <details>
            <summary>{c.file}</summary>
            <pre>{JSON.stringify(c.state, null, 2)}</pre>
          </details>
          <button
            className="btn"
            onClick={() =>
              run(async () => {
                await combineNotes(id, c.state);
                await send({ op: "archive", file: c.file, rev: c.rev });
              })
            }
          >
            Merge and archive
          </button>
          <button className="btn" onClick={() => run(() => send({ op: "archive", file: c.file, rev: c.rev }))}>
            Archive only
          </button>
        </article>
      ))}
    </>
  );
}
